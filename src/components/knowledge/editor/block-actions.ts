import { boundLinkLabels } from "@/shared/markdown/bound-link-labels";
import type { Node as ProseNode, ResolvedPos } from "@milkdown/kit/prose/model";
import { Fragment } from "@milkdown/kit/prose/model";
import { closeHistory } from "@milkdown/kit/prose/history";
import { NodeSelection, Selection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { ReplaceAroundStep } from "@milkdown/kit/prose/transform";
import type { EditorView } from "@milkdown/kit/prose/view";
import { calloutKind } from "@/shared/markdown/remark-callouts";
import { htmlAsText } from "@/shared/markdown/remark-known-html";
import { summaryHrefAllowed } from "@/shared/markdown/summary-html";
import { summaryFromInline } from "./summary-content";

/**
 * A heading's words as the reader counts them for its anchor: a wikilink in its written form (`[[Page]]`), an image as its
 * alt text, an inline `<br>` as a space (`htmlAsText`, as the reader reads it). `textContent` drops both, so a heading holding one would be given another id here than the reader gives it.
 */
export function headingText(node: ProseNode, labels = false): string {
  return node.textBetween(0, node.content.size, "", (leaf) => {
    if (leaf.type.name === "wiki_link") {
      const raw = String(leaf.attrs.raw ?? "");
      return labels ? boundLinkLabels(raw) : raw;
    }
    return leaf.type.name === "html" ? htmlAsText(String(leaf.attrs.value ?? "")) : String(leaf.attrs.alt ?? "");
  }).trim();
}

export type EditorBlock = { pos: number; node: ProseNode };
export function topLevelBlocks(doc: ProseNode): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  doc.forEach((node, pos) => blocks.push({ pos, node }));
  return blocks;
}

/** A direct paragraph in a visible Toggle body. A closed ancestor also hides a nested open Toggle. */
export function isToggleBodyParagraph($pos: ResolvedPos): boolean {
  if ($pos.parent.type.name !== "details_body" || $pos.nodeAfter?.type.name !== "paragraph") return false;
  for (let depth = $pos.depth - 1; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === "details" && !node.attrs.open) return false;
  }
  return true;
}

/** Resolve a block for the actions that support it, including visible Toggle paragraphs when requested. */
export type BlockTarget = { pos: number; node: ProseNode; parent: ProseNode; index: number };
export function blockTarget(doc: ProseNode, pos: number, includeToggleParagraph = false): BlockTarget | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (parent.type.name !== "doc" && parent.type.name !== "bullet_list" && parent.type.name !== "ordered_list" && !(includeToggleParagraph && isToggleBodyParagraph($pos))) return null;
  const index = $pos.index();
  if (index >= parent.childCount) return null;
  const node = parent.child(index);
  if (!parent.canReplaceWith(index, index + 1, node.type)) return null;
  return { pos, node, parent, index };
}

/** Every block in the same parent as `pos`, in document order — siblings, not the whole document. */
export function siblingBlocks(doc: ProseNode, pos: number): EditorBlock[] {
  const $pos = doc.resolve(pos);
  const start = $pos.start();
  const blocks: EditorBlock[] = [];
  $pos.parent.forEach((node, offset) => blocks.push({ pos: start + offset, node }));
  return blocks;
}

export type BlockKind =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "bullet"
  | "ordered"
  | "task"
  | "quote"
  | "code"
  | "toggle"
  | "toggleH1"
  | "toggleH2"
  | "toggleH3"
  | "callout"
  | "other";

const LIST_KINDS: ReadonlySet<BlockKind> = new Set(["bullet", "ordered", "task"]);
/** A toggle whose title is a heading of that level (docs/superpowers/specs/2026-12-05-toggle-heading-design.md). */
const TOGGLE_HEADING_KINDS: ReadonlySet<BlockKind> = new Set(["toggleH1", "toggleH2", "toggleH3"]);
const toggleHeadingLevel = (kind: BlockKind) => Number(kind.slice(-1));
/** A quote the reader draws as a callout: its marker is alone on the first line (reader-hints.ts's rule). */
function calloutOf(quote: ProseNode): string | null {
  const paragraph = quote.firstChild;
  const line = paragraph?.type.name === "paragraph" ? paragraph.firstChild : null;
  if (!paragraph || !line?.isText) return null;
  const next = paragraph.maybeChild(1);
  if (next && next.type.name !== "hardbreak") return null;
  return calloutKind(line.text ?? "");
}

