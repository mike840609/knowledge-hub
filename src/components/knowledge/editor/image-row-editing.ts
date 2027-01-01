import { closeHistory, isHistoryTransaction } from "@milkdown/kit/prose/history";
import { Slice, type Node as ProseNode, type ResolvedPos } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { IMAGE_ROW_MARKER, imageRowSize } from "@/shared/markdown/image-row";
import { selectedImage } from "./image-insertion";
import { isImageRow, isRowSpace, rowPictures, rowSize } from "./image-row";
import { pastedUrl } from "./paste-url";

/**
 * Writing around a row of pictures (image rows spec §4). A row holds no text, so one caret is left in it, before its
 * first picture; anywhere else the nearest picture is selected. What is written or pasted there gets a paragraph of
 * its own, and whatever changes the pictures leaves a row that is still one, or an ordinary paragraph.
 */
const key = new PluginKey("khImageRow");

/** The paragraphs a change reached. Comparing the documents also finds a new mark, which no step map reports. */
function changedParagraphs(before: ProseNode, after: ProseNode) {
  const found: { node: ProseNode; pos: number; inTable: boolean }[] = [];
  const start = after.content.findDiffStart(before.content);
  if (start === null) return found;
  const end = Math.max(start, after.content.findDiffEnd(before.content)!.a);
  after.nodesBetween(Math.max(0, start - 1), Math.min(after.content.size, end + 1), (node, pos, parent) => {
    if (node.type.name === "paragraph") found.push({ node, pos, inTable: !!parent?.type.spec.tableRole });
    return !node.isTextblock;
  });
  return found;
}

/** Brings a row's paragraph in step with what it holds now: its size, one space at most between two pictures, no marks but a link each. */
function tidyRow(tr: Transaction, row: ProseNode, pos: number, inTable: boolean) {
  const end = pos + row.nodeSize - 1;
  const last = row.lastChild;
  if (!row.attrs.imageRow) {
    // A comment that did not fit when it was read, and now does: the reader would draw the row.
    const marker = last?.type.name === "html" && last.attrs.value === IMAGE_ROW_MARKER ? last.nodeSize : 0;
    const size = marker && !inTable ? rowSize(row.content.cut(0, row.content.size - marker)) : null;
    if (size) tr.delete(end - marker, end).setNodeAttribute(pos, "imageRow", size);
    return;
  }
  const pictures = rowPictures(row, pos);
  let fits = !inTable && pictures.length <= 3;
  row.forEach(node => { fits &&= node.type.name === "image" || isRowSpace(node); });
  // From the end, so that each position still holds.
  if (fits) for (let index = pictures.length; index >= 0; index--) {
    const before = pictures[index - 1], after = pictures[index];
    const from = before ? before.pos + 1 : pos + 1;
    const to = after ? after.pos : end;
    for (const mark of after?.node.marks ?? []) if (mark.type.name !== "link") tr.removeMark(to, to + 1, mark);
    const space = before && after && from < to ? 1 : 0;
    if (from + space < to) tr.delete(from + space, to);
    if (space) tr.removeMark(from, from + space);
    // Side by side, two links to one address would be one link round both pictures.
    else if (after?.node.marks.some(mark => mark.type.name === "link" && before?.node.marks.some(other => other.eq(mark)))) {
      tr.insert(from, tr.doc.type.schema.text(" "));
    }
  }
  const size = fits ? imageRowSize(pictures.length) : null;
  if (size !== row.attrs.imageRow) tr.setNodeAttribute(pos, "imageRow", size);
}

/** The picture a caret here belongs to; none before the first one, or outside a row. */
function pictureAtCaret($caret: ResolvedPos): number | null {
  if (!isImageRow($caret.parent) || !$caret.parentOffset) return null;
  const pictures = rowPictures($caret.parent, $caret.before());
  return (pictures.filter(({ pos }) => pos < $caret.pos).at(-1) ?? pictures[0]).pos;
}

/** Where a paragraph opens for what is written with the selection in a row: under the row, or above it at the caret before its first picture. */
function besideRow({ selection }: EditorState): number | null {
  const { $from } = selection;
  if (!isImageRow($from.parent)) return null;
  if (selectedImage(selection)) return $from.after();
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  return $from.parentOffset ? $from.after() : $from.before();
}

