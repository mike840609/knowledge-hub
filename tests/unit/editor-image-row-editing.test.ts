// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { toggleMark } from "@milkdown/kit/prose/commands";
import { redo, undo } from "@milkdown/kit/prose/history";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";

const id = (n: number) => `0199f000-0000-7000-8000-0000000000${n}`;
const url = (n: number) => `/api/assets/${id(n)}`;
const A = `![a](${url(11)})`, B = `![b](${url(12)})`, C = `![c](${url(13)})`, D = `![d](${url(14)})`;
const LAYOUT = "<!-- kh-image width=50% align=right -->";
const ROW = "<!-- kh-image-row -->";

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;

const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit: () => {}, onMarkdown: () => {}, allowImage: src => src.startsWith("/"),
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.setProps({ handleScrollToSelection: () => true });
  view.dom.focus();
  return { editor, view, read: () => editor.getMarkdown() };
}

/** The position of the picture with this description. */
function picture(view: EditorView, alt: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => { if (node.type.name === "image" && node.attrs.alt === alt && found < 0) found = pos; });
  return found;
}
/** Where a text starts. */
function text(view: EditorView, words: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => { if (node.isText && node.text!.includes(words)) found = pos + node.text!.indexOf(words); });
  return found;
}
const pick = (view: EditorView, alt: string) => view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, picture(view, alt))));
const caret = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
/** What is selected: a picture's description, or the text around the caret. */
function at(view: EditorView) {
  const { selection } = view.state;
  if (selection instanceof NodeSelection) return selection.node.attrs.alt ? `[${selection.node.attrs.alt}]` : selection.node.type.name;
  const { $from } = selection;
  const shown = (from: number, to: number) => $from.parent.textBetween(from, to, "", leaf => leaf.type.name === "image" ? `[${leaf.attrs.alt}]` : "⏎");
  return `${shown(0, $from.parentOffset)}|${shown($from.parentOffset, $from.parent.content.size)}`;
}
const KEY_CODES: Record<string, number> = { Backspace: 8, Enter: 13, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 };
const press = (view: EditorView, key: string, init: KeyboardEventInit = {}) =>
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...init }));
function type(view: EditorView, words: string) {
  for (const character of words) {
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    if (!view.someProp("handleTextInput", handler => handler(view, from, to, character, insert))) view.dispatch(insert());
  }
}
function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (kind: string) => data[kind] ?? "", files: [], types: Object.keys(data) } });
  view.dom.dispatchEvent(event);
}
const back = (view: EditorView) => undo(view.state, view.dispatch);