/** What the block is now, for the menu's labels and for which conversions keep every byte. */
export function blockKind(node: ProseNode): BlockKind {
  switch (node.type.name) {
    case "paragraph":
      return "paragraph";
    case "heading": {
      const level = Number(node.attrs.level);
      return level === 2 ? "h2" : level === 3 ? "h3" : level === 4 ? "h4" : level === 5 ? "h5" : level === 6 ? "h6" : "h1";
    }
    case "list_item": {
      if (node.attrs.checked != null) return "task";
      return node.attrs.listType === "ordered" ? "ordered" : "bullet";
    }
    case "bullet_list":
      return node.firstChild?.attrs.checked == null ? "bullet" : "task";
    case "ordered_list":
      return "ordered";
    case "blockquote":
      return calloutOf(node) ? "callout" : "quote";
    case "code_block":
      return "code";
    case "details": {
      if (node.firstChild?.type.name !== "details_heading") return "toggle";
      const level = Number(node.firstChild.firstChild?.attrs.level);
      return level === 1 ? "toggleH1" : level === 2 ? "toggleH2" : level === 3 ? "toggleH3" : "other";
    }
    default:
      return "other";
  }
}

/** Text-only conversions cannot preserve inline images, even inside a quote or list. */
function hasImage(node: ProseNode): boolean {
  let found = false;
  node.descendants(child => {
    if (child.type.name === "image") found = true;
    return !found;
  });
  return found;
}

/**
 * The CommonMark shortcut and fence input rule both use setBlockType.
 * ProseMirror deletes incompatible children before changing the wrapper to
 * code, so inspect the original block, even for a multi-block conversion.
 */
export function keepsImagesInCodeConversion(tr: Transaction): boolean {
  return tr.steps.every((step, index) => {
    if (!(step instanceof ReplaceAroundStep) || step.slice.content.firstChild?.type.name !== "code_block") return true;
    let originalPos = step.from;
    for (let i = index - 1; i >= 0; i--) {
      originalPos = tr.mapping.maps[i].invert().map(originalPos);
    }
    const original = tr.before.nodeAt(originalPos);
    return !original?.isTextblock || !hasImage(original);
  });
}

/**
 * A conversion that would drop content is not offered. A list of several
 * items can become paragraphs (one each) or another list, but not a single
 * heading, quote or code block: the other items would disappear.
 */
export function canTurnInto(node: ProseNode, target: BlockKind): boolean {
  const current = blockKind(node);
  if (current === "other" || current === target) return false;
  if (target === "code" && hasImage(node)) return false;
  // A toggle holds a summary and a body; no single block conversion can keep both. A toggle heading
  // can only change its level, which keeps both.
  if (node.type.name === "details") return TOGGLE_HEADING_KINDS.has(current) && TOGGLE_HEADING_KINDS.has(target);
  // A toggle heading's title is a heading, so a paragraph's or a heading's inline content goes into it whole.
  if (TOGGLE_HEADING_KINDS.has(target)) return node.type.name === "paragraph" || node.type.name === "heading";
  // A toggle or callout is a wrapper of its own; only a paragraph's or heading's words can become one.
  if (target === "toggle" || target === "callout") {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return false;
    // A toggle's summary keeps text and a representable link: a wikilink would stay as words but lose its edge,
    // an image its address, another mark its meaning and an unrepresentable link would be dropped on writing.
    // Offer it only where nothing would be lost (a line break becomes a space).
    if (target === "toggle") {
      let plain = true;
      node.forEach((child) => {
        if (child.type.name === "hardbreak") return;
        if (!child.isText) { plain = false; return; }
        for (const mark of child.marks) {
          if (mark.type.name !== "link" || !summaryHrefAllowed(String(mark.attrs.href ?? ""))) plain = false;
        }
      });
      return plain;
    }
    return true;
  }
  if (node.type.name === "list_item") {
    // Another list keeps the item (and any nested list) whole, splitting the list around it.
    if (LIST_KINDS.has(target)) return true;
    // A leaf (paragraph, heading, quote, code) takes one textblock's words and nothing else.
    return node.childCount === 1 && node.firstChild?.isTextblock === true;
  }
  const list = node.type.name === "bullet_list" || node.type.name === "ordered_list";
  if (list) {
    // Every item must be a single textblock: a nested list has content a
    // paragraph or heading cannot carry, and dropping it is not a "turn into".
    let simple = node.childCount > 0;
    node.forEach((item) => {
      if (item.childCount !== 1 || !item.firstChild?.isTextblock) simple = false;
    });
    if (!simple) return false;
    // Another list keeps every item; a leaf block needs a single item's text.
    return target === "paragraph" || LIST_KINDS.has(target) || node.childCount === 1;
  }
  if (node.type.name === "blockquote") {
    let paragraphs = node.childCount > 0;
    node.forEach((child) => { if (!child.isTextblock) paragraphs = false; });
    if (target === "paragraph") return paragraphs;
    return node.childCount === 1 && node.firstChild?.isTextblock === true;
  }
  return true;
}

