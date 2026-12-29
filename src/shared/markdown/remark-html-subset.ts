import type { Link, Nodes, Parents, Root, RootContent } from "mdast";
import type {} from "mdast-util-to-hast";
import { STYLE_ATTRIBUTE, styleFromHtml } from "./inline-style";
import { INLINE_HTML_TAG } from "./remark-known-html";
import { decodeSummaryText, summaryHrefAllowed, summaryInner, summarySegments, type SummarySegment } from "./summary-html";

/** On a toggle heading's `<summary>`, in the reader and the editor: how it is drawn (`globals.css`). */
export const TOGGLE_HEADING_CLASS = "kh-toggle-heading";

/**
 * On a toggle list's summary element: its text is raw HTML, so the link extractor must not read
 * `[[…]]` there as an edge (it is shown literally). A toggle heading's summary holds a heading, so it
 * is not marked and its title's Markdown still yields edges.
 */
export const TOGGLE_LIST_SUMMARY = "khToggleListSummary";

type Tag = { name: string; close: boolean; make?: (inner: RootContent[]) => RootContent };

// Each is the whole of an `html` node, written bare. An attribute, a space, another tag — any of
// it — and the node is not one of these, and stays the text it was written as.
const DETAILS_CLOSE = /^<\/details>$/i;
// A toggle heading (docs/superpowers/specs/2026-12-05-toggle-heading-design.md): `<summary>` opened on the
// opening's next line or as the next block, one heading of depth 1–3, then `</summary>` as a block of its own.
const DETAILS_BARE = /^<details( open)?>$/i;
const DETAILS_HEADING_OPEN = /^<details( open)?>\s*<summary>$/i;
const SUMMARY_OPEN = /^<summary>$/i;
const SUMMARY_CLOSE = /^<\/summary>$/i;
/** The heading depths a toggle heading may have: Notion's three. */
export const TOGGLE_HEADING_DEPTHS: ReadonlySet<number> = new Set([1, 2, 3]);

/** The parents whose children are blocks. The `<div>` this file makes for a `<details>`'s body is one more. */
const FLOW = new Set<Nodes["type"]>(["root", "blockquote", "listItem", "footnoteDefinition"]);

/** An element of ours: `mdast-util-to-hast` makes one of any node that names its tag. */
function element(tagName: string, children: RootContent[], properties: Record<string, boolean | string> = {}, data: Record<string, unknown> = {}): RootContent {
  return { type: "khElement", data: { hName: tagName, hProperties: properties, ...data }, children } as unknown as RootContent;
}

/** The mdast children of a summary: text segments, and a link segment whose href the reader can draw. */
function summaryChildren(node: RootContent, segments: readonly SummarySegment[], base: number): RootContent[] {
  // A newline that survives inside an anchor's own text becomes a space before Milkdown's line-break rule can
  // put a `break` inside the link, which a `text*` title cannot hold. One character for one keeps every offset.
  const oneLine = (text: string) => text.replace(/[\r\n]/g, " ");
  const start = node.position?.start;
  const value = (node as { value: string }).value;
  // Built once, on the first link: a summary with many anchors must not copy the whole block per anchor.
  let lineStarts: number[] | null = null;
  const positionAt = (offset: number): { line: number; column: number; offset?: number } | undefined => {
    if (!start) return undefined;
    if (!lineStarts) {
      lineStarts = [0];
      for (let index = 0; index < value.length; index += 1) if (value[index] === "\n") lineStarts.push(index + 1);
    }
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return {
      line: start.line + low,
      column: offset - lineStarts[low] + (low === 0 ? start.column : 1),
      offset: start.offset === undefined ? undefined : start.offset + offset,
    };
  };
  return segments.map((segment): RootContent => {
    if (segment.kind === "text") return { type: "text", value: segment.text };
    const href = segment.href;
    if (!summaryHrefAllowed(href)) return { type: "text", value: segment.text };
    const start = positionAt(base + segment.offset);
    const end = positionAt(base + segment.offset + segment.length);
    return { type: "link", url: href, children: [{ type: "text", value: oneLine(segment.text) }], ...(start && end ? { position: { start, end } } : {}) } as Link;
  });
}

/**
 * A summary element. The reader trims its content and reads empty as "Details"; the editor keeps it
 * untrimmed (`editing`). An empty summary holds no text node at all, so the editor's parser never
 * calls `addText("")`.
 */
