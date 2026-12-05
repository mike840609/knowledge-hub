// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";

// Pasting a toggle (toggle list or toggle heading) as HTML, through the rendered editor
// (docs/superpowers/specs/2026-12-05-toggle-heading-design.md, Follow-up fixes 4).
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
const errors: unknown[] = [];
const onError = (event: ErrorEvent) => { errors.push(event.error); event.preventDefault(); };
afterEach(async () => {
  for (const editor of opened.splice(0)) await editor.destroy();
  document.body.innerHTML = "";
  window.removeEventListener("error", onError);
  errors.length = 0;
});

async function open(markdown = "") {
  window.addEventListener("error", onError);
  const root = document.body.appendChild(document.createElement("div"));
  root.setAttribute("data-tab-stays", "");
  const slash = slashCommands();
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false,
    extraPlugins: slash.plugins, configure: slash.configure,
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return { editor, view };
}
const caretAt = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
/** The position at the end of the first textblock whose text is `text`. */
function endOf(view: EditorView, text: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === text) found = pos + 1 + node.content.size;
    return found < 0;
  });
  if (found < 0) throw new Error(`no block ${text}`);
  return found;
}
/** Dispatches a paste the way the browser does, and fails on what the handlers threw (ProseMirror reports it, it does not rethrow). */
function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => data[type] ?? "", files: [], types: Object.keys(data) } });
  const reported: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { reported.push(args[0]); };
  try { view.dom.dispatchEvent(event); } finally { console.error = original; }
  expect([...reported, ...errors]).toEqual([]);
}
/** What the editor itself puts on the clipboard for the current selection. */
function copy(view: EditorView) {
  const data: Record<string, string> = {};
  const event = new Event("copy", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { setData: (type: string, value: string) => { data[type] = value; }, clearData: () => {}, getData: (type: string) => data[type] ?? "" } });
  view.dom.dispatchEvent(event);
  return data;
}
const textblocks = (doc: ProseNode) => {
  const texts: string[] = [];
  doc.descendants(node => { if (node.isTextblock) texts.push(node.textContent); });
  return texts;
};
const TOGGLE_LIST = { "text/html": "<details open><summary>Title</summary><div data-details-body><p>Inside</p></div></details>", "text/plain": "Title\n\nInside" };
const TOGGLE_HEADING = { "text/html": "<details open><summary><h2>Title</h2></summary><div data-details-body><p>Inside</p></div></details>", "text/plain": "Title\n\nInside" };
const listMarkdown = "<details open>\n<summary>Title</summary>\n\nInside\n\n</details>\n";
const headingMarkdown = "<details open>\n<summary>\n\n## Title\n\n</summary>\n\nInside\n\n</details>\n";