export function canTurnToggleParagraphInto(kind: BlockKind): boolean {
  return kind === "quote" || LIST_KINDS.has(kind);
}

/** The inline content a leaf block would take from this one, without its block wrapper. */
function inlineContent(node: ProseNode, schema: EditorView["state"]["schema"]): Fragment {
  if (node.isTextblock) return node.content;
  if (node.type.name === "code_block") return node.textContent ? Fragment.from(schema.text(node.textContent)) : Fragment.empty;
  let found: Fragment = Fragment.empty;
  node.descendants((child) => {
    if (found.size > 0) return false;
    if (child.isTextblock) {
      found = child.content;
      return false;
    }
    return true;
  });
  return found;
}

/** A paragraph of this block's inline content. Pictures side by side stay a row; the blocks that reach here hold one textblock at most. */
function paragraphFrom(node: ProseNode, schema: EditorView["state"]["schema"]): ProseNode {
  let { imageRow } = node.attrs;
  node.descendants((child) => { imageRow ??= child.attrs.imageRow; });
  return schema.nodes.paragraph.create({ imageRow }, inlineContent(node, schema));
}

function listFrom(node: ProseNode, target: BlockKind, schema: EditorView["state"]["schema"]): ProseNode {
  const ordered = target === "ordered";
  const itemAttrs = (checked: boolean | null, index: number) => ({
    listType: ordered ? "ordered" : "bullet",
    label: ordered ? `${index + 1}.` : "-",
    ...(checked === null ? {} : { checked }),
  });
  if (node.type.name === "bullet_list" || node.type.name === "ordered_list") {
    const items: ProseNode[] = [];
    node.forEach((item, _offset, index) => {
      items.push(schema.nodes.list_item.create(itemAttrs(target === "task" ? false : null, index), item.content));
    });
    return (ordered ? schema.nodes.ordered_list : schema.nodes.bullet_list).create(ordered ? { order: 1 } : null, items);
  }
  const item = schema.nodes.list_item.create(itemAttrs(target === "task" ? false : null, 0), paragraphFrom(node, schema));
  return (ordered ? schema.nodes.ordered_list : schema.nodes.bullet_list).create(ordered ? { order: 1 } : null, item);
}

type LeafKind = "paragraph" | "h1" | "h2" | "h3" | "quote" | "code";

/** Text written into a code block, up to an inline-content offset in its source. */
export function codeText(node: ProseNode, end = node.content.size): string {
  return node.textBetween(0, end, "\n", (leaf) => {
    if (leaf.type.name === "wiki_link") return String(leaf.attrs.raw ?? "");
    if (leaf.type.name === "hardbreak") return "\n";
    return String(leaf.attrs.alt ?? "");
  });
}

function leafFrom(node: ProseNode, target: LeafKind, schema: EditorView["state"]["schema"]): ProseNode {
  const inline = inlineContent(node, schema);
  switch (target) {
    case "paragraph":
      return paragraphFrom(node, schema);
    case "h1":
    case "h2":
    case "h3":
      return schema.nodes.heading.create({ level: Number(target.slice(1)) }, inline);
    case "quote":
      return schema.nodes.blockquote.create(null, paragraphFrom(node, schema));
    case "code": {
      const text = codeText(node);
      return schema.nodes.code_block.create(null, text ? schema.text(text) : undefined);
    }
  }
}

/** A paragraph or heading becomes a toggle with its words as the summary, as Notion's Turn into does.
 * The summary keeps text and a representable link; a wikilink is written as its raw text rather than
 * vanishing, an image as its alt text, and every other mark is dropped by `summaryFromInline`. */