function openBeside(view: EditorView): boolean {
  const at = besideRow(view.state);
  if (at === null || !view.editable) return false;
  const tr = view.state.tr.insert(at, view.state.schema.nodes.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  return true;
}

/**
 * Chrome writes the first composed character into the new line, but puts the caret where it stood, in characters from
 * the start of the note, before there was one. ProseMirror would take that for the end of the composition, and the
 * character would be written twice. So the caret goes back into the line before ProseMirror looks, which is at the
 * first microtask after this event reaches a listener.
 */
function keepComposing(view: EditorView) {
  const line = view.domAtPos(view.state.selection.from).node;
  const settle = () => {
    const selection = view.dom.ownerDocument.getSelection();
    const text = line.lastChild;
    if (text instanceof Text && !line.contains(selection?.focusNode ?? null)) selection?.collapse(text, text.length);
  };
  window.addEventListener("input", settle, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("input", settle, true));
}

/** Pastes beside the row the selection is in, in one undo step; false when it is in none. */
export function pasteBesideRow(view: EditorView, slice: Slice): boolean {
  const at = besideRow(view.state);
  if (at === null || !view.editable) return false;
  const tr = view.state.tr.replace(at, at, new Slice(slice.content, 0, 0));
  if (!tr.docChanged) return false;
  const end = tr.mapping.map(at);
  // Plain text takes the marks at the caret, and here those are a picture's link.
  for (const mark of view.state.selection.$from.marks()) tr.removeMark(at, end, mark);
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
  view.dispatch(closeHistory(tr).setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
  return true;
}

/** Between the pictures of a row and out of it. `true` stops the key; `false` leaves it to the handlers after this one. */
function moveFromPicture(view: EditorView, event: KeyboardEvent): boolean {
  const { doc, selection, tr } = view.state;
  const { $from } = selection;
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
  if (!step || event.shiftKey || event.altKey || event.metaKey) return false;
  const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
  const top = (pos: number) => (view.nodeDOM(pos) as HTMLElement).getBoundingClientRect().top;
  const ahead = rowPictures($from.parent, $from.before()).map(({ pos }) => pos).filter(pos => (pos - $from.pos) * step > 0);
  if (step < 0) ahead.reverse();
  // Up and Down meet only a picture drawn on another line of the row, as in a narrow column.
  const next = vertical ? ahead.find(pos => (top(pos) - top($from.pos)) * step > 1) : ahead[0];
  const beyond = event.key === "ArrowLeft" ? null : Selection.findFrom(doc.resolve(step < 0 ? $from.before() : $from.after()), step);
  const first = TextSelection.create(doc, $from.start());
  const target = next !== undefined ? NodeSelection.create(doc, next) : beyond ?? (step < 0 ? first : selection);
  view.dispatch(tr.setSelection(target).scrollIntoView());
  // At the top of the note the caret goes on to the title, which another handler does from the caret.
  return event.key !== "ArrowUp" || target !== first;
}

/** The textblock on that side of the caret's own, where the keys that join two of them look for it: not past a table cell. */
function neighbour($from: ResolvedPos, step: number) {
  let depth = $from.depth;
  while (depth && !$from.node(depth - 1).maybeChild($from.index(depth - 1) + step)) depth--;
  for (let inner = $from.depth; inner >= depth; inner--) if ($from.node(inner).type.spec.isolating) return null;
  if (!depth) return null;
  let node = $from.node(depth - 1).child($from.index(depth - 1) + step);
  let pos = step < 0 ? $from.before(depth) - node.nodeSize : $from.after(depth);
  while (!node.isTextblock) {
    const child = step < 0 ? node.lastChild : node.firstChild;
    if (!child || node.type.spec.isolating) return null;
    pos += step < 0 ? node.nodeSize - 1 - child.nodeSize : 1;
    node = child;
  }
  return { node, pos };
}

/** The outermost closed toggle around a position, whose contents nobody sees. */
function closedToggle($pos: ResolvedPos): number | null {
  for (let depth = 1; depth < $pos.depth; depth++) {
    const node = $pos.node(depth);
    if (node.type.name === "details" && !node.attrs.open) return $pos.before(depth);
  }
  return null;
}

/** At the edge of the text beside a row: the row's nearest picture, where another paragraph would be joined. */
function keyAtRowEdge(view: EditorView, event: KeyboardEvent): boolean {
  const { doc, selection, tr } = view.state;
  const { $from } = selection;
  const { parent } = $from;
  const step = { ArrowLeft: -1, Backspace: -1, ArrowRight: 1, Delete: 1 }[event.key];
  const arrow = event.key.startsWith("Arrow");
  if (!step || arrow && (event.shiftKey || event.altKey) || !(selection instanceof TextSelection) || !selection.empty) return false;
  if ($from.parentOffset !== (step < 0 ? 0 : parent.content.size)) return false;
  const beside = neighbour($from, step);
  if (!beside || !isImageRow(beside.node) && (arrow || !isImageRow(parent))) return false;
  const { node, pos } = beside;
  const hidden = closedToggle(doc.resolve(pos + 1));
  if (arrow) {
    if (hidden !== null) return false;
    view.dispatch(tr.setSelection(TextSelection.create(doc, step < 0 ? pos + node.nodeSize - 1 : pos + 1)).scrollIntoView());
    return true;
  }
  // A heading or code below the row first becomes text, and a later list item joins the one above it as a paragraph.
  if (step < 0 && (parent.type.name !== "paragraph" || $from.node(-1).type.name === "list_item" && !$from.index(-1) && $from.index(-2))) return false;
  if (!parent.content.size) tr.deleteRange($from.before(), $from.after());
  if (hidden !== null) tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.map(hidden)));
  else if (!node.content.size) tr.deleteRange(pos, pos + node.nodeSize);
  else if (!isImageRow(node)) tr.setSelection(TextSelection.create(doc, pos + node.nodeSize - 1));
  else {
    const picture = rowPictures(node, pos).at(step < 0 ? -1 : 0)!;
    tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.map(picture.pos)));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