function summary(node: RootContent, inner: string, base: number, editing: boolean): RootContent {
  const data = { [TOGGLE_LIST_SUMMARY]: true };
  if (editing) {
    if (!inner) return element("summary", [], {}, data);
    const segments = summarySegments(inner) ?? [{ kind: "text", text: decodeSummaryText(inner), offset: 0 }];
    return element("summary", summaryChildren(node, segments, base), {}, data);
  }
  const lead = inner.length - inner.trimStart().length;
  const trimmed = inner.trim();
  if (!trimmed) return element("summary", [{ type: "text", value: "Details" }], {}, data);
  const segments = summarySegments(trimmed);
  const children = segments ? summaryChildren(node, segments, base + lead) : [{ type: "text", value: decodeSummaryText(trimmed) } as RootContent];
  return element("summary", children, {}, data);
}

/** A whole-line summary this element is, or null: `<summary>…</summary>` and nothing else. */
function wholeSummary(node: RootContent, editing: boolean): { inner: string; index: number } | null {
  if (node.type !== "html") return null;
  if (!node.value.trimStart().toLowerCase().startsWith("<summary>")) return null;
  const found = summaryInner(node.value);
  if (!found) return null;
  const segments = summarySegments(found.inner.trim());
  if (!segments) return null;
  // In the editor, a title holds every anchor or it is not a title: an href the writer cannot write would be
  // rewritten as text by any unrelated save. The reader still recognizes it and shows the words as text.
  if (editing && segments.some((segment) => segment.kind === "link" && !summaryHrefAllowed(segment.href))) return null;
  return found;
}

/**
 * The `<details …>` opening line and, when it holds one, its summary. The shell is case-insensitive;
 * the inner content must still be the strict text/link grammar. Null when the line is not a details
 * opening of ours, so the whole `<details>` stays the text it was written as.
 */
function detailsOpening(value: string, editing: boolean): { open: boolean; summary: { inner: string; index: number } | null } | null {
  const started = value.trimStart();
  const lead = value.length - started.length;
  const text = started.trimEnd();
  const lower = text.toLowerCase();
  let after: number;
  if (lower.startsWith("<details open>")) after = 14;
  else if (lower.startsWith("<details>")) after = 9;
  else return null;
  const rest = text.slice(after);
  if (!rest.trim()) return { open: after === 14, summary: null };
  if (!rest.trimStart().toLowerCase().startsWith("<summary>")) return null;
  const found = summaryInner(rest);
  if (!found) return null;
  const segments = summarySegments(found.inner.trim());
  if (!segments) return null;
  // See `wholeSummary`: in the editor, one refused anchor means this is not a title at all.
  if (editing && segments.some((segment) => segment.kind === "link" && !summaryHrefAllowed(segment.href))) return null;
  return { open: after === 14, summary: { inner: found.inner, index: lead + after + found.index } };
}

function formatTag(children: readonly RootContent[], index: number, editing = false): Tag | null {
  const node = children[index];
  if (node.type !== "html") return null;
  if (node.value === "</mark>") return { name: "mark", close: true };
  const format = styleFromHtml(node.value);
  if (!format) return null;
  return { name: "mark", close: false, make: inner => editing
    ? { type: "khFormat", format, children: inner } as unknown as RootContent
    : element("span", inner, { [STYLE_ATTRIBUTE]: format }) };
}

function inlineTag(children: readonly RootContent[], index: number): Tag | null {
  const node = children[index];
  const match = node.type === "html" ? INLINE_HTML_TAG.exec(node.value) : null;
  if (!match) return formatTag(children, index);
  const name = match[2].toLowerCase();
  return { name, close: match[1] === "/", make: (inner) => element(name, inner) };
}

const isHtml = (node: RootContent | undefined, pattern: RegExp) => node?.type === "html" && pattern.test(node.value.trim());

/**
 * The toggle heading opened at `index`, or null. Decided before pairing, from the blocks that follow, so an
 * opening that is not one is no opening at all and never takes the `</details>` of a toggle around it.
 * `at` is where the heading is among the blocks after the opening.
 */
function toggleHeadingAt(children: readonly RootContent[], index: number): { open: boolean; at: number } | null {
  const node = children[index];
  if (node?.type !== "html") return null;
  const html = node.value.trim();
  const joined = DETAILS_HEADING_OPEN.exec(html);
  const bare = joined ? null : DETAILS_BARE.exec(html);
  if (!joined && !(bare && isHtml(children[index + 1], SUMMARY_OPEN))) return null;
  const at = joined ? 0 : 1;
  const heading = children[index + 1 + at];
  if (heading?.type !== "heading" || !TOGGLE_HEADING_DEPTHS.has(heading.depth)) return null;
  if (!isHtml(children[index + 2 + at], SUMMARY_CLOSE)) return null;
  return { open: Boolean((joined ?? bare)![1]), at };
}

