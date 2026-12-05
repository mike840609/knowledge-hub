// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { caretClearance, formatBarTop, mobileFormatBar } from "@/components/knowledge/editor/mobile-format-bar";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
let touch = true;
beforeEach(() => { touch = true; vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === "(hover: none) and (pointer: coarse)" })); });
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; localStorage.clear(); vi.unstubAllGlobals(); });

async function open(markdown: string, focus = true) {
  const root = document.body.appendChild(document.createElement("div"));
  const slash = slashCommands();
  const editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: [...slash.plugins, mobileFormatBar], configure: slash.configure });
  opened.push(editor);
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  if (focus) view.focus();
  return { editor, view };
}
const bar = () => document.querySelector<HTMLElement>(".kh-format-bar")!;
const button = (name: string) => bar().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
function caretAfter(view: EditorView, text: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => { if (node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text) + text.length; });
  expect(found).toBeGreaterThanOrEqual(0);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)));
}
const type = (view: EditorView, text: string) => view.dispatch(view.state.tr.insertText(text));

describe("when the bar shows", () => {
  it("shows for a focused, editable editor on a touch device, as a toolbar of named buttons", async () => {
    await open("Some text");
    expect(bar().hidden).toBe(false);
    expect(bar().getAttribute("role")).toBe("toolbar");
    expect(bar().getAttribute("aria-label")).toBe("Text formatting");
    const names = [...bar().querySelectorAll("button")].map((item) => item.getAttribute("aria-label"));
    expect(names).toEqual(["Block commands", "Bold", "Italic", "Strikethrough", "Inline code", "Bulleted list", "Numbered list", "To-do list", "Outdent", "Indent", "Undo", "Redo", "Hide keyboard"]);
    for (const item of bar().querySelectorAll("button")) expect(item.type).toBe("button");
  });

  it("is not shown before focus, and goes on blur", async () => {
    const { view } = await open("Some text", false);
    expect(bar().hidden).toBe(true);
    view.focus();
    expect(bar().hidden).toBe(false);
    expect(view.dom.hasAttribute("data-format-bar")).toBe(true);
    (view.dom as HTMLElement).blur();
    expect(bar().hidden).toBe(true);
    expect(view.dom.hasAttribute("data-format-bar")).toBe(false);
  });

  it("goes when the editor becomes read-only", async () => {
    const { editor } = await open("Some text");
    expect(bar().hidden).toBe(false);
    editor.setEditable(false);
    expect(bar().hidden).toBe(true);
  });

  it("never shows without touch", async () => {
    touch = false;
    await open("Some text");
    expect(bar().hidden).toBe(true);
  });

  it("is removed with the editor", async () => {
    const { editor } = await open("Some text");
    await editor.destroy();
    opened.splice(0);
    expect(document.querySelector(".kh-format-bar")).toBeNull();
  });
});