function toggleFrom(node: ProseNode, schema: EditorView["state"]["schema"]): ProseNode {
  const title = schema.nodes.details_summary.create(null, summaryFromInline(node.content, schema));
  return schema.nodes.details.create({ open: true }, [title, schema.nodes.details_body.create(null, schema.nodes.paragraph.create())]);
}

/** A paragraph or heading becomes an open toggle heading of `level`, its inline content kept whole (a wikilink stays a link). */
function toggleHeadingFrom(node: ProseNode, level: number, schema: EditorView["state"]["schema"]): ProseNode {
  const title = schema.nodes.details_heading.create(null, schema.nodes.heading.create({ level }, inlineContent(node, schema)));
  return schema.nodes.details.create({ open: true }, [title, schema.nodes.details_body.create(null, schema.nodes.paragraph.create())]);
}

/** A paragraph or heading becomes a Note callout; the marker is the one the reader recognises. */
function calloutFrom(node: ProseNode, schema: EditorView["state"]["schema"]): ProseNode {
  const marker = schema.nodes.paragraph.create(null, schema.text("[!NOTE]"));
  return schema.nodes.blockquote.create(null, [marker, paragraphFrom(node, schema)]);
}

/** The list holding the item at `itemPos` of `tr.doc`: the list, its position, and the item's index in it. */
function listAround(doc: ProseNode, itemPos: number) {
  const $item = doc.resolve(itemPos);
  const list = $item.parent;
  if (doc.nodeAt(itemPos)?.type.name !== "list_item" || (list.type.name !== "bullet_list" && list.type.name !== "ordered_list")) throw new RangeError(`No list item at ${itemPos}`);
  return { list, listPos: $item.before(), index: $item.index() };
}

/**
 * Splits the item's list at `index`…`end` (the items in between leave it) and puts `nodes` there, returning the
 * position of the first node. The part holding the list's first item keeps the list's attributes; an ordered part that
 * goes on after the new blocks goes on from its number (2026-11-17, rule R1 of the block-unit spec).
 */
function splitListAt(tr: Transaction, itemPos: number, nodes: ProseNode[], replaceItem: boolean): number {
  const { list, listPos, index } = listAround(tr.doc, itemPos);
  const items: ProseNode[] = [];
  list.forEach((child) => items.push(child));
  const cut = replaceItem ? index : index + 1;
  const rest = index + 1;
  const pieces: ProseNode[] = [];
  if (cut > 0) pieces.push(list.type.create(list.attrs, Fragment.fromArray(items.slice(0, cut))));
  pieces.push(...nodes);
  if (rest < items.length) {
    const after = list.type.name === "ordered_list" ? { ...list.attrs, order: Number(list.attrs.order ?? 1) + rest } : list.attrs;
    pieces.push(list.type.create(after, Fragment.fromArray(items.slice(rest))));
  }
  tr.replaceWith(listPos, listPos + list.nodeSize, pieces);
  // In a list item (a nested list split), the nodes become the item's children. A tight item is written without blank
  // lines between them, and a `---`, a toggle, a table or a paragraph there then reads back as something else (a setext
  // heading, raw HTML, pipe text, the nested list's last item). The item goes loose instead, which reads back as itself.
  const $list = tr.doc.resolve(listPos);
  const parent = $list.parent;
  if (parent.type.name === "list_item" && !parent.attrs.spread && nodes.some((node) => !LIST_NODES.has(node.type.name))) {
    tr.setNodeMarkup($list.before(), undefined, { ...parent.attrs, spread: true });
  }
  return listPos + (cut > 0 ? pieces[0].nodeSize : 0);
}
const LIST_NODES = new Set(["bullet_list", "ordered_list"]);

/**
 * Puts `nodes` in the place of the list item at `itemPos` of `tr.doc`, splitting its list around them, and returns the
 * position of the first node. Inside a list item (a nested item), the nodes become children of that item.
 */
export function replaceListItem(tr: Transaction, itemPos: number, nodes: ProseNode[]): number {
  return splitListAt(tr, itemPos, nodes, true);
}

/** A list of one kind holding `items`; a numbered one starts at 1, as a run that left its list does. */
function listOf(schema: EditorView["state"]["schema"], items: ProseNode[]): ProseNode {
  const ordered = items[0].attrs.listType === "ordered";
  return (ordered ? schema.nodes.ordered_list : schema.nodes.bullet_list).create(ordered ? { order: 1 } : null, items);
}