export const imageRowEditing = $prose(() => new Plugin({
  key,
  appendTransaction(transactions, before, state) {
    const tr = state.tr;
    // An undo brings back a document that was in order, and answering it would be a change of its own.
    if (before.doc !== state.doc && !transactions.some(isHistoryTransaction)) {
      for (const { node, pos, inTable } of changedParagraphs(before.doc, state.doc).reverse()) tidyRow(tr, node, pos, inTable);
    }
    const { selection } = tr;
    if (selection instanceof TextSelection && selection.empty && !transactions.some(transaction => transaction.getMeta(key))) {
      const pos = pictureAtCaret(selection.$from);
      if (pos !== null) tr.setSelection(NodeSelection.create(tr.doc, pos));
    }
    return tr.docChanged || tr.selectionSet ? tr : null;
  },
  props: {
    /** The stylesheet draws the one caret in a row: the browser's own is under the first picture. */
    decorations({ doc, selection }) {
      const { $from } = selection;
      if (!(selection instanceof TextSelection) || !selection.empty || $from.parentOffset || !isImageRow($from.parent)) return null;
      return DecorationSet.create(doc, [Decoration.node($from.before(), $from.after(), { "data-kh-row-caret": "" })]);
    },
    handleKeyDown(view, event) {
      if (!view.editable || event.isComposing || event.keyCode === 229) return false;
      if (keyAtRowEdge(view, event)) return true;
      if (besideRow(view.state) === null) return false;
      const picture = selectedImage(view.state.selection);
      if (event.key !== "Enter") return picture && moveFromPicture(view, event);
      if (event.metaKey || event.ctrlKey || event.altKey) return false;
      if (event.shiftKey) return openBeside(view);
      // From the end of the row, where no caret stays, Enter does what it does after any paragraph.
      if (picture) {
        const { doc, selection, tr } = view.state;
        view.dispatch(tr.setSelection(TextSelection.create(doc, selection.$from.end())).setMeta(key, true));
      }
      return false;
    },
    handleTextInput(view, _from, _to, text) {
      if (!openBeside(view)) return false;
      const { from } = view.state.selection;
      const insert = () => view.state.tr.insertText(text, from).scrollIntoView();
      if (!view.someProp("handleTextInput", handler => handler(view, from, from, text, insert))) view.dispatch(insert());
      return true;
    },
    handleDOMEvents: {
      // An input method writes into the page itself, so the line has to be there first.
      compositionstart: view => {
        if (openBeside(view)) keepComposing(view);
        return false;
      },
    },
    /** A row copied whole is pasted as a row, not as pictures in the line it lands on. */
    transformPasted({ content, openStart, openEnd }) {
      return new Slice(content, openStart === 1 && isImageRow(content.firstChild) ? 0 : openStart, openEnd === 1 && isImageRow(content.lastChild) ? 0 : openEnd);
    },
    handlePaste(view, event, slice) {
      // An address alone becomes a link by the link paste, which comes later and needs a line to put it in.
      if (!pastedUrl(event.clipboardData?.getData("text/plain") ?? "")) return pasteBesideRow(view, slice);
      openBeside(view);
      return false;
    },
  },
}));
