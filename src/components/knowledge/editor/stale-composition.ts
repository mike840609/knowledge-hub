import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";

/** Keys that never end a composition by themselves: modifiers, Caps Lock (which switches input sources on macOS), and IME keys. */
const NOT_TYPING = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn", "Process", "Dead", "Unidentified"]);

/**
 * Safari can start a composition it never ends: switching the input source (Zhuyin and back to ABC) leaves a
 * `compositionstart` without its `compositionend`. ProseMirror then counts every later key as part of a composition
 * until a click: no keymap runs and the "/" list stays closed (2026-12-25-editor-stale-composition-design.md).
 *
 * A key the browser says is not composing (`isComposing` false, not IME key 229) shows no composition is open, so the
 * stale one is ended through ProseMirror's own `compositionend` handling. It listens on the window, capturing, so the
 * composition is over before ProseMirror sees that key. A real composition's keys are composing, and are left alone.
 */
export const endStaleComposition = $prose(() => new Plugin({
  view(view) {
    // A mousedown can clear ProseMirror's flag without ending the composition
    // seen by the surrounding autosave handler. Track both until the DOM event.
    let pending = false;
    const start = () => { pending = true; };
    const end = () => { pending = false; };
    const keydown = (event: KeyboardEvent) => {
      if ((!pending && !view.composing) || event.isComposing || event.keyCode === 229 || NOT_TYPING.has(event.key)) return;
      if (!(event.target instanceof Node) || !view.dom.contains(event.target)) return;
      view.dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    };
    view.dom.addEventListener("compositionstart", start, true);
    view.dom.addEventListener("compositionend", end, true);
    window.addEventListener("keydown", keydown, true);
    return { destroy() {
      view.dom.removeEventListener("compositionstart", start, true);
      view.dom.removeEventListener("compositionend", end, true);
      window.removeEventListener("keydown", keydown, true);
    } };
  },
}));
