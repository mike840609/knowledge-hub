import { closeHistory } from "@milkdown/kit/prose/history";
import { NodeSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { ImageDropPoint } from "@/lib/note-images";
import { imageInsertionPoint, imageLineAt } from "./image-insertion";
import { imagePosition } from "./image-target";

/** A move belongs to this editor and document snapshot. A DataTransfer alone
 * can never authorize a deletion, even if it carries our custom drag type. */
export function prepareImageMove(view: EditorView, element: EventTarget | null) {
  const from = imagePosition(view, element);
  if (from === null || view.composing) return null;
  const { doc, selection } = view.state;
  // Let ProseMirror handle a selection that also contains text or other images.
  if (selection.from <= from && from < selection.to && selection.to - selection.from > 1) return null;
  const source = doc.resolve(from);
  const image = source.nodeAfter!;
  const standalone = source.depth === 1 && source.parent.type.name === "paragraph" && source.parent.childCount === 1;
  const start = standalone ? source.before() : from;
  const end = standalone ? source.after() : from + 1;

  function destination(point: ImageDropPoint, copy: boolean) {
    if (view.isDestroyed || view.state.doc !== doc) return null;
    const place = imageInsertionPoint(view, point);
    if (!place) return null;
    // A whole photo paragraph can move between other paragraphs. In a
    // sentence, list or cell the very same node stays inline at the caret.
    const separate = standalone && place.depth === 1 && place.parent.type.name === "paragraph" &&
      place.parent.content.size > 0 && (place.parentOffset === 0 || place.parentOffset === place.parent.content.size);
    const pos = separate ? (place.parentOffset === 0 ? place.before() : place.after()) : place.pos;
    if (!copy && pos >= start && pos <= end) return null;
    return { place, pos, separate };
  }

  return {
    line(point: ImageDropPoint, copy: boolean) {
      const target = destination(point, copy);
      return target && imageLineAt(view, target.place);
    },
    drop(point: ImageDropPoint, copy: boolean) {
      // Capture bypasses ProseMirror's drop handler. Moving the source can
      // detach it before dragend, leaving the old slice for a later drop.
      view.dragging = null;
      const target = destination(point, copy);
      if (!target) return false;
      const tr = view.state.tr;
      if (!copy) tr.delete(start, end);
      const pos = tr.mapping.map(target.pos);
      tr.insert(pos, target.separate ? source.parent : image);
      tr.setSelection(NodeSelection.create(tr.doc, pos + (target.separate ? 1 : 0)));
      view.dispatch(closeHistory(tr.setMeta("uiEvent", "drop")));
      view.dispatch(closeHistory(view.state.tr));
      view.focus();
      return true;
    },
  };
}
