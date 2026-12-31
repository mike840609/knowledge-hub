import type { Definition, Link, LinkReference, Nodes, Root, Text } from "mdast";
import { toString } from "mdast-util-to-string";
import { visit } from "unist-util-visit";
import { imageAssetId } from "@/lib/note-images";
import { parseMarkdown } from "@/shared/markdown/parse";
import { remarkBlockLinks } from "@/shared/markdown/remark-block-links";
import { remarkKnownHtml } from "@/shared/markdown/remark-known-html";
import { remarkHtmlSubset, TOGGLE_LIST_SUMMARY } from "@/shared/markdown/remark-html-subset";

/**
 * Bumped whenever the syntax rules below change what a given Markdown text
 * yields. The link index records the version it was extracted with, so a
 * changed rule marks every earlier row stale and `db:reindex-document-links`
 * finds them (spec §5, §7.4).
 *
 * Version 2 reads `<a href>` inside a toggle list's `<summary>`
 * (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md,
 * decision 5). Version 3 finds relative Markdown links whose extension uses
 * an HTML character reference or percent escape, which version-2 rows missed
 * before parsing. Every earlier row is excluded by the read joins, so
 * `db:reindex-document-links` (or `make db-reindex-links`) is a deploy step,
 * not a later cleanup.
 */
export const LINK_EXTRACTOR_VERSION = 3;

/** Data-volume guards, not semantics: a document that hits them is not a document, it is a dump. */
export const MAX_LINKS_PER_DOCUMENT = 2000;
export const MAX_LINK_TARGET_LENGTH = 512;
export const MAX_LINK_FRAGMENT_LENGTH = 512;
export const MAX_LINK_DISPLAY_LENGTH = 512;

export type LinkKind = "WIKI" | "PATH";

export type ExtractedLink = {
  kind: LinkKind;
  /**
   * WIKI: the name or `path/name` written between the brackets, without
   * `#fragment` or `|alias`. PATH: the decoded relative path, without
   * `#fragment` or `?query`. Never empty.
   */
  target: string;
  /** A heading's text (WIKI) or an anchor (PATH); a `^block` id is dropped. */
  fragment: string | null;
  /** The alias of a WIKI link, or the link text of a PATH link. */
  display: string | null;
  /** 1-based line within the Markdown body, for showing where a backlink sits. */
  line: number;
  /** Order of appearance; unique within a document. */
  ordinal: number;
};

/** `!` right before the brackets makes it an embed, which is not a link (spec §2). */
const WIKI_LINK = /(?<!!)\[\[([^[\]\n]+?)\]\]/g;
const URL_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
/**
 * A necessary condition, checked before the (costly) parse: a link to another
 * document needs `[[`, a URL that ends in a Markdown extension, or a link with
 * an HTML character reference or percent escape that the parser decodes into
 * one. Parsing is about 1.7 ms per KB and most of an extraction's cost, so a
 * document with no hint at all skips the parse.
 *
 * Deliberately a superset: the fast literal shortcut keeps the original
 * `/\[\[|\.md|\.markdown/i` check, and otherwise a valid entity or percent
 * escape only counts beside a literal `[` or the exact `<a href=` context the
 * toggle-summary reader needs. This can parse a false positive (prose with an
 * entity and a bracket), while still skipping ordinary prose with entities or
 * percent signs, and it catches mixed forms such as `b&#37;2Emd` (CommonMark
 * decodes the entity first and `parseDocumentHref` decodes the percent escape
 * next). A false positive only costs a parse; a false negative would be a link
 * the index never sees.
 */