/**
 * Puts `nodes` after the list item at `itemPos` of `tr.doc` (its nested list included), at its level, and returns the
 * position of the first node. One `list_item` of the item's own kind becomes its next sibling; one of another kind goes
 * in a list of its own. Anything else splits the list after the item and stands between the two parts.
 */
export function insertAfterListItem(tr: Transaction, itemPos: number, nodes: ProseNode[]): number {
  const item = tr.doc.nodeAt(itemPos);
  if (item?.type.name !== "list_item") throw new RangeError(`No list item at ${itemPos}`);
  const only = nodes.length === 1 ? nodes[0] : null;
  if (only?.type.name === "list_item" && blockKind(only) === blockKind(item)) {
    const at = itemPos + item.nodeSize;
    // The new item's own label, not the one it follows: the writer numbers a list's items again from its start.
    const label = item.attrs.listType === "ordered" ? `${Number(tr.doc.resolve(itemPos).parent.attrs.order ?? 1) + tr.doc.resolve(itemPos).index() + 1}.` : "-";
    tr.insert(at, item.type.create({ ...item.attrs, label, checked: item.attrs.checked == null ? null : false }, only.content));
    return at;
  }
  return splitListAt(tr, itemPos, only?.type.name === "list_item" ? [listOf(tr.doc.type.schema, [only])] : nodes, false);
}

/**
 * Turns one list item into another kind by splitting its list around it: the items before stay a
 * list, this item becomes the target, and the items after stay a list. Notion does the same when a
 * writer converts one bullet rather than the whole list. Works on `tr.doc`; returns the caret.
 */
function turnListItemInto(tr: Transaction, pos: number, item: ProseNode, target: BlockKind): number | null {
  if (!item.firstChild) return null;
  const schema = tr.doc.type.schema;
  let replacement: ProseNode;
  if (LIST_KINDS.has(target)) {
    // Keep the item whole, nested list and all; only its list kind (and to-do state) changes.
    const ordered = target === "ordered";
    const attrs = { ...item.attrs, listType: ordered ? "ordered" : "bullet", label: ordered ? "1." : "-", checked: target === "task" ? false : null };
    replacement = listOf(schema, [item.type.create(attrs, item.content)]);
  } else {
    replacement = leafFrom(item.firstChild, target as LeafKind, schema);
  }
  const at = replaceListItem(tr, pos, [replacement]);
  return target === "quote" ? at + 2 : at + 1;
}

/**
 * Replaces the block at `pos` of `tr.doc` with another kind, preserving inline content, and returns
 * the caret position in the result, or null when refused. It does not dispatch: callers may turn
 * several blocks on one transaction (bottom-up, so earlier positions hold) for one undo step.
 */
export function turnInto(tr: Transaction, pos: number, target: BlockKind): number | null {
  if (target === "other" || target === "h4" || target === "h5" || target === "h6") return null;
  const found = blockTarget(tr.doc, pos, canTurnToggleParagraphInto(target));
  const block = found ? { pos: found.pos, node: found.node } : null;
  if (!block || !canTurnInto(block.node, target)) return null;
  const schema = tr.doc.type.schema;
  if (TOGGLE_HEADING_KINDS.has(target)) {
    const level = toggleHeadingLevel(target);
    if (block.node.type.name === "details") {
      // Another level: the title's heading changes, the body stays; the caret ends the title.
      const heading = block.node.firstChild!.firstChild!;
      tr.setNodeMarkup(pos + 2, undefined, { ...heading.attrs, level });
      return pos + 3 + heading.content.size;
    }
    const replacement = toggleHeadingFrom(block.node, level, schema);
    tr.replaceWith(pos, pos + block.node.nodeSize, replacement);
    // In the empty body, as a toggle made by Turn into has it: the title is already written.
    return pos + 1 + replacement.firstChild!.nodeSize + 2;
  }
  if (target === "toggle" || target === "callout") {
    const replacement = target === "toggle" ? toggleFrom(block.node, schema) : calloutFrom(block.node, schema);
    const caret = pos + 1 + replacement.firstChild!.nodeSize + 1;
    tr.replaceWith(pos, pos + block.node.nodeSize, replacement);
    return target === "toggle" ? caret + 1 : caret;
  }
  if (block.node.type.name === "list_item") return turnListItemInto(tr, pos, block.node, target);
  if (target === "paragraph" && (block.node.type.name === "bullet_list" || block.node.type.name === "ordered_list")) {
    const paragraphs: ProseNode[] = [];
    block.node.forEach((item) => paragraphs.push(paragraphFrom(item, schema)));
    tr.replaceWith(pos, pos + block.node.nodeSize, paragraphs);
    return pos + 1;
  }
  if (target === "paragraph" && block.node.type.name === "blockquote") {
    const callout = calloutOf(block.node) !== null;
    const paragraphs: ProseNode[] = [];
    block.node.forEach((child, _offset, index) => {
      if (!callout || index !== 0 || child.type.name !== "paragraph") {
        paragraphs.push(paragraphFrom(child, schema));
        return;
      }
      // Drop the marker line only: its text, and the break that ends it. Everything after the
      // break is prose and stays; a marker-looking line that is not alone is a plain quote above.
      const nodes: ProseNode[] = [];
      child.forEach((node) => nodes.push(node));
      const marker = nodes.findIndex((node) => node.isText && calloutKind(node.text ?? "") !== null);
      const rest = marker >= 0 ? nodes.slice(marker + 1) : nodes;
      if (rest[0]?.type.name === "hardbreak") rest.shift();
      const content = Fragment.fromArray(rest);
      if (content.size) paragraphs.push(schema.nodes.paragraph.create(null, content));
    });
    tr.replaceWith(pos, pos + block.node.nodeSize, paragraphs);
    return pos + 1;
  }
  const replacement = LIST_KINDS.has(target)
    ? listFrom(block.node, target, schema)
    : leafFrom(block.node, target as LeafKind, schema);
  tr.replaceWith(pos, pos + block.node.nodeSize, replacement);
  return target === "quote" ? pos + 2 : pos + 1;
}

