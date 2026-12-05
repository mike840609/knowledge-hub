import type { Nodes, Parents, Root, RootContent } from "mdast";
import type {} from "mdast-util-to-hast";
import { visit } from "unist-util-visit";
import { INLINE_HTML_TAG } from "./remark-known-html";

/** On a toggle heading's `<summary>`, in the reader and the editor: how it is drawn (`globals.css`). */
export const TOGGLE_HEADING_CLASS = "kh-toggle-heading";

type Tag = { name: string; close: boolean; make?: (inner: RootContent[]) => RootContent };

// Each is the whole of an `html` node, written bare. An attribute, a space, another tag — any of
// it — and the node is not one of these, and stays the text it was written as.
const SUMMARY = "<summary>([^<>]*)</summary>";
const DETAILS_OPEN = new RegExp(`^<details( open)?>\\s*(?:${SUMMARY})?$`, "i");
const DETAILS_CLOSE = /^<\/details>$/i;
const SUMMARY_ALONE = new RegExp(`^${SUMMARY}$`, "i");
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
function element(tagName: string, children: RootContent[], properties: Record<string, boolean | string> = {}): RootContent {
  return { type: "khElement", data: { hName: tagName, hProperties: properties }, children } as unknown as RootContent;
}

/** Decode the three entities the editor emits, once, into a safe text node. */
export function decodeSummaryText(text: string): string {
  return text.replace(/&(amp|lt|gt);/g, (_match, name: string) => ({ amp: "&", lt: "<", gt: ">" })[name]!);
}

function summary(text: string): RootContent {
  return element("summary", [{ type: "text", value: decodeSummaryText(text) }]);
}

function inlineTag(children: readonly RootContent[], index: number): Tag | null {
  const node = children[index];
  const match = node.type === "html" ? INLINE_HTML_TAG.exec(node.value) : null;
  if (!match) return null;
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
  const html = node.value.trim();
  if (DETAILS_CLOSE.test(html)) return { name: "details", close: true };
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
  const open = DETAILS_OPEN.exec(html);
  if (!open) return null;
  return {
    name: "details",
    close: false,
    make: (inner) => {
      // The summary may be on the opening line, or the block right after it.
      const alone = open[2] === undefined && inner[0]?.type === "html" ? SUMMARY_ALONE.exec(inner[0].value.trim()) : null;
      // Without one of its own it is given one: the browser's would be drawn its way, not the product's.
      const rawTitle = open[2] ?? alone?.[1] ?? "";
      const title = editing ? rawTitle : rawTitle.trim() || "Details";
      const body = element("div", alone ? inner.slice(1) : inner);
      return element("details", [summary(title), body], open[1] ? { open: true } : {});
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
    children.splice(at, index - at + 1, opening.make!(children.slice(at + 1, index)));
    index = at;
  }
}

/**
 * The HTML the reader shows as what it means, beyond `<br>` and comments (`remark-known-html.ts`):
 * `<u>`, `<sub>`, `<sup>`, `<kbd>` and `<mark>` around the content of one paragraph, and
 * `<details>` with an optional `<summary>` around blocks
 * (docs/superpowers/specs/2026-10-12-reader-html-subset-design.md), and a `<details>` whose `<summary>` holds
 * one Markdown heading of depth 1–3, a toggle heading (docs/superpowers/specs/2026-12-05-toggle-heading-design.md).
 *
 * It never passes HTML on. It recognises a tag written exactly, and makes the element itself —
 * one of seven names, with no attribute from the author but a `<details>`'s `open` (a toggle
 * heading's `summary` carries a class of ours). What it does not recognise it
 * leaves alone, and the renderer shows that as text, as it always has. So the worst it can do with
 * something it was not written for is fail to draw it.
 */
export function remarkHtmlSubset() {
  return (tree: Root) => {
    visit(tree, (node) => {
      if (!("children" in node)) return;
      // A `<details>` holds blocks and sits among blocks; the inline tags hold a line's content and sit in one.
      pair(node, FLOW.has(node.type) || node.data?.hName === "div" ? detailsTag : inlineTag);
    });
  };
}

/** The editor uses the same strict disclosure recognizer, without converting inline HTML. */
export function remarkDetailsSubset() {
  return (tree: Root) => {
    visit(tree, (node) => {
      if ("children" in node && (FLOW.has(node.type) || node.data?.hName === "div")) pair(node, (children, index) => detailsTag(children, index, true));
    });
    visit(tree, node => {
      if ("children" in node && node.data?.hName === "div") {
        node.children = node.children.map(child => child.type === "html" ? { type: "paragraph", children: [child] } : child) as typeof node.children;
      }
    });
  };
}
