// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { caretClearance, formatBarTop, mobileFormatBar } from "@/components/knowledge/editor/mobile-format-bar";
import { barInset, formatBarInset, visibleFormatBar } from "@/components/knowledge/editor/selection-toolbar";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
let touch = true;
beforeEach(() => { touch = true; vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === "(hover: none) and (pointer: coarse)" })); });
afterEach(async () => { Reflect.deleteProperty(document, "scrollingElement"); document.body.removeAttribute("tabindex"); for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
    expect(names).toEqual(["Block commands", "Block actions", "Bold", "Italic", "Strikethrough", "Inline code", "Heading 2", "Link", "Insert image", "Bulleted list", "Numbered list", "To-do list", "Outdent", "Indent", "Undo", "Redo", "Pin shortcut", "Hide keyboard"]);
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
  it("asks the editor to open the caret block's actions, where the phone writes", async () => {
    const { view } = await open("Some text");
    const seen = vi.fn();
    view.dom.addEventListener("kh:block-actions", seen);
    button("Block actions").click();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("asks the page for a picture within the press, and not where none can stand", async () => {
    const { view } = await open("Some text\n\n```\ncode\n```");
    const seen = vi.fn();
    document.body.addEventListener("kh:insert-image", seen, { once: true });
    caretAfter(view, "Some");
    button("Insert image").click();
    expect(seen).toHaveBeenCalledTimes(1);
    caretAfter(view, "code");
    expect(button("Insert image").disabled).toBe(true);
  });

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

  it("Inline code at a caret stores the mark, so the next typed text is code, and toggles off again", async () => {
    const { editor, view } = await open("Some text");
    caretAfter(view, "Some text");
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    button("Inline code").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("true");
    // Typed one key at a time, as a keyboard does: code is not an inclusive mark, so the mode has to hold itself.
    for (const key of "code") type(view, key);
    expect(editor.getMarkdown().trim()).toBe("Some text`code`");
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("true");
    button("Inline code").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    for (const key of " plain") type(view, key);
    expect(editor.getMarkdown().trim()).toBe("Some text`code` plain");
  });

  it("the code mode ends when the caret moves", async () => {
    const { editor, view } = await open("Some text\n\nOther");
    caretAfter(view, "Some text");
    button("Inline code").click();
    type(view, "a");
    caretAfter(view, "Other");
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    type(view, "b");
    expect(editor.getMarkdown().trim()).toBe("Some text`a`\n\nOtherb");
  });

  it("Inline code at a caret leaves a stored Bold as it is, and turning it off keeps the Bold", async () => {
    const { view } = await open("Some text");
    caretAfter(view, "Some text");
    button("Bold").click();
    button("Inline code").click();
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("true");
    button("Inline code").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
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

  it("/ after Bold on an empty line is a plain /, and the list opens", async () => {
    const { view } = await open("First\n\n");
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    button("Bold").click();
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
    button("Block commands").click();
    const slash = view.state.doc.lastChild!;
    expect(slash.textContent).toBe("/");
    expect(slash.firstChild!.marks).toHaveLength(0);
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
  });

  it("/ after text writes a spaced / and opens the inline list", async () => {
    const { view } = await open("Words");
    caretAfter(view, "Words");
    button("Block commands").click();
    expect(view.state.doc.firstChild!.textContent).toBe("Words /");
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
  });

  /** An empty paragraph at the document's end, the caret in it. */
  function emptyLine(view: EditorView) {
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
  }

  it("/ after Inline code on an empty line ends the code mode: the list opens and the query is plain text", async () => {
    const { editor, view } = await open("First\n\n");
    emptyLine(view);
    button("Inline code").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("true");
    button("Block commands").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    type(view, "h");
    const line = view.state.doc.lastChild!;
    expect(line.textContent).toBe("/h");
    expect(line.childCount).toBe(1);
    expect(line.firstChild!.marks).toHaveLength(0);
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
    expect(editor.getMarkdown()).not.toContain("`");
  });

  it("/ after Bold and then Inline code on an empty line is a plain /, and the list opens", async () => {
    const { view } = await open("First\n\n");
    emptyLine(view);
    button("Bold").click();
    button("Inline code").click();
    button("Block commands").click();
    expect(view.state.doc.lastChild!.textContent).toBe("/");
    expect(view.state.doc.lastChild!.firstChild!.marks).toHaveLength(0);
    type(view, "h");
    expect(view.state.doc.lastChild!.childCount).toBe(1);
    expect(document.querySelector<HTMLElement>(".kh-slash-menu")!.hidden).toBe(false);
  });

  it("Inline code is disabled where the block takes no marks (a code block), and a press there marks nothing", async () => {
    const { view } = await open("```\ncode\n```\n\nWords");
    caretAfter(view, "code");
    expect(button("Inline code").disabled).toBe(true);
    button("Inline code").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    type(view, "x");
    expect(view.state.doc.firstChild!.firstChild!.marks).toHaveLength(0);
    caretAfter(view, "Words");
    expect(button("Inline code").disabled).toBe(false);
  });

  it("the code mode ends on Undo and Redo", async () => {
    const { view } = await open("Some text");
    caretAfter(view, "Some text");
    type(view, "!");
    button("Inline code").click();
    type(view, "a");
    button("Undo").click();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    type(view, "b");
    expect(view.state.doc.firstChild!.lastChild!.marks).toHaveLength(0);
  });

  it("the code mode ends when the editor loses focus, though the caret stays", async () => {
    const { editor, view } = await open("Some text");
    caretAfter(view, "Some text");
    button("Inline code").click();
    type(view, "a");
    (view.dom as HTMLElement).blur();
    view.focus();
    expect(button("Inline code").getAttribute("aria-pressed")).toBe("false");
    type(view, "b");
    expect(editor.getMarkdown().trim()).toBe("Some text`a`b");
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

  it("keeps the text focused on a press, and keeps the focus on the bar for the buttons that hand it away", async () => {
    const { view } = await open("Text");
    // The everyday press: the bar never takes the text's focus, so the command runs with the text still focused.
    expect(view.hasFocus()).toBe(true);
    button("Bold").click();
    expect(view.hasFocus()).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    // A hardware Tab parks the focus on the bar; a normal press leaves it there, and does not pull the text back.
    button("Italic").focus();
    expect(view.hasFocus()).toBe(false);
    button("Italic").click();
    expect(document.activeElement).toBe(button("Italic"));
    expect(view.hasFocus()).toBe(false);
    expect(bar().hidden).toBe(false);
    // Block actions hands the focus to its menu, never back to the text.
    button("Block actions").focus();
    button("Block actions").click();
    expect(document.activeElement).toBe(button("Block actions"));
    expect(view.hasFocus()).toBe(false);
    // Hide keyboard leaves the focus with nothing, inside the bar least of all, and the bar goes with it.
    button("Hide keyboard").focus();
    button("Hide keyboard").click();
    await Promise.resolve();
    expect(bar().contains(document.activeElement)).toBe(false);
    expect(view.hasFocus()).toBe(false);
    expect(bar().hidden).toBe(true);
  });

  it("Hide keyboard blurs the editor, which hides the bar", async () => {
    const { view } = await open("Text");
    button("Hide keyboard").click();
    expect(view.hasFocus()).toBe(false);
    expect(bar().hidden).toBe(true);
  });

  it("Hide keyboard blurs the text itself, even when a hardware Tab left the focus on the bar", async () => {
    const { view } = await open("Text");
    const dom = view.dom as HTMLElement;
    const blur = vi.spyOn(dom, "blur");
    button("Hide keyboard").focus();
    expect(document.activeElement).toBe(button("Hide keyboard"));
    button("Hide keyboard").click();
    await Promise.resolve();
    expect(blur).toHaveBeenCalled();
    expect(view.hasFocus()).toBe(false);
    expect(bar().contains(document.activeElement)).toBe(false);
    expect(bar().hidden).toBe(true);
    blur.mockRestore();
  });

  it("clears the room the bar took in the editor when it hides", async () => {
    const { view } = await open("Text");
    const dom = view.dom as HTMLElement;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(dom.style.getPropertyValue("--kh-format-bar-height")).not.toBe("");
    expect(dom.hasAttribute("data-format-bar")).toBe(true);
    dom.blur();
    expect(bar().hidden).toBe(true);
    expect(dom.hasAttribute("data-format-bar")).toBe(false);
    expect(dom.style.getPropertyValue("--kh-format-bar-height")).toBe("");
  });
});

describe("keyboard", () => {
  const tabIndexes = () => [...bar().querySelectorAll<HTMLButtonElement>("button")].filter((item) => item.tabIndex === 0);
  const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

  it("is one tab stop, on an enabled button", async () => {
    await open("Some text");
    const stops = tabIndexes();
    expect(stops).toHaveLength(1);
    expect(stops[0].disabled).toBe(false);
    expect([...bar().querySelectorAll<HTMLButtonElement>("button")].filter((item) => item !== stops[0]).every((item) => item.tabIndex === -1)).toBe(true);
  });

  it("Left, Right, Home and End move between enabled buttons and carry the tab stop", async () => {
    const { view } = await open("Some text");
    caretAfter(view, "Some text");
    // Plain text: Outdent, Indent, Undo and Redo are disabled; Block commands, the marks, the lists and Hide keyboard are not.
    const enabled = ["Block commands", "Bold", "Italic", "Strikethrough", "Inline code", "Heading 2", "Link", "Insert image", "Bulleted list", "Numbered list", "To-do list", "Hide keyboard"];
    button("Bold").focus();
    expect(bar().hidden).toBe(false);
    press("ArrowRight");
    expect(document.activeElement).toBe(button("Italic"));
    expect(tabIndexes()).toEqual([button("Italic")]);
    press("End");
    expect(document.activeElement).toBe(button(enabled.at(-1)!));
    press("ArrowRight");
    expect(document.activeElement).toBe(button(enabled[0]));
    press("ArrowLeft");
    expect(document.activeElement).toBe(button(enabled.at(-1)!));
    press("Home");
    expect(document.activeElement).toBe(button(enabled[0]));
    expect(bar().hidden).toBe(false);
  });

  it("skips a disabled button, and Escape returns to the text", async () => {
    const { view } = await open("- one\n- two\n");
    caretAfter(view, "two");
    button("To-do list").focus();
    press("ArrowRight");
    expect(document.activeElement).toBe(button("Outdent"));
    caretAfter(view, "one");
    button("To-do list").focus();
    press("ArrowRight");
    expect(document.activeElement).toBe(button("Outdent"));
    button("Outdent").focus();
    press("Escape");
    expect(view.hasFocus()).toBe(true);
  });

  it("keeps focus on the bar after a keyboard press, and the bar stays", async () => {
    const { editor, view } = await open("Some text");
    caretAfter(view, "Some text");
    button("Italic").focus();
    button("Italic").click();
    expect(document.activeElement).toBe(button("Italic"));
    expect(bar().hidden).toBe(false);
    expect(editor.getMarkdown()).toBeDefined();
  });

  it("Hide keyboard from the bar itself puts the bar away", async () => {
    await open("Some text");
    button("Hide keyboard").focus();
    button("Hide keyboard").click();
    await Promise.resolve();
    expect(bar().hidden).toBe(true);
  });
});

describe("selection toolbar boundary", () => {
  const box = (hidden: boolean, top: number) => ({ hidden, top });

  it("barInset clears the bar's actual top in the visual viewport, not its height", () => {
    // The keyboard is up: the visual viewport is shorter and scrolled, and the bar rides its bottom edge.
    const keyboard = { height: 500, offsetTop: 40 };
    // A bar two rows tall (91 px at 412 px wide) at the viewport's bottom: 540 - 449.
    expect(barInset(box(false, 449), keyboard)).toEqual({ bottom: 91 });
    // The keyboard is down: the same two-row bar sits at the window's bottom, 839 - 748.
    expect(barInset(box(false, 748), { height: 839, offsetTop: 0 })).toEqual({ bottom: 91 });
    // The everyday one-row bar (53 px) with the keyboard up: 540 - 487.
    expect(barInset(box(false, 487), keyboard)).toEqual({ bottom: 53 });
    // A viewport shorter than the bar clamps it to the viewport's top: what is left under it is what to clear.
    expect(barInset(box(false, 40), { height: 80, offsetTop: 40 })).toEqual({ bottom: 80 });
    // A bar below the visual viewport (a frame before it is placed) leaves the whole viewport clear.
    expect(barInset(box(false, 700), keyboard)).toEqual({ bottom: 0 });
    expect(barInset(box(true, 449), keyboard)).toEqual({ bottom: 0 });
    expect(barInset(null, keyboard)).toEqual({ bottom: 0 });
  });

  it("formatBarInset reads the visual viewport and the bar that shows, not the first one in the document", async () => {
    await open("One");
    const first = bar();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(first.hidden).toBe(true);
    await open("Two");
    const bars = document.querySelectorAll<HTMLElement>(".kh-format-bar");
    expect(bars).toHaveLength(2);
    expect(bars[0].hidden).toBe(true);
    expect(bars[1].hidden).toBe(false);
    Object.defineProperty(bars[1], "getBoundingClientRect", { configurable: true, value: () => ({ ...rect, top: 449 }) });
    const viewport = new EventTarget() as EventTarget & { height: number; offsetTop: number };
    viewport.height = 500;
    viewport.offsetTop = 40;
    vi.stubGlobal("visualViewport", viewport);
    expect(visibleFormatBar()).toBe(bars[1]);
    expect(formatBarInset()).toEqual({ bottom: 91 });
    bars[1].hidden = true;
    expect(visibleFormatBar()).toBeNull();
    expect(formatBarInset()).toEqual({ bottom: 0 });
  });
});

describe("placement", () => {
  /** A visual viewport that is not the window: shorter and scrolled, as with the keyboard up. */
  function fakeViewport(height: number, offsetTop: number) {
    const target = new EventTarget() as EventTarget & { height: number; offsetTop: number };
    target.height = height;
    target.offsetTop = offsetTop;
    vi.stubGlobal("visualViewport", target);
    return target;
  }
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const barHeight = (height: number) => Object.defineProperty(bar(), "offsetHeight", { configurable: true, value: height });

  it("places the bar in the same update that shows it, so its top and room are there to be read", async () => {
    fakeViewport(500, 40);
    const { view } = await open("Some text", false);
    barHeight(53);
    // jsdom has no layout: the bar's rect follows the top the plugin sets, as a browser's would.
    Object.defineProperty(bar(), "getBoundingClientRect", { configurable: true, value: () => ({ ...rect, top: Number.parseFloat(bar().style.top) || 0 }) });
    view.focus();
    // The selection toolbar reads the bar's top and room when it places itself; a frame later is a frame of no inset.
    expect(bar().hidden).toBe(false);
    expect(bar().style.top).toBe("487px");
    expect((view.dom as HTMLElement).style.getPropertyValue("--kh-format-bar-height")).toBe("53px");
    expect(formatBarInset()).toEqual({ bottom: 53 });
  });

  it("place() follows the visual viewport, not the window's height", async () => {
    const viewport = fakeViewport(500, 120);
    expect(window.innerHeight).not.toBe(500);
    await open("Some text");
    barHeight(53);
    viewport.dispatchEvent(new Event("resize"));
    await frame();
    expect(bar().style.top).toBe("567px");
    // The keyboard goes: the visual viewport grows and is no longer scrolled.
    viewport.height = 700; viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("scroll"));
    await frame();
    expect(bar().style.top).toBe("647px");
  });

  it("place() falls back to the window's height without a visual viewport", async () => {
    vi.stubGlobal("visualViewport", null);
    await open("Some text");
    barHeight(53);
    window.dispatchEvent(new Event("resize"));
    await frame();
    expect(bar().style.top).toBe(`${window.innerHeight - 53}px`);
  });

  it("place() scrolls the caret clear of the bar, by exactly what is hidden", async () => {
    const viewport = fakeViewport(500, 0);
    const { view } = await open("Some text");
    barHeight(53);
    const scrollBy = vi.fn();
    // jsdom has no page scroller; the plugin falls back to `document.scrollingElement`.
    Object.defineProperty(document, "scrollingElement", { configurable: true, value: { scrollBy } });
    // The bar's top is 447: a caret ending at 480 is under it by 480 + 8 - 447.
    view.coordsAtPos = () => ({ left: 0, right: 0, top: 460, bottom: 480 });
    viewport.dispatchEvent(new Event("resize"));
    await frame();
    expect(scrollBy).toHaveBeenCalledWith(0, 41);
    // A caret already clear of the bar scrolls nothing.
    scrollBy.mockClear();
    view.coordsAtPos = () => ({ left: 0, right: 0, top: 100, bottom: 120 });
    viewport.dispatchEvent(new Event("resize"));
    await frame();
    expect(scrollBy).not.toHaveBeenCalled();
  });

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

it("toggles a heading and pins it without changing the text while choosing", async () => {
  const { view } = await open("Section");
  button("Heading 2").click();
  expect(view.state.doc.firstChild?.attrs.level).toBe(2);
  button("Pin shortcut").click();
  button("Heading 2").click();
  expect(button("Heading 2").style.order).toBe("-1");
  expect(view.state.doc.firstChild?.attrs.level).toBe(2);
  button("Heading 2").click();
  expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
  expect(button("Link").disabled).toBe(true);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
  expect(button("Link").disabled).toBe(false);
});

it("keeps narrow toolbar pages accessible, including a pinned secondary command", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { view } = await open("Section");
  const more = button("More formatting");
  expect(more).toBeTruthy();
  expect(button("Strikethrough").hidden).toBe(true);
  more.click();
  expect(button("Strikethrough").hidden).toBe(false);
  expect(button("Bold").hidden).toBe(true);
  button("Pin shortcut").click();
  button("Strikethrough").click();
  expect(button("Bold").hidden).toBe(false);
  expect(button("Strikethrough").hidden).toBe(false);
  expect(button("Strikethrough").style.order).toBe("-1");
  more.focus();
  more.click();
  more.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(view.hasFocus()).toBe(true);
});
