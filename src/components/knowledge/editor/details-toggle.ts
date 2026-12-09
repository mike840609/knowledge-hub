/** Flips a details opening tag, or null when the value is not exactly one. */
export function flipOpenTag(value: string): string | null {
  const text = value.trim();
  if (/^<details>/i.test(text)) return text.replace(/^<details>/i, "<details open>");
  if (/^<details\s+open>/i.test(text)) return text.replace(/^<details\s+open>/i, "<details>");
  return null;
}
/** Summary text must not contain angle brackets: the subset parser reads them as tags. */
export { escapeSummaryText } from "@/shared/markdown/summary-html";
import type { Fragment, Node as ProseNode, ResolvedPos, Schema } from "@milkdown/kit/prose/model";
import type { EditorState } from "@milkdown/kit/prose/state";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { CARRIES_BLOCKS, dispatchBlockAction, canTurnInto } from "./block-actions";
import { marksAs, summaryFromInline } from "./summary-content";
/** Innermost details opener at or before pos whose body contains pos. */
export function nearestDetailsOpener(state: EditorState, pos: number): { position: number; open: boolean } | null {
  if (pos < 0 || pos > state.doc.content.size) return null;
  const $pos = state.doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name === "details") return { position: $pos.before(depth), open: Boolean($pos.node(depth).attrs.open) };
  }
  return null;
}
/**
 * The depth of the toggle whose title holds `$pos`, or null: a toggle list's summary, or the heading
 * of a toggle heading (docs/superpowers/specs/2026-12-05-toggle-heading-design.md). The two answer
 * the same keys.
 */
export function toggleTitleDepth($pos: ResolvedPos): number | null {
  if ($pos.parent.type.name === "details_summary") return $pos.depth - 1;
  if ($pos.parent.type.name === "heading" && $pos.depth >= 3 && $pos.node(-1).type.name === "details_heading") return $pos.depth - 2;
  return null;
}
export function inToggleTitle($pos: ResolvedPos): boolean {
  return toggleTitleDepth($pos) !== null;
}
/** An open toggle heading of `level` with an empty title and one empty paragraph in its body. */
export function toggleHeadingSkeleton(schema: Schema, level: number): ProseNode {
  const { details, details_heading, details_body, heading, paragraph } = schema.nodes;
  return details.create({ open: true }, [details_heading.create(null, heading.create({ level })), details_body.create(null, paragraph.create())]);
}
export function inDetails(view: EditorView): boolean {
  return nearestDetailsOpener(view.state, view.state.selection.$from.pos) !== null;
}
/**
 * Replaces the current paragraph or heading with a details disclosure; caret lands in the new empty body. One undo
 * step. It normalizes through `summaryFromInline`, so every path that supports it keeps the title's text and a
 * representable link. A caller that bypasses `canTurnInto` can still lose an unrepresentable link mark (the writer
 * drops it, the words stay); the menu, shortcut and slash paths refuse such a block first.
 */
export function convertBlockToDetails(view: EditorView): boolean {
  if (!view.editable) return false;
  const { state } = view;
  if (!(state.selection instanceof TextSelection)) return false;
  const { $from } = state.selection;
  const parent = $from.parent;
  if (parent.type.name !== "paragraph" && parent.type.name !== "heading") return false;
  if (!canTurnInto(parent, "toggle")) return false;
  return insertDetailsSkeleton(view, $from.before(), $from.after(), summaryFromInline(parent.content, view.state.schema));
}
/** An open toggle with `summaryValue` as its title and one empty paragraph in its body. */
export function detailsSkeleton(schema: Schema, summaryValue: string | Fragment = ""): ProseNode {
  const { details, details_summary, details_body, paragraph } = schema.nodes;
  const title = details_summary.create(null, typeof summaryValue === "string" ? (summaryValue ? schema.text(summaryValue) : undefined) : summaryValue);
  return details.create({ open: true }, [title, details_body.create(null, paragraph.create())]);
}
/** Inserts an open disclosure so the body receiving the caret is visible. `caret: "summary"` puts it in the
 * (empty) title instead, for a toggle made from nothing: the title is what is typed first (editor Notion-parity
 * spec, decision 17). Text that already exists as the title keeps the caret in the body. A `Fragment` title must
 * already be normalized to a summary's content (`summaryFromInline`). */