describe("the caret in a row of pictures", () => {
  it("stands before the first picture and nowhere else", async () => {
    const { view } = await open(`Above\n\n${A}${B}${C}${ROW}\n\nBelow\n`);
    const first = picture(view, "a");
    caret(view, first);
    expect(at(view)).toBe("|[a][b][c]");
    for (const [offset, chosen] of [[1, "[a]"], [2, "[b]"], [3, "[c]"]] as const) {
      caret(view, first + offset);
      expect(at(view)).toBe(chosen);
    }
  });

  it("has its caret drawn beside the first picture, which would cover the browser's own", async () => {
    const { view } = await open(`${A}${B}${ROW}\n\n${C}\n`);
    const marked = () => [...view.dom.children].map(block => block.hasAttribute("data-kh-row-caret"));
    caret(view, 1);
    expect(marked()).toEqual([true, false]);
    pick(view, "a");
    expect(marked()).toEqual([false, false]);
    caret(view, picture(view, "c"));
    expect(marked()).toEqual([false, false]);
  });

  it("selects the nearest picture when spaces or line ends stand between them", async () => {
    const { view } = await open(`${A}\n${B} ${C}${ROW}\n`);
    const row = view.state.doc.firstChild!;
    const seen = Array.from({ length: row.content.size + 1 }, (_, offset) => { caret(view, 1 + offset); return at(view); });
    expect(new Set(seen)).toEqual(new Set(["|[a]⏎[b] [c]", "[a]", "[b]", "[c]"]));
    expect(seen.at(-1)).toBe("[c]");
  });

  it("is left alone beside pictures that are not a row", async () => {
    const { view } = await open(`${A}${B}\n`);
    for (const offset of [0, 1, 2]) {
      caret(view, 1 + offset);
      expect(view.state.selection.from).toBe(1 + offset);
      expect(view.state.selection).toBeInstanceOf(TextSelection);
    }
  });

  it("walks the row with Left and Right, and leaves it at its ends", async () => {
    const { view } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    pick(view, "a");
    press(view, "ArrowRight");
    expect(at(view)).toBe("[b]");
    press(view, "ArrowRight");
    expect(at(view)).toBe("|Below");
    press(view, "ArrowLeft");
    expect(at(view)).toBe("[b]");
    press(view, "ArrowLeft");
    press(view, "ArrowLeft");
    expect(at(view)).toBe("|[a][b]");
    press(view, "ArrowRight");
    expect(at(view)).toBe("[a]");
    press(view, "ArrowRight", { ctrlKey: true });
    expect(at(view)).toBe("[b]");
  });

  it("goes to the blocks around the row with Up and Down", async () => {
    const { view } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    pick(view, "b");
    press(view, "ArrowDown");
    expect(at(view)).toBe("|Below");
    pick(view, "b");
    press(view, "ArrowUp");
    expect(at(view)).toBe("Above|");
  });

  it("moves between pictures that are drawn one above the other with Up and Down", async () => {
    const { view } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    const top: Record<string, number> = { a: 0, b: 200 };
    for (const [alt, y] of Object.entries(top)) (view.nodeDOM(picture(view, alt)) as HTMLElement).getBoundingClientRect = () => new DOMRect(0, y, 100, 100);
    pick(view, "a");
    press(view, "ArrowDown");
    expect(at(view)).toBe("[b]");
    press(view, "ArrowUp");
    expect(at(view)).toBe("[a]");
    press(view, "ArrowUp");
    expect(at(view)).toBe("Above|");
  });

  it("stays on the last picture when nothing is below, and leads to the title from the first line", async () => {
    const { view } = await open(`${A}${B}${ROW}\n`);
    let left = 0;
    view.dom.addEventListener("kh:editor-exit-top", event => { left++; event.preventDefault(); });
    pick(view, "b");
    press(view, "ArrowDown");
    press(view, "ArrowRight");
    expect(at(view)).toBe("[b]");
    view.endOfTextblock = () => true;
    press(view, "ArrowUp");
    expect(left).toBe(1);
    expect(at(view)).toBe("|[a][b]");
  });
});

