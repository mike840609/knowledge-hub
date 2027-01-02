import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { IMAGE_ROW_MARKER, imageRowSize } from "@/shared/markdown/image-row";
import { isImageRow, isRowSpace, rowPictures } from "./image-row";

/**
 * What a picture's menu does with rows (image rows spec §5): put the picture beside the one before or after it, move it
 * in its row, take it out. Each is one change of the document that leaves the picture selected, or null where it cannot
 * be done. The pictures' separators and the row's size are `image-row-editing.ts`'s to bring in step.
 */
export type ImageChange = (state: EditorState) => Transaction | null;

/** What may stand between two pictures that are put side by side. It goes. */
const isGap = (node: ProseNode) =>
  isRowSpace(node) || node.type.name === "hardbreak" || node.type.name === "html" && node.attrs.value === IMAGE_ROW_MARKER;

/** The picture next to the one at `pos` with nothing between them, whose row has room for another. */
function pictureBeside(doc: ProseNode, pos: number, step: -1 | 1): number | null {
  const $pos = doc.resolve(pos);
  const container = $pos.node(-1);
  let paragraph = $pos.parent;
  if (paragraph.type.name !== "paragraph" || container.type.spec.tableRole || isImageRow(paragraph)) return null;
  let start = $pos.start();
  let index = $pos.index() + step;
  for (let block = $pos.index(-1); ;) {
    for (; index >= 0 && index < paragraph.childCount; index += step) {
      const node = paragraph.child(index);
      if (node.type.name === "image") return doc.resolve(start).posAtIndex(index);
      if (!isGap(node)) return null;
    }
    block += step;
    const sibling = container.maybeChild(block);
    // An empty paragraph is passed over, unless something links to it.
    if (sibling?.type.name !== "paragraph" || sibling.attrs.blockId && !sibling.childCount) return null;
    if (isImageRow(sibling) && rowPictures(sibling, 0).length > 2) return null;
    paragraph = sibling;
    start = $pos.posAtIndex(block, -1) + 1;
    index = step < 0 ? paragraph.childCount - 1 : 0;
  }
}

/** How much of `content`, counted from its end (`-1`) or its start (`1`), is only space and breaks. */
function gapAt(paragraph: ProseNode, from: number, to: number, side: -1 | 1): number {
  const nodes: ProseNode[] = [];
  paragraph.content.cut(from, to).forEach(node => nodes.push(node));
  if (side < 0) nodes.reverse();
  let size = 0;
  for (const node of nodes) {
    if (!isGap(node)) return size + (node.isText ? (side < 0 ? /\s*$/ : /^\s*/).exec(node.text!)![0].length : 0);
    size += node.nodeSize;
  }
  return size;
}

const putBeside = (pos: number, step: -1 | 1): ImageChange => ({ doc, tr }) => {
  const other = pictureBeside(doc, pos, step);
  if (other === null) return null;
  const [$first, $second] = [Math.min(pos, other), Math.max(pos, other)].map(at => doc.resolve(at));
  const above = $first.parent, below = $second.parent;
  // A row that is there already joins whole.
  const from = isImageRow(above) ? 0 : $first.parentOffset;
  const to = isImageRow(below) ? below.content.size : $second.parentOffset + 1;
  const leading = from - gapAt(above, 0, from, -1);
  const trailing = to + gapAt(below, to, below.content.size, 1);
  const size = imageRowSize([above, below].reduce((count, each) => count + (isImageRow(each) ? rowPictures(each, 0).length : 1), 0));
  // A link to a paragraph follows its pictures, unless text of that paragraph stays behind above them.
  const ids = [leading ? null : above.attrs.blockId, above === below ? null : below.attrs.blockId].filter(Boolean);
  const text = { ...below.attrs, blockId: ids[1] ?? null, imageRow: null };
  // From the end, so that each position still holds.
  tr.delete($second.start() + to, $second.start() + trailing);
  if (trailing < below.content.size) tr.split($second.start() + to, 1, [{ type: below.type, attrs: text }]);
  tr.delete($first.pos + 1, $second.pos);
  tr.delete($first.start() + leading, $first.start() + from);
  let row = $first.before();
  if (leading) {
    tr.split($first.start() + leading);
    row = $first.start() + leading + 1;
  }
  tr.setNodeMarkup(row, undefined, { ...above.attrs, blockId: ids[0] ?? null, imageRow: size });
  return tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.map(pos))).scrollIntoView();
};

function rowAround(doc: ProseNode, pos: number) {
  const $pos = doc.resolve(pos);
  if (!isImageRow($pos.parent)) return null;
  const pictures = rowPictures($pos.parent, $pos.before());
  return { node: $pos.parent, pos: $pos.before(), pictures, index: pictures.findIndex(picture => picture.pos === pos) };
}

/** The one beside it changes sides, with what stands between the two, so this picture's own position is only mapped. */
const move = (pos: number, step: -1 | 1): ImageChange => ({ doc, tr }) => {
  const row = rowAround(doc, pos);
  const other = row?.pictures[row.index + step];
  if (!other) return null;
  const from = step < 0 ? other.pos : pos + 1;
  const to = step < 0 ? pos : other.pos + 1;
  const nodes: ProseNode[] = [];
  doc.slice(from, to).content.forEach(node => nodes.unshift(node));
  tr.delete(from, to).insert(step < 0 ? from + 1 : pos, nodes);
  return tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.map(pos))).scrollIntoView();
};

const takeOut = (pos: number): ImageChange => ({ doc, tr }) => {
  const row = rowAround(doc, pos);
  if (!row) return null;
  const { node, index, pictures } = row;
  const alone = { ...node.attrs, blockId: null, imageRow: null };
  let at = pos;
  if (index === 0) {
    tr.split(pos + 1).setNodeMarkup(row.pos, undefined, alone);
  } else if (index === pictures.length - 1) {
    tr.split(pos, 1, [{ type: node.type, attrs: alone }]);
    at = pos + 2;
  } else {
    at = row.pos + node.nodeSize;
    tr.delete(pos, pos + 1).insert(at - 1, node.type.create(alone, pictures[index].node));
  }
  return tr.setSelection(NodeSelection.create(tr.doc, at)).scrollIntoView();
};

/** What is possible for the picture at `pos` right now, in the order its menu lists it. */
export function imageRowActions(view: EditorView, pos: number): { label: string; change: ImageChange }[] {
  const row = rowAround(view.state.doc, pos);
  const top = (at?: number) => at === undefined ? NaN : (view.nodeDOM(at) as HTMLElement | null)?.getBoundingClientRect().top ?? NaN;
  const stacked = (step: -1 | 1) => !!row && Math.abs(top(row.pictures[row.index + step]?.pos) - top(pos)) > 1;
  return [
    { label: "Put beside previous image", change: putBeside(pos, -1) },
    { label: "Put beside next image", change: putBeside(pos, 1) },
    { label: stacked(-1) ? "Move up" : "Move left", change: move(pos, -1) },
    { label: stacked(1) ? "Move down" : "Move right", change: move(pos, 1) },
    { label: "Take out of row", change: takeOut(pos) },
  ].filter(({ change }) => change(view.state));
}
