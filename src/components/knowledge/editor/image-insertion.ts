import type { ResolvedPos } from "@milkdown/kit/prose/model";
import { NodeSelection, Selection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { ImageDropLine, ImageDropPoint } from "@/lib/note-images";

export function selectedImage(selection: Selection) {
  return (selection instanceof NodeSelection || selection instanceof TextSelection) &&
    selection.to === selection.from + 1 && selection.$from.nodeAfter?.type.name === "image";
}

export function acceptsImage(place: ResolvedPos) {
  const index = place.index();
  return place.parent.canReplaceWith(index, index, place.doc.type.schema.nodes.image);
}

/** Preview and drop share this hit test. Hovering must not move the selection or start a pending edit. */
export function imageInsertionPoint(view: EditorView, point?: ImageDropPoint) {
  if (view.isDestroyed || !view.editable || view.composing) return null;
  const hit = point && view.posAtCoords(point);
  if (point && !hit) return null;
  const { doc, selection } = view.state;
  // A block-displayed image has a top and bottom edge. Browsers normally
  // choose an inline node's left or right edge, independent of pointer height.
  if (point && hit && hit.inside >= 0 && doc.nodeAt(hit.inside)?.type.name === "image") {
    const box = (view.nodeDOM(hit.inside) as HTMLElement | null)?.getBoundingClientRect();
    if (box?.height) {
      const place = doc.resolve(hit.inside + (point.top < box.top + box.height / 2 ? 0 : 1));
      return acceptsImage(place) ? place : null;
    }
  }
  const place = hit ? Selection.near(doc.resolve(hit.pos)).$to : selection.$to;
  return acceptsImage(place) ? place : null;
}

export function imageDropLine(view: EditorView, point: ImageDropPoint): ImageDropLine | null {
  const place = imageInsertionPoint(view, point);
  return place && imageLineAt(view, place);
}

export function imageLineAt(view: EditorView, place: ResolvedPos): ImageDropLine {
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
  const caret = view.coordsAtPos(place.pos);
  return { left: caret.left - 1, top: caret.top, width: 2, height: caret.bottom - caret.top };
}