describe("writing beside a row of pictures", () => {
  it("writes under the row when a picture is selected, in one undo step", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    pick(view, "a");
    type(view, "New");
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\nNew\n\nBelow\n`);
    expect(at(view)).toBe("New|");
    back(view);
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    expect(at(view)).toBe("[a]");
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\nNew\n\nBelow\n`);
  });

  it("writes above the row at the caret before its first picture", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n`);
    caret(view, 1);
    type(view, "New");
    expect(read()).toBe(`New\n\n${A}${B}${ROW}\n`);
    expect(at(view)).toBe("New|");
    back(view);
    expect(read()).toBe(`${A}${B}${ROW}\n`);
    expect(at(view)).toBe("|[a][b]");
  });

  it("keeps the new paragraph's own typing rules", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n`);
    pick(view, "b");
    type(view, "- item");
    expect(read()).toBe(`${A}${B}${ROW}\n\n- item\n`);
  });

  it("writes under the row in the same list item, quote or toggle", async () => {
    const list = await open(`- ${A}${B}${ROW}\n- two\n`);
    pick(list.view, "b");
    type(list.view, "New");
    expect(list.view.state.doc.firstChild!.firstChild!.childCount).toBe(2);
    expect(list.read()).toBe(`- ${A}${B}${ROW}\n\n  New\n- two\n`);
    const quote = await open(`> ${A}${B}${ROW}\n`);
    pick(quote.view, "b");
    type(quote.view, "New");
    expect(quote.read()).toBe(`> ${A}${B}${ROW}\n>\n> New\n`);
  });

  it("opens the line before an input method starts writing in it", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n`);
    pick(view, "a");
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    expect(at(view)).toBe("|");
    view.dispatch(view.state.tr.insertText("字"));
    expect(read()).toBe(`${A}${B}${ROW}\n\n字\n`);
  });

  it("keeps the composed text's own node when the browser leaves its caret in the row", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n`);
    pick(view, "b");
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    // What Chrome does next, in one go: the text goes in the new line, the caret to where it stood before.
    const [row, line] = view.dom.children;
    const composed = document.createTextNode("字");
    line.replaceChildren(composed);
    getSelection()!.collapse(row, 1);
    line.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data: "字", inputType: "insertCompositionText" }));
    await new Promise(resolve => setTimeout(resolve));
    expect(view.dom.children[1].firstChild).toBe(composed);
    expect(read()).toBe(`${A}${B}${ROW}\n\n字\n`);
  });

  it("starts a new paragraph, or the next list item, on Enter", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n\nBelow\n`);
    pick(view, "a");
    press(view, "Enter");
    expect(at(view)).toBe("|");
    type(view, "New");
    expect(read()).toBe(`${A}${B}${ROW}\n\nNew\n\nBelow\n`);

    const list = await open(`- ${A}${B}${ROW}\n- two\n`);
    pick(list.view, "a");
    press(list.view, "Enter");
    type(list.view, "New");
    expect(list.read()).toBe(`- ${A}${B}${ROW}\n- New\n- two\n`);
  });

  it("starts an empty paragraph above on Enter at the caret before the first picture", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n`);
    caret(view, 1);
    press(view, "Enter");
    expect(at(view)).toBe("|[a][b]");
    expect([0, 1].map(index => view.state.doc.child(index).attrs.imageRow)).toEqual([null, 2]);
    caret(view, 1);
    type(view, "New");
    expect(read()).toBe(`New\n\n${A}${B}${ROW}\n`);
  });

  it("stays in the same list item on Shift+Enter", async () => {
    const { view, read } = await open(`- ${A}${B}${ROW}\n- two\n`);
    pick(view, "a");
    press(view, "Enter", { shiftKey: true });
    type(view, "New");
    expect(read()).toBe(`- ${A}${B}${ROW}\n\n  New\n- two\n`);
  });
});