describe.each([
  ["a toggle list", TOGGLE_LIST, listMarkdown, "details_summary"],
  ["a toggle heading", TOGGLE_HEADING, headingMarkdown, "details_heading"],
])("pasting %s as HTML", (_name, data, written, title) => {
  it("at the end of a non-empty paragraph lands as a block after it, losing nothing", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, endOf(view, "Hello"));
    paste(view, data);
    expect(view.state.doc.childCount).toBe(2);
    expect(view.state.doc.child(1).firstChild!.type.name).toBe(title);
    expect(editor.getMarkdown()).toBe(`Hello\n\n${written}`);
    expect((await open(editor.getMarkdown())).editor.getMarkdown()).toBe(`Hello\n\n${written}`);
  });

  it("in the middle of a paragraph splits it around the toggle", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, 4);
    paste(view, data);
    expect(textblocks(view.state.doc)).toEqual(["Hel", "Title", "Inside", "lo"]);
    expect(editor.getMarkdown()).toBe(`Hel\n\n${written}\nlo\n`);
  });

  it("at the start of a non-empty paragraph lands before it", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, 1);
    paste(view, data);
    expect(editor.getMarkdown()).toBe(`${written}\nHello\n`);
  });

  it("into an empty paragraph replaces it", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, endOf(view, "Hello"));
    view.dispatch(view.state.tr.split(view.state.selection.from));
    expect(view.state.doc.childCount).toBe(2);
    paste(view, data);
    expect(view.state.doc.childCount).toBe(2);
    expect(editor.getMarkdown()).toBe(`Hello\n\n${written}`);
  });

  it.each([
    ["a toggle's body", `<details open>\n<summary>Outer</summary>\n\nBody\n\n</details>\n`, "Body"],
    ["a list item", "- one\n- two\n", "one"],
    ["a quote", "> quoted\n", "quoted"],
  ])("at the end of a paragraph in %s keeps every block", async (_where, markdown, at) => {
    const { editor, view } = await open(markdown);
    const before = textblocks(view.state.doc);
    caretAt(view, endOf(view, at));
    paste(view, data);
    const after = textblocks(view.state.doc);
    for (const text of [...before, "Title", "Inside"]) expect(after).toContain(text);
    const saved = editor.getMarkdown();
    let pasted: ProseNode | null = null;
    view.state.doc.descendants(node => { if (node.type.name === "details" && node.textContent.startsWith("Title")) pasted = node; });
    expect((pasted as ProseNode | null)?.firstChild!.type.name).toBe(title);
    // Read back, it holds the same blocks (a list item gains a blank line when it holds a block, as before).
    expect(textblocks((await open(saved)).view.state.doc)).toEqual(after);
  });

  it("in a toggle's title goes to the top of that toggle's body, opening it", async () => {
    const { editor, view } = await open(`<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n`);
    caretAt(view, endOf(view, "Outer"));
    paste(view, data);
    const saved = editor.getMarkdown();
    expect(saved).toBe(`<details open>\n<summary>Outer</summary>\n\n${written}\nBody\n\n</details>\n`);
    expect(view.state.selection.$from.parent.textContent).toBe("Inside");
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

describe("pasting what the editor copied", () => {
  it("from a toggle's title into its body, at the end of a paragraph, lands as a toggle after it", async () => {
    const { editor, view } = await open(`Hello\n\n${listMarkdown}`);
    const titleAt = endOf(view, "Title") - "Title".length;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, titleAt + 2, endOf(view, "Inside"))));
    const clipboard = copy(view);
    expect(clipboard["text/html"]).toContain("data-pm-slice");
    caretAt(view, endOf(view, "Hello"));
    paste(view, clipboard);
    expect(textblocks(view.state.doc)).toEqual(["Hello", "tle", "Inside", "Title", "Inside"]);
    const saved = editor.getMarkdown();
    expect(saved.startsWith("Hello\n\n<details open>\n<summary>tle</summary>\n\nInside\n\n</details>\n")).toBe(true);
  });

  it("from inside a toggle's body pastes as text, without making a toggle", async () => {
    const { editor, view } = await open(`Hello\n\n${listMarkdown}`);
    const inside = endOf(view, "Inside");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, inside - 4, inside)));
    const clipboard = copy(view);
    caretAt(view, endOf(view, "Hello"));
    paste(view, clipboard);
    expect(editor.getMarkdown()).toBe(`Helloside\n\n${listMarkdown}`);
  });

  it("a whole toggle heading, chosen as a block, lands after the paragraph", async () => {
    const { editor, view } = await open(`Hello\n\n${headingMarkdown}`);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Title") - "Title".length, endOf(view, "Inside"))));
    const clipboard = copy(view);
    caretAt(view, endOf(view, "Hello"));
    paste(view, clipboard);
    const saved = editor.getMarkdown();
    expect(saved).toBe(`Hello\n\n${headingMarkdown}\n${headingMarkdown}`);
  });
});

describe("text and Markdown paste, unchanged", () => {
  it("plain text runs into the paragraph", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, endOf(view, "Hello"));
    paste(view, { "text/plain": " world" });
    expect(editor.getMarkdown()).toBe("Hello world\n");
  });

  it("Markdown with inline marks runs into the paragraph", async () => {
    const { editor, view } = await open("Hello there\n");
    caretAt(view, 7);
    paste(view, { "text/plain": "**big**" });
    expect(editor.getMarkdown()).toBe("Hello **big**there\n");
  });

  it("a toggle as Markdown text lands after the paragraph", async () => {
    const { editor, view } = await open("Hello\n");
    caretAt(view, endOf(view, "Hello"));
    paste(view, { "text/plain": `# x\n\n${headingMarkdown}` });
    expect(editor.getMarkdown()).toBe(`Hello\n\n# x\n\n${headingMarkdown}`);
  });

  it("HTML of a paragraph runs into the paragraph", async () => {
    const { editor, view } = await open("Hello there\n");
    caretAt(view, 7);
    paste(view, { "text/html": "<p><strong>big</strong></p>", "text/plain": "big" });
    expect(editor.getMarkdown()).toBe("Hello **big**there\n");
  });
});

