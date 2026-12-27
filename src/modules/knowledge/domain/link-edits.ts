import type { Nodes } from "mdast";
import { parseMarkdown } from "@/shared/markdown/parse";
import { remarkBlockLinks } from "@/shared/markdown/remark-block-links";
import { remarkKnownHtml } from "@/shared/markdown/remark-known-html";
import { remarkHtmlSubset, TOGGLE_LIST_SUMMARY } from "@/shared/markdown/remark-html-subset";
import { extractDocumentLinks, parseDocumentHref, parseWikiLinkParts } from "./document-links";
import { linkLookupKey } from "./link-graph";
import { normalizeLinkKey } from "./link-resolution";
import { isWritableAsWikiLink } from "./wiki-link-title";

export type LinkEdit = { start: number; before: string; after: string; replaces?: string };
/** `target` as the extractor reads it, `suffix` the `#heading` and `|alias` as written, a table's escape included. */
export type BrokenLink = { start: number; before: string; suffix: string; target: string; inTable: boolean };
type Candidate = { documentId: string; title: string };

/** A bare title cannot choose between two documents of the same name. */
export function uniqueLinkTitles(targets: Candidate[], focusId: string, sharedTitles: readonly string[] = []) {
  const ambiguous = new Set(sharedTitles);
  const byName = new Map<string, string | null>();
  for (const target of targets) {
    const title = target.title.trim();
    const key = normalizeLinkKey(title);
    byName.set(key, target.documentId === focusId || ambiguous.has(key) || byName.has(key) ? null : title);
  }
  return [...byName.values()].filter((title): title is string => !!title && !/[\n\r#|[\]/]/.test(title));
}

const word = /[\p{Letter}\p{Number}\p{Mark}_]/u;
/** A closing bracket that is itself escaped: the brackets are text. */
const escapedClose = /(?:\\\]\]|\]\\\])$/;
const unescaped = (value: string) => value.replace(/\\([!-/:-@[-`{-~])/g, "$1");

/** Work in source coordinates so an edit never rewrites the surrounding Markdown. */
export function scanLinkEdits(markdown: string, titles: string[], unresolved: Set<string>) {
  const mentions: LinkEdit[] = [];
  const broken = new Map<string, BrokenLink[]>();
  const tree = parseMarkdown(markdown);
  remarkBlockLinks()(tree);
  remarkKnownHtml()(tree);
  remarkHtmlSubset()(tree);
  // Keep even a full workspace out of a single unbounded regular expression.
  type Prefix = { next: Map<string, Prefix>; title?: string };
  const root: Prefix = { next: new Map() };
  for (const title of titles) {
    let prefix = root;
    for (const char of title) {
      const key = char.toLowerCase();
      if (!prefix.next.has(key)) prefix.next.set(key, { next: new Map() });
      prefix = prefix.next.get(key)!;
    }
    prefix.title = title;
  }
  function record(key: string, entry: BrokenLink) {
    if (!unresolved.has(key)) return;
    const rows = broken.get(key) ?? [];
    rows.push(entry);
    broken.set(key, rows);
  }
  function scanText(raw: string, offset: number) {
    for (let i = 0; i < raw.length;) {
      const start = offset + i;
      const left = markdown[start - 1] ?? "";
      const first = String.fromCodePoint(raw.codePointAt(i)!);
      i += first.length;
      if (/[!\[]/.test(left) || (word.test(first) && word.test(left))) continue;
      let title: string | undefined;
      let end = start - offset;
      let prefix: Prefix | undefined = root;
      while (end < raw.length) {
        const char = String.fromCodePoint(raw.codePointAt(end)!);
        prefix = prefix.next.get(char.toLowerCase());
        if (!prefix) break;
        end += char.length;
        const right = markdown[offset + end] ?? "";
        if (prefix.title && right !== "]" && !(word.test(char) && word.test(right)) && isWritableAsWikiLink(prefix.title)) {
          title = prefix.title;
          i = end;
        }
      }
      if (!title) continue;
      const before = markdown.slice(start, offset + i);
      mentions.push({ start, before, after: title === before ? `[[${title}]]` : `[[${title}|${before}]]` });
    }
  }
  const definitions = new Map<string, string>();
  function collectDefinitions(node: Nodes) {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if ("children" in node) node.children.forEach(collectDefinitions);
  }
  collectDefinitions(tree);
  function walk(node: Nodes, inTable = false) {
    if ((node.data as Record<string, unknown> | undefined)?.[TOGGLE_LIST_SUMMARY]) return;
    if ("children" in node && node.type !== "link" && node.type !== "linkReference") {
      for (const child of node.children) walk(child, inTable || node.type === "tableCell");
      return;
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const raw = markdown.slice(start, end);
    if (node.type === "link" || node.type === "linkReference") {
      const href = parseDocumentHref(node.type === "link" ? node.url : definitions.get(node.identifier) ?? "");
      const label = node.children.length === 1 && node.children[0].type === "text" ? node.children[0].value : "";
      // A path cannot address a Hub document. Convert plain labels to Wiki aliases.
      if (href && label && !/[|[\]\n]/.test(label + (href.fragment ?? ""))) {
        record(linkLookupKey("PATH", href.target), { start, before: raw, suffix: (href.fragment ? "#" + href.fragment : "") + "|" + label, target: href.target, inTable });
      }
      return;
    }
    if (node.type !== "text") return;
    let cursor = 0;
    // Protect embeds and escaped brackets as well as links, including their displayed aliases.
    for (const match of raw.matchAll(/\\?\[\\?\[[^\n[\]]*?\\?\]\\?\]/g)) {
      scanText(raw.slice(cursor, match.index), start + cursor);
      const before = match[0];
      cursor = match.index + before.length;
      if (!before.startsWith("[[") || escapedClose.test(before) || /[!\\]/.test(raw[match.index - 1] ?? "")) continue;
      // A table must escape the alias separator, and elsewhere it may be. Keep that escape in the replacement suffix.
      const body = before.slice(2, -2);
      const written = parseWikiLinkParts(body.replace("\\|", "|")).target;
      const target = unescaped(written);
      if (target) record(linkLookupKey("WIKI", target), { start: start + match.index, before, suffix: body.slice(body.indexOf(written) + written.length), target, inTable });
    }
    scanText(raw.slice(cursor), start + cursor);
  }
  walk(tree);
  return { mentions, broken };
}

export function repairPreview(broken: Map<string, BrokenLink[]>, choices: Map<string, string>) {
  const edits: LinkEdit[] = [];
  for (const [key, links] of broken) {
    const title = choices.get(key);
    if (!title || !isWritableAsWikiLink(title)) continue;
    for (const { start, before, suffix } of links) edits.push({ start, before, replaces: key, after: `[[${title}${suffix}]]` });
  }
  return edits.sort((a, b) => a.start - b.start);
}

/** Re-check with the indexer's parser. A surrounding construct can change the meaning of brackets. */
export function applyLinkEdits(markdown: string, edits: LinkEdit[]): string | null {
  let cursor = 0;
  let next = "";
  const counts = new Map<string, number>();
  function count(value: string, delta: number) {
    for (const link of extractDocumentLinks(value)) {
      const key = linkLookupKey(link.kind, link.target);
      counts.set(key, (counts.get(key) ?? 0) + delta);
    }
  }
  count(markdown, 1);
  for (const { start, before, after, replaces } of edits) {
    if (start < cursor || !markdown.startsWith(before, start)) return null;
    next += markdown.slice(cursor, start) + after;
    cursor = start + before.length;
    if (replaces) counts.set(replaces, (counts.get(replaces) ?? 0) - 1);
    if (!extractDocumentLinks(after).length) return null;
    count(after, 1);
  }
  next += markdown.slice(cursor);
  count(next, -1);
  return [...counts.values()].every(n => n === 0) ? next : null;
}
