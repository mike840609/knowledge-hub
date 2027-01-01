import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode, ResolvedPos } from "@milkdown/kit/prose/model";
import { NodeSelection, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { ImageDropLine, ImageDropPoint, InsertImages } from "@/lib/note-images";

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

/** Keep a batch anchored until its last failure is resolved or dismissed.
 * Before upload the anchor precedes new typing. Once images exist it follows
 * the first image, even if the writer types immediately before it. */
export function trackImageInsertions() {
  const pending = new Set<{ pos: number; doc: ProseNode; inserted: ProseNode[] }>();

  function track(tr: Transaction) {
    if (!tr.docChanged) return;
    for (const anchor of pending) {
      if (anchor.doc !== tr.before) {
        pending.delete(anchor);
        continue;
      }
      anchor.doc = tr.doc;
      if (tr.getMeta("khImageInsertion") === anchor) continue;
      const at = tr.before.resolve(anchor.pos);
      const mapped = tr.mapping.mapResult(at.pos, anchor.inserted.length ? 1 : -1);
      // Replacing all the contents also deletes the paragraph's two edge carets.
      const replaced = at.parent.content.size > 0 && tr.mapping.mapResult(at.start()).deleted && tr.mapping.mapResult(at.end(), -1).deleted;
      if (mapped.deletedAcross || replaced || (anchor.inserted.length && mapped.deleted)) pending.delete(anchor);
      else anchor.pos = mapped.pos;
    }
  }

  function prepare(view: EditorView, point?: ImageDropPoint, signal?: AbortSignal): InsertImages | null {
    const place = imageInsertionPoint(view, point);
    if (!place || signal?.aborted) return null;
    const { state } = view;
    const anchor = { pos: place.pos, doc: state.doc, inserted: [] as ProseNode[] };
    pending.add(anchor);
    signal?.addEventListener("abort", () => pending.delete(anchor), { once: true });
    view.focus();
    function valid() {
      return pending.has(anchor) && !view.isDestroyed && view.editable && view.state.doc === anchor.doc &&
        anchor.inserted.every((node, index) => anchor.doc.nodeAt(anchor.pos + index) === node);
    }
    const insert: InsertImages = (images, index = 0) => {
      if (!valid()) return false;
      if (!signal) pending.delete(anchor);
      if (!images.length || index < 0 || index > anchor.inserted.length) return false;
      const pos = anchor.pos + index;
      if (!acceptsImage(anchor.doc.resolve(pos))) return false;
      const nodes = images.map(({ url, alt }) => state.schema.nodes.image.create({ src: url, alt, title: "" }));
      const tr = view.state.tr.insert(pos, nodes).setMeta("khImageInsertion", anchor);
      if (view.state.doc === state.doc && view.state.selection.eq(state.selection)) {
        tr.setSelection(TextSelection.create(tr.doc, pos + nodes.length));
        tr.scrollIntoView();
      }
      // A fast upload must not undo adjacent typing with the image batch.
      view.dispatch(closeHistory(tr));
      view.dispatch(closeHistory(view.state.tr));
      anchor.inserted.splice(index, 0, ...nodes);
      return true;
    };
    insert.valid = valid;
    return insert;
  }
  return { track, prepare, clear: () => pending.clear() };
}