// A toggle cannot be placed in a table cell, and lifting it out split the table in two (review of the paste fix).
// Its text is pasted into the cell instead (toggle heading spec, Follow-up fixes 4).
describe.each([
  ["a toggle list", TOGGLE_LIST],
  ["a toggle heading", TOGGLE_HEADING],
])("pasting %s into a table", (_name, data) => {
  const table = "| a | b |\n|---|---|\n| cell | d |\n";
  const shape = (doc: ProseNode) => {
    const tables: string[][][] = [];
    doc.descendants(node => {
      if (node.type.name === "table") tables.push(Array.from({ length: node.childCount }, (_r, row) => Array.from({ length: node.child(row).childCount }, (_c, col) => node.child(row).child(col).textContent)));
      return node.type.name !== "table";
    });
    return tables;
  };
  const noToggle = (doc: ProseNode) => { let found = false; doc.descendants(node => { if (node.type.name === "details") found = true; }); return !found; };

  it.each([
    ["a body cell, at its end", "cell", [["a", "b"], ["cellTitle Inside", "d"]]],
    ["a header cell, at its end", "a", [["aTitle Inside", "b"], ["cell", "d"]]],
  ])("in %s keeps one whole table and pastes the toggle's text", async (_where, at, cells) => {
    const { editor, view } = await open(table);
    caretAt(view, endOf(view, at));
    paste(view, data);
    expect(shape(view.state.doc)).toEqual([cells]);
    expect(noToggle(view.state.doc)).toBe(true);
    const saved = editor.getMarkdown();
    expect(saved.split("\n").filter(line => line.startsWith("|")).length).toBe(3);
    expect(shape((await open(saved)).view.state.doc)).toEqual([cells]);
  });

  it("in the middle of a cell inserts the text there", async () => {
    const { view } = await open(table);
    caretAt(view, endOf(view, "cell") - 2);
    paste(view, data);
    expect(shape(view.state.doc)).toEqual([[["a", "b"], ["ceTitle Insidell", "d"]]]);
  });

  it("over a selected part of a cell replaces it", async () => {
    const { view } = await open(table);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "cell") - 4, endOf(view, "cell") - 2)));
    paste(view, data);
    expect(shape(view.state.doc)).toEqual([[["a", "b"], ["Title Insidell", "d"]]]);
  });

  it("in a table inside a toggle's body leaves the table whole", async () => {
    const { view } = await open(`<details open>\n<summary>Outer</summary>\n\n${table}\n</details>\n`);
    caretAt(view, endOf(view, "cell"));
    paste(view, data);
    expect(shape(view.state.doc)).toEqual([[["a", "b"], ["cellTitle Inside", "d"]]]);
  });
});

describe("pasting text then a toggle into a toggle's title", () => {
  const html = "<p>Tail</p><details open><summary>Title</summary><div data-details-body><p>Inside</p></div></details>";
  it("keeps the leading text in the title and moves the blocks after it to the body", async () => {
    const { editor, view } = await open(`<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n`);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": html, "text/plain": "Tail\n\nTitle\n\nInside" });
    expect(textblocks(view.state.doc)).toEqual(["OuterTail", "Title", "Inside", "Body"]);
    const saved = editor.getMarkdown();
    expect(saved).toBe(`<details open>\n<summary>OuterTail</summary>\n\n${listMarkdown}\nBody\n\n</details>\n`);
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("does the same in a toggle heading's title", async () => {
    const { editor, view } = await open(headingMarkdown);
    caretAt(view, endOf(view, "Title"));
    paste(view, { "text/html": html, "text/plain": "Tail\n\nTitle\n\nInside" });
    expect(textblocks(view.state.doc)).toEqual(["TitleTail", "Title", "Inside", "Inside"]);
    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.firstChild!.firstChild!.type.name).toBe("details_heading");
    expect((await open(editor.getMarkdown())).editor.getMarkdown()).toBe(editor.getMarkdown());
  });
});