export function insertDetailsSkeleton(view: EditorView, from: number, to: number, summaryValue: string | Fragment, caret: "summary" | "body" = "body", start = view.state.tr): boolean {
  if (!view.editable) return false;
  const node = detailsSkeleton(view.state.schema, summaryValue);
  const title = node.firstChild!;
  const tr = start.replaceWith(from, to, node);
  dispatchBlockAction(view, tr, caret === "summary" ? from + 2 : from + 1 + title.nodeSize + 2);
  return true;
}
/** Rewrites the nearest opener at pos, or false when the caret is not in a toggle. */
export function flipNearestDetails(view: EditorView, pos: number, keepCaret = false): boolean {
  if (!view.editable) return false;
  const found = nearestDetailsOpener(view.state, pos);
  if (!found) return false;
  const tr = view.state.tr.setNodeMarkup(found.position, undefined, { open: !found.open });
  // Closing hides the body, so a caret in it goes to the title; a caret already in the title stays where it is.
  dispatchBlockAction(view, tr, found.open && !keepCaret ? found.position + 2 : view.state.selection.from);
  return true;
}
/** Dissolves the toggle at detailsPos, keeping every word: a non-empty summary becomes a
 * paragraph, then the body blocks follow. Backspace and forward Delete cannot cross the
 * toggle's defining boundary, so without this the caret is stuck and the toggle undeletable. */
function dissolveDetails(view: EditorView, detailsPos: number, caretPos: number): boolean {
  const node = view.state.doc.nodeAt(detailsPos);
  if (!node || node.type.name !== "details") return false;
  const summary = node.firstChild!;
  const body = node.lastChild!;
  const { paragraph } = view.state.schema.nodes;
  // A toggle heading leaves its heading, as Notion's does; an empty one goes, as an empty summary does.
  const blocks = summary.type.name === "details_heading"
    ? (summary.firstChild!.content.size ? [summary.firstChild!] : [])
    : summary.content.size ? [paragraph.create(null, marksAs(summary.content, paragraph))] : [];
  body.forEach(child => { blocks.push(child); });
  // Clearing the stored marks after the caret is placed keeps a toggle list's dissolve from continuing the
  // title's link at a boundary (ProseMirror's inclusive-mark rule): typing after it is plain text. A toggle
  // heading's dissolve is left as it was.
  const clearStoredMarks = summary.type.name === "details_summary";
  // The body blocks are carried out, not made: a code block among them keeps its language.
  dispatchBlockAction(view, view.state.tr.replaceWith(detailsPos, detailsPos + node.nodeSize, blocks).setMeta(CARRIES_BLOCKS, true), caretPos, 1, clearStoredMarks);
  return true;
}
/** Backspace where the editor cannot move: the start of a summary, or the start of the first
 * textblock of a body, can never join upward through the toggle. Dissolve it instead. */
export function handleDetailsBackspace(view: EditorView): boolean {
  if (!view.editable) return false;
  const { selection } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  if ($from.parentOffset !== 0) return false;
  const parent = $from.parent;
  const title = toggleTitleDepth($from);
  if (title !== null) {
    const detailsPos = $from.before(title);
    return dissolveDetails(view, detailsPos, detailsPos + 1);
  }
  if (!parent.isTextblock) return false;
  if ($from.node($from.depth - 1)?.type.name !== "details_body" || $from.index($from.depth - 1) !== 0) return false;
  const detailsPos = $from.before($from.depth - 2);
  return dissolveDetails(view, detailsPos, detailsPos + 1);
}
/** Forward Delete where the editor cannot move: the end of a summary can never pull the body
 * up into it. Dissolve the toggle instead, leaving the caret where the summary ended. */
export function handleDetailsForwardDelete(view: EditorView): boolean {
  if (!view.editable) return false;
  const { selection } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  const parent = $from.parent;
  const title = toggleTitleDepth($from);
  if (title === null || $from.parentOffset !== parent.content.size) return false;
  const detailsPos = $from.before(title);
  return dissolveDetails(view, detailsPos, detailsPos + 1 + parent.content.size);
}
/** Plain Backspace/Delete that the toggle would otherwise swallow. */
export function handleDetailsDeleteKey(view: EditorView, key: string): boolean {
  if (key === "Backspace") return handleDetailsBackspace(view);
  if (key === "Delete") return handleDetailsForwardDelete(view);
  return false;
}