const LITERAL_LINK_HINT = /\[\[|\.md|\.markdown/i;
const ENCODED_CHARACTER_INDICATOR = /&(?:#[0-9]{1,7}|#[xX][0-9a-f]{1,6}|[a-z][a-z0-9]{0,30});|%[0-9a-f]{2}/i;
export function mayLinkToADocument(markdown: string): boolean {
  if (LITERAL_LINK_HINT.test(markdown)) return true;
  if (!markdown.includes("[") && !markdown.includes("<a href=")) return false;
  return ENCODED_CHARACTER_INDICATOR.test(markdown);
}
const MARKDOWN_FILE = /\.(?:md|markdown)$/i;

function truncate(value: string, maxCodePoints: number): string {
  const points = Array.from(value);
  return points.length <= maxCodePoints ? value : points.slice(0, maxCodePoints).join("");
}

function withinLimit(value: string, maxCodePoints: number): boolean {
  // `length` counts UTF-16 units, which is never fewer than code points, so it
  // is a safe cheap rejection before the exact count.
  return value.length <= maxCodePoints || Array.from(value).length <= maxCodePoints;
}

/**
 * `Target#Heading|Alias` → its parts. `target` is empty for `[[#Heading]]`,
 * which is an anchor within the page rather than a link to another document.
 */
export function parseWikiLinkParts(body: string): { target: string; fragment: string | null; alias: string | null } {
  const pipe = body.indexOf("|");
  const left = pipe === -1 ? body : body.slice(0, pipe);
  const alias = pipe === -1 ? null : body.slice(pipe + 1).trim() || null;
  const hash = left.indexOf("#");
  const target = (hash === -1 ? left : left.slice(0, hash)).trim();
  const rawFragment = hash === -1 ? "" : left.slice(hash + 1).trim();
  // `#^block-id` addresses a paragraph, which the reader cannot follow; the
  // link still points at the document.
  const fragment = rawFragment === "" || rawFragment.startsWith("^") ? null : rawFragment;
  return { target, fragment, alias };
}

/** As `parseWikiLinkParts`, or `null` when there is no target to link to. */
export function parseWikiLinkBody(body: string): { target: string; fragment: string | null; alias: string | null } | null {
  const parts = parseWikiLinkParts(body);
  return parts.target === "" ? null : parts;
}

/**
 * The document link a Markdown URL is, or `null` when it is anything else — an
 * external address, an attachment, an image, an in-page anchor. Only a
 * relative path to a Markdown file is a link to another document.
 */
export function parseDocumentHref(url: string): { target: string; fragment: string | null } | null {
  if (url === "" || url.startsWith("#") || url.startsWith("//") || URL_SCHEME.test(url)) return null;
  const hash = url.indexOf("#");
  const beforeFragment = hash === -1 ? url : url.slice(0, hash);
  const rawFragment = hash === -1 ? "" : url.slice(hash + 1);
  const query = beforeFragment.indexOf("?");
  const rawPath = query === -1 ? beforeFragment : beforeFragment.slice(0, query);
  let path = rawPath;
  try {
    path = decodeURI(rawPath);
  } catch {
    // A literal `%` that is not an escape: keep what was written.
  }
  if (!MARKDOWN_FILE.test(path)) return null;
  let fragment: string | null = rawFragment === "" ? null : rawFragment;
  if (fragment !== null) {
    try {
      fragment = decodeURIComponent(fragment);
    } catch {
      // keep as written
    }
  }
  return { target: path, fragment };
}

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/**
 * The text a Markdown source span reads as once backslash escapes are
 * resolved, and which characters of it were escaped. The tree keeps only the
 * resolved text, so `\[\[x\]\]` and `[[x]]` look identical there; this is how
 * the two are told apart.
 */
function unescapeWithMask(raw: string): { text: string; escaped: boolean[] } {
  let text = "";
  const escaped: boolean[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === "\\" && index + 1 < raw.length && ASCII_PUNCTUATION.test(raw[index + 1])) {
      text += raw[index + 1];
      escaped.push(true);
      index += 1;
    } else {
      text += raw[index];
      escaped.push(false);
    }
  }
  return { text, escaped };
}

export type WikiLinkMatch = {
  /** Where the `[[` starts in the text node's value. */
  index: number;
  /** Length of the whole `[[…]]`. */
  length: number;
  /** Empty for `[[#Heading]]`. */
  target: string;
  fragment: string | null;
  alias: string | null;
};

/**
 * The `[[…]]` links written in one text node, in order. The single place that
 * decides what counts as one, used both to index a document and to render it:
 * two copies of these rules would let the graph show an edge the page does not,
 * or the page show a link the graph does not know about.
 *
 * An embed (`![[…]]`) is not a link, and neither is an escaped one
 * (`\[\[x\]\]`), which reaches the tree as `[[x]]` — the source span is
 * consulted to tell the two apart.
 */
export function findWikiLinks(node: Pick<Text, "value" | "position">, markdown: string): WikiLinkMatch[] {
  // Most text nodes have no link. The escape mask otherwise allocates a
  // character and a boolean for every code unit of every paragraph.
  if (!node.value.includes("[[")) return [];
  const start = node.position?.start;
  const end = node.position?.end;
  const raw = start?.offset !== undefined && end?.offset !== undefined ? markdown.slice(start.offset, end.offset) : null;
  let escaped: boolean[] | null = null;
  if (raw !== null && raw !== node.value) {
    const mask = unescapeWithMask(raw);
    if (mask.text === node.value) escaped = mask.escaped;
    // The span does not read back as the node's text (an entity, a stripped
    // indent), so escapes cannot be located; without a literal `[[` anywhere
    // in it there is nothing here that was written as a link.
    else if (!raw.includes("[[")) return [];
  }
  const matches: WikiLinkMatch[] = [];
  for (const match of node.value.matchAll(WIKI_LINK)) {
    const first = match.index ?? 0;
    const last = first + match[0].length - 1;
    if (escaped && (escaped[first] || escaped[first + 1] || escaped[last] || escaped[last - 1])) continue;
    const parts = parseWikiLinkParts(match[1]);
    if (parts.target === "" && parts.fragment === null) continue;
    matches.push({ index: first, length: match[0].length, ...parts });
  }
  return matches;
}

type Found = { offset: number; link: Omit<ExtractedLink, "ordinal"> };

function collect(markdown: string, tree: Root, images?: Set<string>): Found[] {
  const found: Found[] = [];

  const definitions = new Map<string, string>();
  visit(tree, "definition", (node: Definition) => {
    if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  });

  // Only actual image nodes grant access. Images inside a link count too.
  if (images) visit(tree, node => {
    const url = node.type === "image" ? node.url
      : node.type === "imageReference" ? definitions.get(node.identifier) : undefined;
    const id = url && imageAssetId(url);
    if (id) images.add(id);
  });
  // An image can require parsing a document the versioned link extractor
  // would skip. Use its same candidate rule when saving and reindexing.
  if (images && !mayLinkToADocument(markdown)) return [];

  const addPathLink = (node: Link | LinkReference, url: string) => {
    const parsed = parseDocumentHref(url);
    if (!parsed || !withinLimit(parsed.target, MAX_LINK_TARGET_LENGTH)) return;
    const display = toString(node).trim();
    found.push({
      offset: node.position?.start.offset ?? 0,
      link: {
        kind: "PATH",
        target: parsed.target,
        fragment: parsed.fragment === null ? null : truncate(parsed.fragment, MAX_LINK_FRAGMENT_LENGTH),
        display: display === "" ? null : truncate(display, MAX_LINK_DISPLAY_LENGTH),
        line: Math.max(1, node.position?.start.line ?? 1),
      },
    });
  };

  visit(tree, "link", (node: Link) => addPathLink(node, node.url));
  visit(tree, "linkReference", (node: LinkReference) => {
    const url = definitions.get(node.identifier);
    if (url !== undefined) addPathLink(node, url);
  });

  const addWikiLinks = (node: Text) => {
    const start = node.position?.start;
    for (const match of findWikiLinks(node, markdown)) {
      // `[[#Heading]]` is an anchor within the page, not an edge.
      if (match.target === "" || !withinLimit(match.target, MAX_LINK_TARGET_LENGTH)) continue;
      const newlinesBefore = node.value.slice(0, match.index).split("\n").length - 1;
      found.push({
        offset: (start?.offset ?? 0) + match.index,
        link: {
          kind: "WIKI",
          target: match.target,
          fragment: match.fragment === null ? null : truncate(match.fragment, MAX_LINK_FRAGMENT_LENGTH),
          display: match.alias === null ? null : truncate(match.alias, MAX_LINK_DISPLAY_LENGTH),
          line: Math.max(1, (start?.line ?? 1) + newlinesBefore),
        },
      });
    }
  };

  // Text nodes only: `[[x]]` in a code span or block, or in raw HTML, is
  // being shown, not written as a link. Text already inside a link keeps that
  // link's meaning, so the walk stops descending there. A toggle list's summary
  // is raw HTML: its text is shown literally, so `[[x]]` there is not an edge
  // (a toggle heading's summary holds Markdown and is not marked).
  const walk = (node: Nodes) => {
    if ((node as { type: string }).type === "khElement" && Boolean((node.data as Record<string, unknown> | undefined)?.[TOGGLE_LIST_SUMMARY])) return;
    if (node.type === "text") {
      addWikiLinks(node);
      return;
    }
    if (node.type === "link" || node.type === "linkReference") return;
    if ("children" in node) for (const child of node.children) walk(child);
  };
  walk(tree);

  return found;
}

/**
 * Every link to another document written in a Markdown body, in reading
 * order (spec §5). Pure: the same text always yields the same list, and it
 * parses with the configuration the renderer uses, so what is indexed is what
 * a reader sees as a link.
 */
export function extractDocumentLinks(markdown: string, readTree?: typeof parseMarkdown): ExtractedLink[] {
  if (!mayLinkToADocument(markdown)) return [];
  return extractReferences(markdown, readTree);
}

/** One parse and one definition map for links and pictures in a saved revision. */
export function extractRevisionReferences(markdown: string, readTree?: typeof parseMarkdown): { links: ExtractedLink[]; imageIds: string[] } {
  if (!markdown.includes("![")) return { links: extractDocumentLinks(markdown, readTree), imageIds: [] };
  const images = new Set<string>();
  const links = extractReferences(markdown, readTree, images);
  return { links, imageIds: [...images] };
}

function extractReferences(markdown: string, readTree?: typeof parseMarkdown, images?: Set<string>): ExtractedLink[] {
  // The reader's own recognizers, in the reader's order, so exactly the summaries the page draws
  // exist here as `khElement` nodes — including the pairing rules and the HTML a comment removes.
  let tree = (readTree ?? parseMarkdown)(markdown);
  if (markdown.includes("<")) {
    // Only these HTML recognizers mutate the tree. A server render may
    // still need the original for its outline and review paths.
    if (readTree) tree = structuredClone(tree);
    remarkBlockLinks()(tree);
    remarkKnownHtml()(tree);
    remarkHtmlSubset()(tree);
  }
  const found = collect(markdown, tree, images);
  found.sort((left, right) => left.offset - right.offset);
  return found.slice(0, MAX_LINKS_PER_DOCUMENT).map(({ link }, ordinal) => ({ ...link, ordinal }));
}
