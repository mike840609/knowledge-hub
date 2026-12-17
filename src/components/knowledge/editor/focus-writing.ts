import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

const spotlight = new PluginKey<boolean>("khSpotlight");

function activePassage(state: EditorState) {
  const { selection } = state;
  if (spotlight.getState(state) && selection instanceof TextSelection && selection.empty && selection.$from.depth) {
    return selection.$from;
  }
}

// A decoration follows the document through splits, joins and undo without writing
// attributes into the user's Markdown or mutating the editable DOM.
export const focusWriting = $prose(() => new Plugin<boolean>({
  key: spotlight,
  state: {
    init: () => false,
    apply: (tr, enabled) => tr.getMeta(spotlight) ?? enabled,
  },
  props: {
    // Keep the state on the editor. A :has() rule targeting every sibling
    // forced page-wide style checks even during unrelated SVG measurements.
    attributes(state): Record<string, string> {
      return activePassage(state) ? { "data-active-passage": "" } : {};
    },
    decorations(state) {
      const $from = activePassage(state);
      if (!$from) return null;
      // Keep a list, quote or table together so its surrounding context is legible.
      return DecorationSet.create(state.doc, [
        Decoration.node($from.before(1), $from.after(1), { class: "kh-current-passage" }),
      ]);
    },
  },
  view(view) {
    const pane = view.dom.closest<HTMLElement>("[data-document-pane] .kh-document-pane");
    if (!pane) return {};
    let frame = 0;
    const sync = () => {
      const enabled = pane.hasAttribute("data-spotlight");
      if (enabled !== spotlight.getState(view.state)) {
        view.dispatch(view.state.tr.setMeta(spotlight, enabled).setMeta("addToHistory", false));
      }
    };
    // An editor can mount after the document preferences have been restored.
    const observer = new MutationObserver(sync);
    observer.observe(pane, { attributes: true, attributeFilter: ["data-spotlight"] });
    queueMicrotask(() => { if (!view.isDestroyed) sync(); });

    const follow = (event: Event) => {
      if (!pane.hasAttribute("data-typewriter") || view.composing || (event instanceof InputEvent && event.isComposing)) return;
      if (event instanceof KeyboardEvent && (event.isComposing || event.shiftKey ||
          !["Enter", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => centerCaret(view, pane));
    };
    const events = ["input", "keydown", "compositionend"];
    for (const name of events) view.dom.addEventListener(name, follow, true);
    return {
      destroy() {
        observer.disconnect();
        cancelAnimationFrame(frame);
        for (const name of events) view.dom.removeEventListener(name, follow, true);
      },
    };
  },
}));

function centerCaret(view: EditorView, pane: HTMLElement) {
  if (!pane.hasAttribute("data-typewriter") || !view.hasFocus() || view.composing) return;
  const selection = view.state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return;
  const caret = view.coordsAtPos(selection.head);
  const bounds = pane.getBoundingClientRect();
  const top = bounds.top + (pane.querySelector("[data-focus-mode]")?.getBoundingClientRect().height ?? 0);
  const bottom = Math.min(bounds.bottom, window.visualViewport
    ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight);
  if (bottom > top) pane.scrollTop += (caret.top + caret.bottom - top - bottom) / 2;
}
