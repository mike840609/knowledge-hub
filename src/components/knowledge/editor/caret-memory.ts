import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import { readPosition, savePosition } from "../document-position";

// Restore the selection without focusing, scrolling, adding history or opening the mobile keyboard.
export function caretMemory(key: string) {
  // Replacing Markdown rebuilds the plugin views on the same editor. A saved
  // caret belongs to the initial visit, never to that in-progress edit.
  let opened = false;
  return new Plugin({
    view(view) {
      const pos = opened ? 0 : readPosition(key);
      opened = true;
      const { doc } = view.state;
      if (!window.location.hash && pos && pos <= doc.content.size && doc.resolve(pos).parent.inlineContent) {
        queueMicrotask(() => {
          if (view.isDestroyed || view.hasFocus() || view.state.doc !== doc) return;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, pos)).setMeta("addToHistory", false));
        });
      }
      let last: number | undefined;
      let timer: number | undefined;
      const save = () => { if (last !== undefined) savePosition(key, last); };
      window.addEventListener("pagehide", save);
      return {
        update(current) {
          const { selection } = current.state;
          if (!current.hasFocus() || !(selection instanceof TextSelection) || last === selection.head) return;
          last = selection.head;
          window.clearTimeout(timer);
          timer = window.setTimeout(save, 300);
        },
        destroy() {
          window.clearTimeout(timer);
          window.removeEventListener("pagehide", save);
          save();
        },
      };
    },
  });
}
