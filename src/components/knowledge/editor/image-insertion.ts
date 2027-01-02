import type { ResolvedPos } from "@milkdown/kit/prose/model";
import { NodeSelection, Selection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { ImageDropLine, ImageDropPoint } from "@/lib/note-images";
import { isImageRow } from "./image-row";

export function selectedImage(selection: Selection) {
  return (selection instanceof NodeSelection || selection instanceof TextSelection) &&
    selection.to === selection.from + 1 && selection.$from.nodeAfter?.type.name === "image";
}

/** Between blocks, which is where a picture beside a row goes, it takes a paragraph of its own. */
export function acceptsImage(place: ResolvedPos) {
  const index = place.index();
  const { image, paragraph } = place.doc.type.schema.nodes;
  return place.parent.canReplaceWith(index, index, place.parent.inlineContent ? image : paragraph);
}

/** Where an image goes that is put at this place: under a row of pictures, which takes no more by itself. */
export function imagePlaceAt(place: ResolvedPos) {
  if (isImageRow(place.parent)) return place.doc.resolve(place.after());
  return place.parent.inlineContent && acceptsImage(place) ? place : null;
}

/** Preview and drop share this hit test. Hovering must not move the selection or start a pending edit. */
export function imageInsertionPoint(view: EditorView, point?: ImageDropPoint) {
  if (view.isDestroyed || !view.editable || view.composing) return null;
  const hit = point && view.posAtCoords(point);
  if (point && !hit) return null;
  const { doc, selection } = view.state;
  return imagePlaceAt(hit ? Selection.near(doc.resolve(hit.pos)).$to : selection.$to);
}

export function imageDropLine(view: EditorView, point: ImageDropPoint): ImageDropLine | null {
  const place = imageInsertionPoint(view, point);
  if (!place) return null;
  // Images occupy a line in the reader. At a block edge use the same horizontal rule as a
  // block move. Inside a sentence a caret shows the precise gap between characters.
  const start = place.parentOffset === 0;
  const end = place.parentOffset === place.parent.content.size;
  const beforeImage = place.nodeAfter?.type === view.state.schema.nodes.image;
  const afterImage = place.nodeBefore?.type === view.state.schema.nodes.image;
  if (place.depth && (start || end || beforeImage || afterImage)) {
    const block = view.nodeDOM(place.before());
    const image = beforeImage ? view.nodeDOM(place.pos) : afterImage ? view.nodeDOM(place.pos - 1) : null;
    if (block instanceof HTMLElement) {
      const box = block.getBoundingClientRect();
      const edge = image instanceof HTMLElement ? image.getBoundingClientRect() : box;
      return { left: box.left, top: (beforeImage || start ? edge.top : edge.bottom) - 1, width: box.width, height: 2 };
    }
  }
  const row = isImageRow(place.nodeBefore) && view.nodeDOM(place.pos - place.nodeBefore!.nodeSize);
  if (row instanceof HTMLElement) {
    const { left, bottom, width } = row.getBoundingClientRect();
    return { left, top: bottom - 1, width, height: 2 };
  }
  const caret = view.coordsAtPos(place.pos);
  return { left: caret.left - 1, top: caret.top, width: 2, height: caret.bottom - caret.top };
}