describe("buttons", () => {
  it("cancels pointerdown and mousedown, so a tap keeps the keyboard and the selection", async () => {
    await open("Some text");
    for (const name of ["pointerdown", "mousedown"]) {
      const event = new MouseEvent(name, { bubbles: true, cancelable: true, button: 0 });
      button("Bold").dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it("Bold at a caret: pressed, and the next typed text is bold", async () => {
    const { editor, view } = await open("Some text");
    caretAfter(view, "Some text");
    expect(button("Bold").getAttribute("aria-pressed")).toBe("false");
    button("Bold").click();
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
    type(view, " more");
    expect(editor.getMarkdown().trim()).toBe("Some text **more**");
  });

  it.each([["Italic", "*"], ["Strikethrough", "~~"], ["Inline code", "`"]])("%s marks a selection and reflects it", async (name, marker) => {
    const { editor, view } = await open("Some text");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5)));
    button(name).click();
    expect(button(name).getAttribute("aria-pressed")).toBe("true");
    expect(editor.getMarkdown().trim()).toBe(`${marker}Some${marker} text`);
  });

  it("lists toggle on and off, and say which one the caret is in", async () => {
    const { editor, view } = await open("Item");
    caretAfter(view, "Item");
    button("Bulleted list").click();
    expect(editor.getMarkdown().trim()).toBe("- Item");
    expect(button("Bulleted list").getAttribute("aria-pressed")).toBe("true");
    expect(button("To-do list").getAttribute("aria-pressed")).toBe("false");
    button("To-do list").click();
    expect(editor.getMarkdown().trim()).toBe("- [ ] Item");
    expect(button("To-do list").getAttribute("aria-pressed")).toBe("true");
    button("Numbered list").click();
    expect(editor.getMarkdown().trim()).toBe("1. Item");
    button("Numbered list").click();
    expect(editor.getMarkdown().trim()).toBe("Item");
    expect(button("Numbered list").getAttribute("aria-pressed")).toBe("false");
  });

  it("Indent and Outdent nest and un-nest a list item, and are disabled where they cannot", async () => {
    const { editor, view } = await open("- one\n- two\n");
    caretAfter(view, "one");
    expect(button("Indent").disabled).toBe(true);
    caretAfter(view, "two");
    expect(button("Indent").disabled).toBe(false);
    button("Indent").click();
    expect(editor.getMarkdown()).toBe("- one\n  - two\n");
    button("Outdent").click();
    expect(editor.getMarkdown().trim()).toBe("- one\n- two");
  });

  it("Outdent and Indent are disabled outside a list", async () => {
    const { view } = await open("Plain");
    caretAfter(view, "Plain");
    expect(button("Indent").disabled).toBe(true);
    expect(button("Outdent").disabled).toBe(true);
  });

  it("Undo and Redo walk the history and are disabled at its ends", async () => {
    const { editor, view } = await open("Text");
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
    caretAfter(view, "Text");
    type(view, " added");
    expect(button("Undo").disabled).toBe(false);
    button("Undo").click();
    expect(editor.getMarkdown().trim()).toBe("Text");
    expect(button("Redo").disabled).toBe(false);
    button("Redo").click();
    expect(editor.getMarkdown().trim()).toBe("Text added");
  });

  it("/ on an empty line opens the block list there", async () => {
    const { view } = await open("First\n\n");
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    expect(button("Block commands").disabled).toBe(false);
    button("Block commands").click();
    expect(view.state.doc.lastChild!.textContent).toBe("/");
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
  });

  it("/ after text writes a spaced / and opens the inline list", async () => {
    const { view } = await open("Words");
    caretAfter(view, "Words");
    button("Block commands").click();
    expect(view.state.doc.firstChild!.textContent).toBe("Words /");
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
  });

  it("/ is disabled where a / opens no list: a selection, a heading, a line's start before text", async () => {
    const { view } = await open("# Title\n\nWords");
    caretAfter(view, "Title");
    expect(button("Block commands").disabled).toBe(true);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.child(0).nodeSize + 2, view.state.doc.child(0).nodeSize + 4)));
    expect(button("Block commands").disabled).toBe(true);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.child(0).nodeSize + 1)));
    expect(button("Block commands").disabled).toBe(true);
  });

  it("Hide keyboard blurs the editor, which hides the bar", async () => {
    const { view } = await open("Text");
    button("Hide keyboard").click();
    expect(view.hasFocus()).toBe(false);
    expect(bar().hidden).toBe(true);
  });
});

describe("placement", () => {
  it("formatBarTop puts the bar flush with the visual viewport's bottom", () => {
    expect(formatBarTop({ height: 839, offsetTop: 0 }, 53)).toBe(786);
    // The keyboard is up: the visual viewport is shorter, and may be scrolled within the layout viewport.
    expect(formatBarTop({ height: 500, offsetTop: 120 }, 53)).toBe(567);
    // Never above the visual viewport's own top.
    expect(formatBarTop({ height: 30, offsetTop: 10 }, 53)).toBe(10);
  });

  it("caretClearance is how far the caret, with its gap, reaches under the bar", () => {
    expect(caretClearance(400, 500)).toBe(0);
    expect(caretClearance(492, 500)).toBe(0);
    expect(caretClearance(495, 500)).toBe(3);
    expect(caretClearance(560, 500, 8)).toBe(68);
    expect(caretClearance(560.2, 500, 0)).toBe(61);
  });
});