describe("deleting in and around a row of pictures", () => {
  it.each(["Backspace", "Delete"])("removes the selected picture with %s, and the last one left is ordinary", async key => {
    const { view, read } = await open(`${A} ${B}${LAYOUT}\n${C}${ROW}\n`);
    pick(view, "c");
    press(view, key);
    expect(read()).toBe(`${A} ${B}${LAYOUT}${ROW}\n`);
    pick(view, "a");
    press(view, key);
    expect(read()).toBe(`${B}${LAYOUT}\n`);
    expect(view.state.doc.firstChild!.attrs.imageRow).toBeNull();
    expect((view.nodeDOM(picture(view, "b")) as HTMLElement).style.width).toBe("50%");
    back(view);
    back(view);
    expect(read()).toBe(`${A} ${B}${LAYOUT}\n${C}${ROW}\n`);
    redo(view.state, view.dispatch);
    redo(view.state, view.dispatch);
    expect(read()).toBe(`${B}${LAYOUT}\n`);
  });

  it("leaves one separator when the middle picture goes", async () => {
    const { view, read } = await open(`${A} ${B} ${C}${ROW}\n`);
    pick(view, "b");
    press(view, "Delete");
    expect(read()).toBe(`${A} ${C}${ROW}\n`);
  });

  it("selects the last picture on Backspace at the start of the text below", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n\nBelow\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
    expect(read()).toBe(`${A}${B}${ROW}\n\nBelow\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace", { ctrlKey: true });
    expect(at(view)).toBe("[b]");
  });

  it("removes an empty paragraph next to the row first", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    const row = view.state.doc.child(0).nodeSize;
    const paragraph = view.state.schema.nodes.paragraph;
    view.dispatch(view.state.tr.insert(row + view.state.doc.child(1).nodeSize, paragraph.create()).insert(row, paragraph.create()));
    caret(view, row + 1);
    press(view, "Delete");
    expect(at(view)).toBe("[a]");
    caret(view, text(view, "Below") - 2);
    expect(at(view)).toBe("|");
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
  });

  it("turns a heading below the row into text before it goes near the row", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n\n## Below\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace");
    expect(read()).toBe(`${A}${B}${ROW}\n\nBelow\n`);
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
  });

  it("selects the first picture on Delete at the end of the text above", async () => {
    const { view, read } = await open(`## Above\n\n${A}${B}${ROW}\n`);
    caret(view, text(view, "Above") + 5);
    press(view, "Delete");
    expect(at(view)).toBe("[a]");
    expect(read()).toBe(`## Above\n\n${A}${B}${ROW}\n`);
  });

  it("goes to the text above on Backspace at the caret before the first picture", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n\n${C}${D}${ROW}\n`);
    caret(view, picture(view, "a"));
    press(view, "Backspace");
    expect(at(view)).toBe("Above|");
    caret(view, picture(view, "c"));
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\n${C}${D}${ROW}\n`);
  });

  it("removes an empty paragraph above on Backspace at that caret, and lifts a list item as usual", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n`);
    const row = view.state.doc.child(0).nodeSize;
    view.dispatch(view.state.tr.insert(row, view.state.schema.nodes.paragraph.create()));
    caret(view, picture(view, "a"));
    press(view, "Backspace");
    expect(at(view)).toBe("|[a][b]");
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n`);

    const list = await open(`- ${A}${B}${ROW}\n- two\n`);
    caret(list.view, picture(list.view, "a"));
    press(list.view, "Backspace");
    expect(list.read()).toBe(`${A}${B}${ROW}\n\n- two\n`);
  });

  it("finds the row in a quote or list next to the text", async () => {
    const { view, read } = await open(`Above\n\n> ${A}${B}${ROW}\n\nBelow\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
    caret(view, text(view, "Above") + 5);
    press(view, "Delete");
    expect(at(view)).toBe("[a]");
    caret(view, picture(view, "a"));
    press(view, "Backspace");
    expect(at(view)).toBe("Above|");
    expect(read()).toBe(`Above\n\n> ${A}${B}${ROW}\n\nBelow\n`);
  });

  it("leaves a later list item its own Backspace, which joins the item above as a paragraph", async () => {
    const { view, read } = await open(`- ${A}${B}${ROW}\n- Below\n- ${C}${D}${ROW}\n`);
    caret(view, picture(view, "c"));
    press(view, "Backspace");
    expect(read()).toBe(`- ${A}${B}${ROW}\n- Below\n\n  ${C}${D}${ROW}\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace");
    expect(read()).toBe(`- ${A}${B}${ROW}\n\n  Below\n\n  ${C}${D}${ROW}\n`);
    press(view, "Backspace");
    expect(at(view)).toBe("[b]");
  });

  it("selects a closed toggle below its row, never a picture nobody sees", async () => {
    const closed = `<details>\n<summary>More</summary>\n\n${A}${B}${ROW}\n\n</details>`;
    const { view, read } = await open(`${closed}\n\nBelow\n`);
    caret(view, text(view, "Below"));
    press(view, "Backspace");
    expect(at(view)).toBe("details");
    caret(view, text(view, "Below"));
    press(view, "ArrowLeft");
    expect(at(view)).toBe("|Below");
    expect(read()).toBe(`${closed}\n\nBelow\n`);
  });

  it("leaves the first cell of a table below the row alone", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n\n| One | Two |\n| --- | --- |\n| x | y |\n`);
    const before = read();
    caret(view, text(view, "One"));
    press(view, "Backspace");
    expect(at(view)).toBe("|One");
    expect(read()).toBe(before);
  });

  it("removes the first picture on Delete at that caret", async () => {
    const { view, read } = await open(`${A}${B}${C}${ROW}\n`);
    caret(view, 1);
    press(view, "Delete");
    expect(read()).toBe(`${B}${C}${ROW}\n`);
    expect(at(view)).toBe("|[b][c]");
  });

  it("ends the row in the same undo step when text joins the pictures", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    view.dispatch(view.state.tr.delete(text(view, "Above") + 5, picture(view, "a")));
    expect(read()).toBe(`Above${A}${B}\n\nBelow\n`);
    expect(view.state.doc.firstChild!.attrs.imageRow).toBeNull();
    back(view);
    expect(read()).toBe(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
  });

  it("is an empty paragraph once every picture is gone", async () => {
    const { view } = await open(`Above\n\n${A} ${B}${ROW}\n\nBelow\n`);
    view.dispatch(view.state.tr.delete(picture(view, "b"), picture(view, "b") + 1).delete(picture(view, "a"), picture(view, "a") + 1));
    expect(view.state.doc.child(1).toJSON()).toEqual({ type: "paragraph", attrs: { blockId: null, imageRow: null } });
  });
});

describe("other changes to a row of pictures", () => {
  it("keeps the row when a picture is replaced", async () => {
    const { view, read } = await open(`${A}${B}${LAYOUT}${ROW}\n`);
    const pos = picture(view, "b");
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...view.state.doc.nodeAt(pos)!.attrs, src: url(14) }));
    expect(read()).toBe(`${A}![b](${url(14)})${LAYOUT}${ROW}\n`);
  });

  it("takes no formatting on its pictures, and a link each", async () => {
    const { view, read } = await open(`Above\n\n${A}${B}${ROW}\n\nBelow\n`);
    const whole = TextSelection.create(view.state.doc, 1, text(view, "Below") + 5);
    view.dispatch(view.state.tr.setSelection(whole));
    toggleMark(view.state.schema.marks.strong)(view.state, view.dispatch);
    expect(read()).toBe(`**Above**\n\n${A}${B}${ROW}\n\n**Below**\n`);
    const from = picture(view, "a");
    view.dispatch(view.state.tr.addMark(from, from + 2, view.state.schema.marks.link.create({ href: "https://example.com" })));
    expect(read()).toBe(`**Above**\n\n[${A}](https://example.com) [${B}](https://example.com)${ROW}\n\n**Below**\n`);
    expect(view.dom.querySelectorAll("[data-kh-image-row] > a")).toHaveLength(2);
  });

  it("becomes a row when what kept a written comment from fitting goes", async () => {
    const { view, read } = await open(`Look ${A}${B}${ROW}\n`);
    expect(view.state.doc.firstChild!.attrs.imageRow).toBeNull();
    view.dispatch(view.state.tr.delete(1, 6));
    expect(view.state.doc.firstChild!.attrs.imageRow).toBe(2);
    expect(read()).toBe(`${A}${B}${ROW}\n`);
    back(view);
    expect(read()).toBe(`Look ${A}${B}${ROW}\n`);
  });

  it("never makes a row in a table", async () => {
    const { view, read } = await open("| One | Two |\n| --- | --- |\n| x | y |\n");
    const cell = text(view, "x");
    const images = [11, 12].map(n => view.state.schema.nodes.image.create({ src: url(n), alt: "" }));
    view.dispatch(view.state.tr.replaceWith(cell - 1, cell + 2, view.state.schema.nodes.paragraph.create({ imageRow: 2 }, images)));
    expect(view.dom.querySelector("[data-kh-image-row]")).toBeNull();
    expect(read()).not.toContain("kh-image-row");
  });
});