/**
 * Replaces one block with another kind, preserving inline content. A list of several items becomes
 * several paragraphs; a list item splits its list around the result; every other conversion is one
 * block. One undo step, caret in the result.
 */
export function turnBlockInto(view: EditorView, pos: number, target: BlockKind): boolean {
  if (!view.editable) return false;
  const tr = view.state.tr;
  const caret = turnInto(tr, pos, target);
  if (caret === null) return false;
  dispatchBlockAction(view, tr, caret);
  return true;
}

/**
 * Whether the list item at `pos` is a block of its own: every node between it and the document is a list or a list
 * item. An item inside a quote, callout or toggle is not; there the container is the block (2026-11-21 block-unit
 * spec, "Out of scope, recorded").
 */
export function isBlockItem(doc: ProseNode, pos: number): boolean {
  if (doc.nodeAt(pos)?.type.name !== "list_item") return false;
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth >= 1; depth--) {
    const name = $pos.node(depth).type.name;
    if (name !== "bullet_list" && name !== "ordered_list" && name !== "list_item") return false;
  }
  return true;
}

/** The position of the selected block: a `NodeSelection` of a top-level node or of a list item that is a block, else null. */
export function selectedBlockPos(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection)) return null;
  if (selection.node.type.name === "list_item") return isBlockItem(state.doc, selection.from) ? selection.from : null;
  return state.doc.resolve(selection.from).depth === 0 ? selection.from : null;
}

/** A copy must never take an existing block link, even if inserted before the original. */
export function copyBlock(node: ProseNode): ProseNode {
  if (node.isText) return node;
  const attrs = node.attrs.blockId ? { ...node.attrs, blockId: null } : node.attrs;
  return node.type.create(attrs, node.content.content.map(copyBlock), node.marks);
}

/** Copy at a sibling boundary, immediately below the original by default. */
export function duplicateBlock(view: EditorView, pos: number, before?: number): boolean {
  if (!view.editable) return false;
  const target = blockTarget(view.state.doc, pos, true);
  if (!target) return false;
  const at = before ?? pos + target.node.nodeSize;
  if (before !== undefined && view.state.doc.resolve(at).start() !== view.state.doc.resolve(pos).start()) return false;
  dispatchBlockAction(view, view.state.tr.insert(at, copyBlock(target.node)).setMeta(CARRIES_BLOCKS, true), at + 1);
  return true;
}

