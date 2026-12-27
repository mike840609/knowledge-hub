import type { IndexedDocumentLinks } from "../ports/document-link-repository";
import { extractDocumentLinks, parseWikiLinkParts } from "./document-links";
import { applyLinkEdits, scanLinkEdits, type BrokenLink, type LinkEdit } from "./link-edits";
import { linkLookupKey } from "./link-graph";
import { buildLinkResolver, documentWikiTarget, normalizeLinkKey, stripMarkdownExtension, type CatalogDocument } from "./link-resolution";
import { shownText } from "./replace-wiki-links";
import { isWritableAsWikiLink } from "./wiki-link-title";

/**
 * Renaming a page updates the `[[Title]]` links to it (`2026-12-27-rename-updates-links-design.md`, part 2). Pure:
 * which links a rename broke, and what each becomes.
 */

/** Per linking document, the page itself included: the targets the rename broke, as written, and how many links have them. */
export type TitleLinks = Map<string, { targets: Set<string>; count: number }>;

/**
 * The wikilinks that opened `documentId` while it was titled `from`, and do not now. Both are asked of the resolver, over
 * the same documents with only this title exchanged, so a link that opened another page of that title is never one of them.
 */
export function titleLinksOf(catalog: readonly CatalogDocument[], indexed: readonly IndexedDocumentLinks[], documentId: string, from: string): TitleLinks {
  const found: TitleLinks = new Map();
  if (!catalog.some((entry) => entry.documentId === documentId)) return found;
  const before = buildLinkResolver(catalog.map((entry) => (entry.documentId === documentId ? { ...entry, title: from } : entry)));
  const now = buildLinkResolver(catalog);
  const origins = new Map(catalog.map((entry) => [entry.documentId, entry]));
  // Most of a Workspace's links name something else: only those of this name are worth resolving.
  const name = normalizeLinkKey(from);
  for (const { documentId: linking, links } of indexed) {
    const origin = origins.get(linking);
    if (!origin) continue;
    for (const link of links) {
      if (link.kind !== "WIKI" || normalizeLinkKey(stripMarkdownExtension(link.target.trim())) !== name) continue;
      const opened = before.resolve(link, origin), opens = now.resolve(link, origin);
      if (opened.status !== "RESOLVED" || opened.documentId !== documentId) continue;
      if (opens.status === "RESOLVED" && opens.documentId === documentId) continue;
      const page = found.get(linking) ?? { targets: new Set<string>(), count: 0 };
      page.targets.add(link.target);
      page.count += 1;
      found.set(linking, page);
    }
  }
  return found;
}

/** Whether `[[title]]` alone is sure to open the document: no other page has the title, and brackets can hold it. */
export function opensByTitle(catalog: readonly CatalogDocument[], documentId: string): boolean {
  const title = catalog.find((entry) => entry.documentId === documentId)?.title;
  if (title === undefined || !isWritableAsWikiLink(title)) return false;
  const name = normalizeLinkKey(title);
  return !catalog.some((entry) => entry.documentId !== documentId && normalizeLinkKey(entry.title) === name);
}

export type RetitledPage = {
  markdown: string;
  changed: number;
  /** Links with one of the targets that could not be rewritten. */
  left: number;
};

/** `markdown` with each link to one of `targets` pointing at the document under its new title. */
export function retitleLinks(
  markdown: string,
  targets: ReadonlySet<string>,
  to: { documentId: string; title: string; byTitle: boolean },
): RetitledPage {
  const matching = (value: string) => extractDocumentLinks(value).filter((link) => link.kind === "WIKI" && targets.has(link.target)).length;
  const { broken } = scanLinkEdits(markdown, [], new Set([...targets].map((target) => linkLookupKey("WIKI", target))));
  const edits: LinkEdit[] = [];
  for (const [key, links] of broken) {
    for (const link of links) {
      const after = targets.has(link.target) ? written(link, to) : null;
      if (after !== null) edits.push({ start: link.start, before: link.before, after, replaces: key });
    }
  }
  edits.sort((left, right) => left.start - right.start);
  const next = edits.length > 0 ? applyLinkEdits(markdown, edits) : null;
  if (next === null) return { markdown, changed: 0, left: matching(markdown) };
  return { markdown: next, changed: edits.length, left: matching(next) };
}

/** What a link becomes, or `null` when nothing written there would be read as that link. */
function written({ before, suffix, inTable, target: shown }: BrokenLink, to: { documentId: string; title: string; byTitle: boolean }): string | null {
  const title = to.title.trim();
  if (to.byTitle) return `[[${title}${suffix.trim()}]]`;
  const target = documentWikiTarget(to.documentId);
  if (/\|/.test(suffix)) return `[[${target}${suffix.trim()}]]`;
  // Without words of its own the link would show the id. It shows the new title, or, where that cannot be written here,
  // the words it showed.
  const parts = parseWikiLinkParts(before.slice(2, -2));
  for (const words of [shownText({ ...parts, target: title }), shownText({ ...parts, target: shown })]) {
    const alias = inTable ? words.replaceAll("|", "\\|") : words;
    const after = `[[${target}${suffix.trim()}${inTable ? "\\|" : "|"}${alias}]]`;
    const read = extractDocumentLinks(after);
    if (read.length === 1 && read[0].target === target && read[0].display === words) return after;
  }
  return null;
}