describe("pasting and inserting beside a row of pictures", () => {
  const before = `Above\n\n${A}${B}${C}${ROW}\n\nBelow\n`;
  const pastes: [string, Record<string, string>, string][] = [
    ["a line of text", { "text/plain": "New" }, "New"],
    ["Markdown", { "text/plain": "## New\n\nText" }, "## New\n\nText"],
    ["text with an address", { "text/plain": "see https://example.com now" }, "see <https://example.com> now"],
    ["formatted text", { "text/html": "<p>New <strong>bold</strong></p>", "text/plain": "New bold" }, "New **bold**"],
    ["a list", { "text/html": "<ul><li>one</li><li>two</li></ul>", "text/plain": "one\ntwo" }, "- one\n- two"],
    ["a picture", { "text/html": `<img src="${url(14)}" alt="d">`, "text/plain": "" }, `![d](${url(14)} "d")`],
  ];
  it.each(pastes)("puts %s under the row, in one undo step", async (_name, data, written) => {
    const { view, read } = await open(before);
    pick(view, "b");
    paste(view, data);
    expect(read()).toBe(`Above\n\n${A}${B}${C}${ROW}\n\n${written}\n\nBelow\n`);
    back(view);
    expect(read()).toBe(before);
    expect(at(view)).toBe("[b]");
  });
  it.each(pastes)("puts %s above the row at the caret before its first picture", async (_name, data, written) => {
    const { view, read } = await open(before);
    caret(view, picture(view, "a"));
    paste(view, data);
    expect(read()).toBe(`Above\n\n${written}\n\n${A}${B}${C}${ROW}\n\nBelow\n`);
    back(view);
    expect(read()).toBe(before);
  });

  it("pastes a row that was copied whole as a row, not into the line it lands on", async () => {
    const { view, read } = await open(`${A}${B}${ROW}\n\nBelow\n`);
    const from = picture(view, "a");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 2)));
    const { dom } = view.serializeForClipboard(view.state.selection.content());
    caret(view, text(view, "Below") + 5);
    paste(view, { "text/html": dom.innerHTML, "text/plain": "" });
    expect(read()).toMatch(/^.*<!-- kh-image-row -->\n\nBelow\n\n!\[a\].*!\[b\].*<!-- kh-image-row -->\n$/);
  });

  const insert = [{ url: url(14), alt: "d" }];
  it("inserts pictures after the row and never into it", async () => {
    const { editor, view, read } = await open(before);
    for (const place of [() => pick(view, "b"), () => caret(view, picture(view, "a"))]) {
      place();
      expect(editor.prepareImageInsertion()!(insert)).toBe(true);
      expect(read()).toBe(`Above\n\n${A}${B}${C}${ROW}\n\n${D}\n\nBelow\n`);
      back(view);
      expect(read()).toBe(before);
    }
  });

  it("keeps the insertion's place while the row changes during the upload", async () => {
    const { editor, view, read } = await open(`- ${A}${B}${ROW}\n- two\n`);
    pick(view, "b");
    const finish = editor.prepareImageInsertion()!;
    press(view, "Delete");
    expect(finish([...insert, { url: url(13), alt: "c" }])).toBe(true);
    expect(read()).toBe(`- ${A}\n\n  ${D}${C}\n- two\n`);
  });

  it("does not insert pictures beside other chosen blocks, as before", async () => {
    const { editor, view } = await open("Above\n\n---\n\nBelow\n");
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 7)));
    expect(editor.prepareImageInsertion()).toBeNull();
  });
});
