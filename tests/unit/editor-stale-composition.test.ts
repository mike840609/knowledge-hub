// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";

/**
 * Safari can leave a `compositionstart` without its `compositionend` (switching input sources). Until a click,
 * ProseMirror then took every key for composition: no keymap ran and the "/" list stayed closed. A key the browser
 * says is not composing ends that stale composition (2026-12-25-editor-stale-composition-design.md).
 */
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; localStorage.clear(); });

async function open() {
  const root = document.body.appendChild(document.createElement("div"));
  const slash = slashCommands();
  const editor = await createMarkdownEditor({ root, markdown: "", className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: vi.fn(), onMarkdown: () => {}, allowImage: () => false, extraPlugins: slash.plugins, configure: slash.configure });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return { editor, view };
}
const menu = () => [...document.querySelectorAll<HTMLElement>(".kh-slash-menu")].at(-1)!;
const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
/** What Safari leaves behind: a composition started and never ended. */
function strandComposition(view: EditorView) {
  view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  expect(view.composing).toBe(true);
}
/** A "/" typed on ABC: its key, then the text it writes. */
function typeSlash(view: EditorView) {
  press(view.dom, "/", { code: "Slash", keyCode: 191 });
  view.dispatch(view.state.tr.insertText("/"));
}

describe("a composition the browser left open", () => {
  it('ends at the next key that is not composing, and "/" opens the list', async () => {
    const { view } = await open();
    strandComposition(view);
    typeSlash(view);
    expect(view.composing).toBe(false);
    expect(menu().hidden).toBe(false);
  });

  it("gives the keys back to the editor: ArrowDown moves through the list again", async () => {
    const { view } = await open();
    strandComposition(view);
    typeSlash(view);
    const first = menu().querySelector('[aria-selected="true"]')?.textContent;
    press(view.dom, "ArrowDown", { keyCode: 40 });
    expect(menu().querySelector('[aria-selected="true"]')?.textContent).not.toBe(first);
  });

  it.each(["Shift", "Control", "Alt", "Meta", "CapsLock", "Dead", "Process"])("is not ended by %s alone", async (key) => {
    const { view } = await open();
    strandComposition(view);
    press(view.dom, key);
    expect(view.composing).toBe(true);
  });

  it("is not ended by a key pressed outside the editor", async () => {
    const { view } = await open();
    const field = document.body.appendChild(document.createElement("input"));
    strandComposition(view);
    press(field, "a", { keyCode: 65 });
    expect(view.composing).toBe(true);
  });

  it("stops listening once the editor is gone", async () => {
    const { editor, view } = await open();
    strandComposition(view);
    const spy = vi.spyOn(view.dom, "dispatchEvent");
    await editor.destroy();
    opened.splice(opened.indexOf(editor), 1);
    press(window, "a", { keyCode: 65 });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("a composition still being typed", () => {
  it("is left alone by its own keys, and the list waits for the composition to end", async () => {
    const { view } = await open();
    strandComposition(view);
    press(view.dom, "Process", { isComposing: true, keyCode: 229 });
    press(view.dom, "/", { isComposing: true, keyCode: 229 });
    view.dispatch(view.state.tr.insertText("/"));
    expect(view.composing).toBe(true);
    expect(menu().hidden).toBe(true);
    view.dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "/" }));
    expect(view.composing).toBe(false);
    expect(menu().hidden).toBe(false);
  });

  it("is left alone by a key 229 that does not say it is composing", async () => {
    const { view } = await open();
    strandComposition(view);
    press(view.dom, "a", { keyCode: 229 });
    expect(view.composing).toBe(true);
  });
});

it("unpauses the surrounding editor even when a click already cleared ProseMirror's composition", async () => {
  const { view } = await open();
  const ended = vi.fn();
  view.dom.parentElement!.addEventListener("compositionend", ended);
  strandComposition(view);
  view.posAtCoords = () => null;
  view.dom.querySelector("p")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  expect(view.composing).toBe(false);
  typeSlash(view);
  press(view.dom, "q");
  expect(ended).toHaveBeenCalledTimes(1);
});