/** Removes the block; the document keeps one empty paragraph if it would otherwise be empty. */
export function deleteBlock(view: EditorView, pos: number): boolean {
  if (!view.editable) return false;
  const target = blockTarget(view.state.doc, pos, true);
  if (!target) return false;
  const end = pos + target.node.nodeSize;
  if (target.parent.type.name === "doc" || target.parent.type.name === "details_body") {
    if (target.parent.childCount === 1) {
      const paragraph = view.state.schema.nodes.paragraph.create();
      dispatchBlockAction(view, view.state.tr.replaceWith(pos, end, paragraph), pos + 1);
      return true;
    }
    const tr = view.state.tr.delete(pos, end);
    const bias = target.parent.type.name === "details_body" && target.index === target.parent.childCount - 1 ? -1 : 1;
    dispatchBlockAction(view, tr, pos, bias);
    return true;
  }
  if (target.parent.type.name === "bullet_list" || target.parent.type.name === "ordered_list") {
    if (target.parent.childCount > 1) {
      dispatchBlockAction(view, view.state.tr.delete(pos, end), pos);
      return true;
    }
    // The item is the list's only one. A list cannot stand empty: remove the list itself (or leave
    // an empty paragraph where it was the document's only block).
    const $pos = view.state.doc.resolve(pos);
    const listPos = $pos.before($pos.depth);
    const listEnd = listPos + target.parent.nodeSize;
    // Only where the list is its container's one block does an empty paragraph stand in for it.
    if (view.state.doc.resolve(listPos).parent.childCount === 1) {
      const paragraph = view.state.schema.nodes.paragraph.create();
      dispatchBlockAction(view, view.state.tr.replaceWith(listPos, listEnd, paragraph), listPos + 1);
    } else {
      dispatchBlockAction(view, view.state.tr.delete(listPos, listEnd), listPos);
    }
    return true;
  }
  dispatchBlockAction(view, view.state.tr.delete(pos, end), pos);
  return true;
}

/**
 * Set on a transaction that moves or copies blocks that already exist: what it carries is not new, so a code block in it
 * keeps the language it has and takes no remembered one (live code block spec, decision 14).
 */
export const CARRIES_BLOCKS = "khCarriesBlocks";

/** Each explicit block action is one undo step; typing afterward starts another. */
export function dispatchBlockAction(view: EditorView, transaction: Transaction, caret: number, bias = 1, clearStoredMarks = false) {
  transaction.setSelection(Selection.near(transaction.doc.resolve(caret), bias));
  if (clearStoredMarks) transaction.setStoredMarks([]);
  view.dispatch(closeHistory(transaction).scrollIntoView());
  // The closing step must carry the clear too: an empty transaction's stored marks otherwise resolve back to
  // the selection's own (a link at the caret's boundary), undoing the clear that was just made.
  const closing = closeHistory(view.state.tr);
  if (clearStoredMarks) closing.setStoredMarks([]);
  view.dispatch(closing);
  view.focus();
}

export function insertBlockBelow(view: EditorView, pos: number): boolean {
  if (!view.editable) return false;
  const target = blockTarget(view.state.doc, pos, true);
  if (!target) return false;
  const after = pos + target.node.nodeSize;
  if (target.parent.type.name === "bullet_list" || target.parent.type.name === "ordered_list") {
    // A new sibling item, as Notion's + does on an item; a task list's new item starts unchecked.
    const attrs = { ...target.node.attrs, checked: target.node.attrs.checked == null ? null : false };
    const item = view.state.schema.nodes.list_item.create(attrs, view.state.schema.nodes.paragraph.create());
    dispatchBlockAction(view, view.state.tr.insert(after, item), after + 2);
    return true;
  }
  dispatchBlockAction(view, view.state.tr.insert(after, view.state.schema.nodes.paragraph.create()), after + 1);
  return true;
}

/** Moves a block in front of a sibling boundary. Both positions must share the block's parent. */
export function moveBlock(view: EditorView, from: number, before: number): boolean {
  if (!view.editable) return false;
  const target = blockTarget(view.state.doc, from, true);
  if (!target) return false;
  const siblings = siblingBlocks(view.state.doc, from);
  const end = siblings.length ? siblings[siblings.length - 1].pos + siblings[siblings.length - 1].node.nodeSize : view.state.doc.content.size;
  if (![...siblings.map(block => block.pos), end].includes(before)) return false;
  const after = from + target.node.nodeSize;
  if (before >= from && before <= after) return false;
  const insertion = before > from ? before - target.node.nodeSize : before;
  const transaction = view.state.tr.delete(from, after).insert(insertion, target.node).setMeta(CARRIES_BLOCKS, true);
  dispatchBlockAction(view, transaction, insertion + 1);
  return true;
}