function detailsTag(children: readonly RootContent[], index: number, editing = false): Tag | null {
  const node = children[index];
  if (node.type !== "html") return null;
  if (DETAILS_CLOSE.test(node.value.trim())) return { name: "details", close: true };
  const toggle = toggleHeadingAt(children, index);
  if (toggle) {
    return {
      name: "details",
      close: false,
      // The heading stays the Markdown heading it was: its anchor, outline entry and links are a heading's.
      make: (inner) => element("details", [
        element("summary", [inner[toggle.at]], { className: TOGGLE_HEADING_CLASS }),
        element("div", inner.slice(toggle.at + 2)),
      ], toggle.open ? { open: true } : {}),
    };
  }
  const opening = detailsOpening(node.value, editing);
  if (!opening) return null;
  return {
    name: "details",
    close: false,
    make: (inner) => {
      // The summary may be on the opening line, or the block right after it.
      const whole = opening.summary ? null : wholeSummary(inner[0], editing);
      const title = opening.summary
        ? summary(node, opening.summary.inner, opening.summary.index, editing)
        : whole
          ? summary(inner[0], whole.inner, whole.index, editing)
          : summary(node, "", 0, editing);
      // Without one of its own it is given one: the browser's would be drawn its way, not the product's.
      const body = element("div", whole ? inner.slice(1) : inner);
      return element("details", [title, body], opening.open ? { open: true } : {});
    },
  };
}

/**
 * Pairs the opening and closing tags among one parent's children and puts an element of ours
 * around what is between them. A closing tag takes the nearest opening one of its name; an opening
 * tag left without one — and a closing tag that found none — is not touched, so it is still shown
 * as text.
 */
function pair(parent: Parents, read: (children: readonly RootContent[], index: number) => Tag | null): void {
  const children = parent.children as RootContent[];
  const open: { tag: Tag; at: number }[] = [];
  for (let index = 0; index < children.length; index += 1) {
    const tag = read(children, index);
    if (!tag) continue;
    if (!tag.close) {
      open.push({ tag, at: index });
      continue;
    }
    const found = open.map((entry) => entry.tag.name).lastIndexOf(tag.name);
    if (found === -1) continue;
    const { tag: opening, at } = open[found];
    open.length = found;
    const element = opening.make!(children.slice(at + 1, index));
    const id = children[at].data?.hProperties?.id;
    if (opening.name === "details" && id && element.data?.hProperties) element.data.hProperties.id = id;
    children.splice(at, index - at + 1, element);
    index = at;
  }
}

// Pair first, then walk the new children (including a details body).
// These passes need no child indexes. Looking one up with indexOf at every
// visit makes processing a long sequence of paragraphs quadratic.
function walkParents(node: Nodes, apply: (parent: Parents) => void) {
  if (!("children" in node)) return;
  apply(node);
  for (const child of node.children) walkParents(child, apply);
}

/**
 * The HTML the reader shows as what it means, beyond `<br>` and comments (`remark-known-html.ts`):
 * `<u>`, `<sub>`, `<sup>`, `<kbd>` and `<mark>` around the content of one paragraph, and
 * `<details>` with an optional `<summary>` around blocks
 * (docs/superpowers/specs/2026-10-12-reader-html-subset-design.md), and a `<details>` whose `<summary>` holds
 * one Markdown heading of depth 1–3, a toggle heading (docs/superpowers/specs/2026-12-05-toggle-heading-design.md).
 *
 * A toggle list's title may hold a link: `<summary>Outer <a href="…">words</a></summary>` is a real
 * Markdown link, drawn through the existing anchor (2026-12-08 toggle title link spec, decision 3a).
 *
 * It never passes HTML on. It recognises a tag written exactly, and makes the element itself —
 * the bare tags and a strict palette span, plus a `<details>`'s `open` and the
 * `href` of an exact `<a>` inside a toggle list's summary, checked by `summaryHrefAllowed`
 * (a toggle heading's `summary` carries a class of ours). What it does not recognise it
 * leaves alone, and the renderer shows that as text, as it always has. So the worst it can do with
 * something it was not written for is fail to draw it.
 */
export function remarkHtmlSubset() {
  return (tree: Root) => {
    walkParents(tree, (node) => {
      // A `<details>` holds blocks and sits among blocks; the inline tags hold a line's content and sit in one.
      pair(node, FLOW.has(node.type) || node.data?.hName === "div" ? detailsTag : inlineTag);
    });
  };
}

/** The editor uses the same strict disclosure recognizer, without converting inline HTML. */
export function remarkDetailsSubset() {
  return (tree: Root) => {
    walkParents(tree, (node) => {
      if (FLOW.has(node.type) || node.data?.hName === "div") pair(node, (children, index) => detailsTag(children, index, true));
      else pair(node, (children, index) => formatTag(children, index, true));
    });
    walkParents(tree, node => {
      if (node.data?.hName === "div") {
        node.children = node.children.map(child => child.type === "html" ? { type: "paragraph", children: [child] } : child) as typeof node.children;
      }
    });
  };
}

export { decodeSummaryText } from "./summary-html";
