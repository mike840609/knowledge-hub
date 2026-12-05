// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { asBodyBlocks, toggleHeadingLevelsValid } from "@/components/knowledge/editor/details-node";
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

  it("after a multi-line code block writes its lines as one line, which reads back the same", async () => {
    const { editor, view } = await open(table);
    caretAt(view, endOf(view, "cell"));
    paste(view, { "text/html": `<pre><code>line1\nline2</code></pre>${data["text/html"]}`, "text/plain": "x" });
    expect(() => view.state.doc.check()).not.toThrow();
    expect(shape(view.state.doc)).toEqual([[["a", "b"], ["cellline1 line2 Title Inside", "d"]]]);
    const saved = editor.getMarkdown();
    expect(saved).not.toContain("&#xA;");
    expect(saved.split("\n").filter(line => line.startsWith("|")).length).toBe(3);
    expect(shape((await open(saved)).view.state.doc)).toEqual([[["a", "b"], ["cellline1 line2 Title Inside", "d"]]]);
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

/** The links a saved document's index would hold, without line numbers. */
const links = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target }) => ({ kind, target }));
const PAGE = [{ kind: "WIKI", target: "Page" }];
/** The toggles of `doc` whose title is empty: what the bug this fix removes left behind. */
const emptyTitles = (doc: ProseNode) => {
  let empty = 0;
  doc.descendants(node => { if (node.type.name === "details" && !node.firstChild!.textContent) empty += 1; });
  return empty;
};

// The wikilink round trip (CLAUDE.md): a `[[…]]` in what is pasted is a node, and must be written back as one,
// or the document's link index loses the edge when it is saved from here.
describe("pasting a toggle that holds a wikilink", () => {
  const withLink = "<details open><summary>Title</summary><div data-details-body><p>See [[Page]] x</p></div></details>";

  it.each([
    ["a body cell, at its end", "cell", "| cellTitle See [[Page]] x | d |"],
    ["a header cell, at its end", "a", "| aTitle See [[Page]] x | b |"],
  ])("into %s keeps the link as a node", async (_where, at, written) => {
    const { editor, view } = await open("| a | b |\n|---|---|\n| cell | d |\n");
    caretAt(view, endOf(view, at));
    paste(view, { "text/html": withLink, "text/plain": "Title\n\nSee [[Page]] x" });
    let nodes = 0;
    view.state.doc.descendants(node => { if (node.type.name === "wiki_link") nodes += 1; });
    expect(nodes).toBe(1);
    const saved = editor.getMarkdown();
    expect(saved.split("\n")).toContain(written);
    expect(links(saved)).toEqual(PAGE);
    expect(links((await open(saved)).editor.getMarkdown())).toEqual(PAGE);
  });

  const lead = "<p>A [[Page]] <strong>B</strong></p>";
  const plain = "A [[Page]] B\n\nTitle\n\nInside";
  it("at the start of a paste into a toggle heading's title, stays a node in the title, with its marks", async () => {
    const { editor, view } = await open(headingMarkdown);
    caretAt(view, endOf(view, "Title"));
    paste(view, { "text/html": lead + TOGGLE_LIST["text/html"], "text/plain": plain });
    const saved = editor.getMarkdown();
    expect(saved).toBe(`<details open>\n<summary>\n\n## TitleA [[Page]] **B**\n\n</summary>\n\n${listMarkdown}\nInside\n\n</details>\n`);
    expect(links(saved)).toEqual(PAGE);
    expect(links((await open(saved)).editor.getMarkdown())).toEqual(PAGE);
  });

  // A toggle list's title is `text*`: it cannot hold the node, and `[[…]]` written as text in `<summary>` is no edge.
  it("at the start of a paste into a toggle list's title, goes to the top of the body as a paragraph, link and marks intact", async () => {
    const { editor, view } = await open("<details>\n<summary>Title</summary>\n\nBody\n\n</details>\n");
    caretAt(view, endOf(view, "Title"));
    paste(view, { "text/html": lead + TOGGLE_LIST["text/html"], "text/plain": plain });
    const saved = editor.getMarkdown();
    expect(saved).toBe(`<details open>\n<summary>Title</summary>\n\nA [[Page]] **B**\n\n${listMarkdown}\nBody\n\n</details>\n`);
    expect(links(saved)).toEqual(PAGE);
    expect(links((await open(saved)).editor.getMarkdown())).toEqual(PAGE);
  });
});

// A block before the toggle (a heading, a list, a quote, a code block, a table, several blocks) is fitted to the
// title by ProseMirror as something that is not a textblock, and the toggle was split around the paste: the title
// took the first block's text, the body became an empty paragraph, and a second toggle with no title held the old
// body. The first block's text goes to the title and the rest to the top of the body, whatever the first block is
// (a wikilink in that text stays in the title of a toggle heading, and goes to the body for a toggle list).
describe.each([
  ["a toggle list", "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n", ["Outer", "Hd ", "Title", "Inside", "Body"]],
  ["a toggle heading", "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n", ["OuterHd ", "Title", "Inside", "Body"]],
])("pasting a block, then a toggle, into %s's title", (_name, outer, linkTexts) => {
  const toggle = TOGGLE_LIST["text/html"];
  it.each([
    ["a heading", "<h3>Hd</h3>", ["OuterHd", "Title", "Inside", "Body"]],
    ["a list", "<ul><li>a</li><li>b</li></ul>", ["Outera", "b", "Title", "Inside", "Body"]],
    ["a quote", "<blockquote><p>q</p></blockquote>", ["Outerq", "Title", "Inside", "Body"]],
    ["a code block", "<pre><code>c</code></pre>", ["Outerc", "Title", "Inside", "Body"]],
    ["a table", "<table><tr><th>h</th></tr><tr><td>x</td></tr></table>", ["Outer", "h", "x", "Title", "Inside", "Body"]],
    ["several blocks", "<p>A</p><h2>H</h2><p>C</p>", ["OuterA", "H", "C", "Title", "Inside", "Body"]],
    ["a heading with a wikilink", "<h3>Hd [[Page]]</h3>", linkTexts],
    // What is left of a list item once its first paragraph is the title is not an item (`paragraph block*`):
    // the blocks it held go on as blocks, and a list loses nothing it can still hold.
    ["a nested list", "<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>", ["Outera", "b", "Title", "Inside", "Body"]],
    ["a nested ordered list", "<ol><li><p>a</p><ol><li><p>b</p></li></ol></li></ol>", ["Outera", "b", "Title", "Inside", "Body"]],
    ["a list with a nested list and a next item", "<ul><li><p>a</p><ul><li><p>b</p></li></ul></li><li><p>c</p></li></ul>", ["Outera", "b", "c", "Title", "Inside", "Body"]],
    ["a task list with nested items", `<ul><li><input type="checkbox"><p>a</p><ul><li><input type="checkbox" checked><p>b</p></li></ul></li></ul>`, ["Outera", "b", "Title", "Inside", "Body"]],
    ["a quote holding a nested list", "<blockquote><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul></blockquote>", ["Outera", "b", "Title", "Inside", "Body"]],
    ["a quote holding a paragraph then a nested list", "<blockquote><p>q</p><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul></blockquote>", ["Outerq", "a", "b", "Title", "Inside", "Body"]],
    ["a multi-line code block", "<pre><code>line1\nline2</code></pre>", ["Outerline1 line2", "Title", "Inside", "Body"]],
    ["a paragraph with a line break", "<p>l1<br>l2</p>", ["Outerl1 l2", "Title", "Inside", "Body"]],
  ])("%s first keeps every block, makes no toggle without a title and reads back the same", async (_what, before, texts) => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": before + toggle, "text/plain": "x" });
    const doc = view.state.doc;
    expect(() => doc.check()).not.toThrow();
    expect(textblocks(doc)).toEqual(texts);
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(doc.firstChild!.attrs.open).toBe(true);
    const saved = editor.getMarkdown();
    expect(saved).not.toMatch(/<summary><\/summary>|<summary>\n\n##\n\n<\/summary>/);
    expect(saved.match(/<details/g)).toHaveLength(2);
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(() => again.view.state.doc.check()).not.toThrow();
    expect(textblocks(again.view.state.doc)).toEqual(texts);
    expect(links(saved)).toEqual(before.includes("[[Page]]") ? PAGE : []);
  });
});

/** Selects from `from` (a position) to the end of the first textblock whose text is `to`, and copies it. */
function copyUpTo(view: EditorView, from: number, to: string) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, endOf(view, to))));
  return copy(view);
}
const valid = (view: EditorView) => expect(() => view.state.doc.check()).not.toThrow();

// What the editor copied from several places, pasted into a toggle's title: the slice carries the contexts it was
// copied from (a toggle's body without its title), and what goes to the body is fitted to it (a toggle stays one).
describe("pasting what the editor copied from several blocks into a toggle's title", () => {
  const dest = "<details>\n<summary>Dest</summary>\n\nB\n\n</details>\n";

  it("a body's text then a toggle: the text joins the title and the toggle goes to the body", async () => {
    const source = "<details open>\n<summary>Src</summary>\n\nFirst\n\n<details open>\n<summary>Inner</summary>\n\nDeep\n\n</details>\n\n</details>\n\n";
    const { editor, view } = await open(source + dest);
    const clipboard = copyUpTo(view, endOf(view, "First") - 3, "Deep");
    caretAt(view, endOf(view, "Dest"));
    paste(view, clipboard);
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Src", "First", "Inner", "Deep", "Destrst", "Inner", "Deep", "B"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("a toggle's end and the whole toggle after it: both go to the body as toggles", async () => {
    const source = "<details open>\n<summary>One</summary>\n\nOne body\n\n</details>\n\n<details open>\n<summary>Two</summary>\n\nTwo body\n\n</details>\n\n";
    const { editor, view } = await open(source + dest);
    const clipboard = copyUpTo(view, endOf(view, "One") - 2, "Two body");
    caretAt(view, endOf(view, "Dest"));
    paste(view, clipboard);
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["One", "One body", "Two", "Two body", "Dest", "ne", "One body", "Two", "Two body", "B"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

// A selection that starts in a title and reaches past its toggle: the paste deletes it first, and where that
// takes the toggle (the title's whole text, through the end of the next block) there is no title to write at.
describe("pasting a toggle over a selection that starts in a toggle's title", () => {
  const outer = "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n\nAfter\n\n";

  it("and stays in it keeps the title's start and puts the pasted toggle at the top of the body", async () => {
    const { editor, view } = await open(outer);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4, endOf(view, "After"))));
    paste(view, TOGGLE_LIST);
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Ou", "Title", "Inside", ""]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("and takes the toggle with it pastes the toggle where the deletion left the caret: no toggle with an empty title ahead of it", async () => {
    const { editor, view } = await open(outer);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, endOf(view, "After"))));
    paste(view, TOGGLE_LIST);
    valid(view);
    const texts = textblocks(view.state.doc);
    expect(texts).toEqual(expect.arrayContaining(["Title", "Inside"]));
    expect(texts).not.toContain("Body");
    expect(texts).not.toContain("After");
    expect(emptyTitles(view.state.doc)).toBe(0);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

// What goes to a toggle's body from a slice that is not only blocks: the contexts a copy carries are not blocks
// (a toggle without its title, a body), and what a body cannot hold is lifted out of what holds it, never kept
// as an invalid node and never dropped with the toggle next to it.
describe("the blocks of a toggle's body", () => {
  it("lifts each context, title and stray row out of what holds it and keeps a toggle whole", async () => {
    const { view } = await open("x\n");
    const { schema } = view.state;
    const { paragraph, details, details_body, details_summary, details_heading, heading, table, table_row, table_header_row, table_cell, table_header } = schema.nodes;
    const p = (text: string) => paragraph.create(null, schema.text(text));
    const toggle = details.create({ open: true }, [details_summary.create(null, schema.text("T")), details_body.create(null, p("in"))]);
    const bodyOnly = details.create(null, details_body.create(null, [p("a"), toggle]));
    const stray = table_row.create(null, [table_cell.create(null, p("c1")), table_cell.create(null, p("c2"))]);
    const header = table_header_row.create(null, table_header.create(null, p("h")));
    const lifted = asBodyBlocks(Fragment.from([
      bodyOnly,
      details_body.create(null, p("b")),
      details_summary.create(null, schema.text("S")),
      details_heading.create(null, heading.create({ level: 2 }, schema.text("H"))),
      stray,
      table.create(null, [header, stray]),
      toggle,
    ]), schema);
    expect(() => details_body.create(null, lifted).check()).not.toThrow();
    expect(lifted.content.map(node => `${node.type.name}:${node.textContent}`)).toEqual([
      "paragraph:a", "details:Tin", "paragraph:b", "paragraph:S", "heading:H", "paragraph:c1", "paragraph:c2", "table:hc1c2", "details:Tin",
    ]);
  });
});

/** A toggle's Markdown as the editor writes it, open or not. */
const toggleMarkdown = (kind: "list" | "heading", title: string, body: string, open = false) =>
  `<details${open ? " open" : ""}>\n<summary>${kind === "heading" ? `\n\n## ${title}\n\n` : title}</summary>\n\n${body}\n\n</details>\n\n`;
/** The position of the first character of the first textblock whose text is `text`. */
const startOf = (view: EditorView, text: string) => endOf(view, text) - text.length;
const togglesTitled = (doc: ProseNode, title: string) => {
  const found: ProseNode[] = [];
  doc.descendants(node => { if (node.type.name === "details" && node.firstChild!.textContent === title) found.push(node); });
  return found;
};
const occurrences = (doc: ProseNode, part: string) => textblocks(doc).join("\n").split(part).length - 1;
/** Selects `from`..`to` and copies it with the editor's own serializer. */
function copyRange(view: EditorView, from: number, to: number) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  return copy(view);
}
/** Where a paste lands, for the places the copies below go to: the dest markdown and the caret in it. */
const PLACES: [string, string, (view: EditorView) => number][] = [
  ["the middle of a paragraph", "Hello\n", view => endOf(view, "Hello") - 2],
  ["a list item", "- one\n- two\n", view => endOf(view, "one")],
  ["a toggle list's body", toggleMarkdown("list", "Dest", "Other", true), view => endOf(view, "Other")],
  ["a toggle list's title", toggleMarkdown("list", "Dest", "Other", true), view => endOf(view, "Dest")],
  ["a toggle heading's title", toggleMarkdown("heading", "Dest", "Other", true), view => endOf(view, "Dest")],
];

// A copy that runs from the middle of a paragraph to the middle of the title of a toggle below it ends in the
// title: its HTML is `…<details><summary>Ti</summary></details>`, a toggle with no body, which the schema requires.
// The slice was closed at that toggle, so pasting it anywhere left `details(details_summary("Ti"))`: `doc.check()`
// threw, and the Markdown written from it repeated the title (`<summary>Ti</summary>Ti</details>`)
// (toggle heading spec, Follow-up fixes 4, "A copy that ends in a title").
describe.each(["list", "heading"] as const)("pasting a copy from a paragraph into a %s toggle's title", kind => {
  const source = `Xpara\n\n${toggleMarkdown(kind, "Title", "Body")}`;

  it.each(
    ([["the middle of the title", 2], ["the end of the title", 5]] as [string, number][]).flatMap(([what, offset]) => PLACES.map(([where, dest, caret]) => [what, where, offset, dest, caret] as const)),
  )("ending at %s, into %s: the document stays valid, no title is repeated and no text is lost", async (_what, _where, offset, dest, caret) => {
    const { editor, view } = await open(`${source}${dest}`);
    const data = copyRange(view, 4, startOf(view, "Title") + offset);
    expect(data["text/html"]).toContain("data-pm-slice");
    caretAt(view, caret(view));
    const before = view.state.doc;
    paste(view, data);
    valid(view);
    const pasted = "Title".slice(0, offset);
    const after = view.state.doc;
    // Both parts of the copy arrive: the paragraph's end, and the title's start in a toggle that holds it whole, with its body.
    expect(occurrences(after, "ra")).toBe(occurrences(before, "ra") + 1);
    expect(occurrences(after, pasted)).toBe(occurrences(before, pasted) + 1);
    expect(togglesTitled(after, pasted)).toHaveLength(togglesTitled(before, pasted).length + 1);
    expect(textblocks(after).join("")).toContain("Body");
    const saved = editor.getMarkdown();
    expect(saved).not.toMatch(/<\/summary>[^\n]/);
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    valid(again.view);
    expect(textblocks(again.view.state.doc)).toEqual(textblocks(after));
  });

  it("into the middle of a paragraph writes the toggle between the two halves, with an empty body", async () => {
    const { editor, view } = await open(`${source}Hello\n`);
    const data = copyRange(view, 4, startOf(view, "Title") + 2);
    caretAt(view, endOf(view, "Hello") - 2);
    paste(view, data);
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Xpara", "Title", "Body", "Helra", "Ti", "", "lo"]);
    const saved = editor.getMarkdown();
    expect(saved).toBe(`Xpara\n\n${toggleMarkdown(kind, "Title", "Body")}Helra\n\n${toggleMarkdown(kind, "Ti", "<br />")}lo\n`);
  });

  it("ending where the title starts pastes no toggle: the end of the copy is a line break, as for any block's start", async () => {
    const { editor, view } = await open(`${source}Hello\n`);
    const data = copyRange(view, 4, startOf(view, "Title"));
    caretAt(view, endOf(view, "Hello") - 2);
    paste(view, data);
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Xpara", "Title", "Body", "Helra", "lo"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(editor.getMarkdown()).toBe(`Xpara\n\n${toggleMarkdown(kind, "Title", "Body")}Helra\n\nlo\n`);
  });
});

// The mirror: a copy that starts in a toggle's title or body and ends outside it, or in another toggle's title.
describe("pasting a copy that starts in a toggle", () => {
  const first = toggleMarkdown("list", "Title", "Body", true);
  it.each(PLACES)("from the middle of its title to the paragraph after it, into %s", async (_where, dest, caret) => {
    const { editor, view } = await open(`${first}After\n\n${dest}`);
    const data = copyRange(view, startOf(view, "Title") + 2, startOf(view, "After") + 2);
    caretAt(view, caret(view));
    const before = view.state.doc;
    paste(view, data);
    valid(view);
    expect(occurrences(view.state.doc, "Af")).toBe(occurrences(before, "Af") + 1);
    expect(occurrences(view.state.doc, "Body")).toBe(occurrences(before, "Body") + 1);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it.each(PLACES)("from the middle of its body to the middle of the next toggle's title, into %s", async (_where, dest, caret) => {
    const { editor, view } = await open(`${first}${toggleMarkdown("heading", "Next", "More", true)}${dest}`);
    const data = copyRange(view, startOf(view, "Body") + 2, startOf(view, "Next") + 2);
    caretAt(view, caret(view));
    const before = view.state.doc;
    paste(view, data);
    valid(view);
    expect(occurrences(view.state.doc, "dy")).toBe(occurrences(before, "dy") + 1);
    expect(occurrences(view.state.doc, "Ne")).toBe(occurrences(before, "Ne") + 1);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

// A paste into a toggle's title that holds no toggle went through ProseMirror's own: any block after the first text
// (a list, a quote, a table, a second paragraph) split the toggle into one with an empty title and one that held the
// old body. It takes the same path as a pasted toggle: the first text to the title, the blocks to the top of the body.
describe.each([
  ["a toggle list", "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n"],
  ["a toggle heading", "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n"],
])("pasting blocks with no toggle into %s's title", (_name, outer) => {
  it.each([
    ["a list", "<ul><li>a</li><li>b</li></ul>", ["Outera", "b", "Body"]],
    ["a list whose first item is empty", "<ul><li></li><li>b</li></ul>", ["Outer", "b", "Body"]],
    ["a quote of two paragraphs", "<blockquote><p>x</p><p>y</p></blockquote>", ["Outerx", "y", "Body"]],
    ["a heading and a paragraph", "<h2>x</h2><p>y</p>", ["Outerx", "y", "Body"]],
    // A table is not text to take: it goes to the body whole, and the title is left as it was.
    ["a table", "<table><tr><th>h</th></tr><tr><td>x</td></tr></table>", ["Outer", "h", "x", "Body"]],
    ["two paragraphs", "<p>x</p><p>y</p>", ["Outerx", "y", "Body"]],
  ])("%s makes no toggle with an empty title, and keeps the body in the toggle", async (_what, html, texts) => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": html, "text/plain": "x\n\ny" });
    const doc = view.state.doc;
    valid(view);
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(doc.firstChild!.attrs.open).toBe(true);
    // The title takes the first text, the blocks after it are the top of the body, and the old body follows them.
    expect(textblocks(doc)).toEqual(texts);
    const saved = editor.getMarkdown();
    expect(saved).not.toMatch(/<summary><\/summary>|<summary>\n\n##\n\n<\/summary>/);
    expect(saved.match(/<details/g)).toHaveLength(1);
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(textblocks(doc));
  });

  it("a single paragraph still runs into the title", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>x</p>", "text/plain": "x" });
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "Body"]);
  });
});

// A seeded run of copy and paste between random places of random toggle documents: whatever is copied from where and
// pasted over what, the document holds only what the schema allows.
describe("copy and paste over random toggle documents", () => {
  const mulberry = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it("never leaves a document the schema rejects or a title run into the text after it (300 seeded cases)", async () => {
    const { editor, view } = await open("x\n");
    const { schema } = view.state;
    const { paragraph, heading, bullet_list, list_item, blockquote, details, details_summary, details_heading, details_body } = schema.nodes;
    const random = mulberry(20261205);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const words = ["Ab", "Cd", "Efg", "H", "Ij k", "Lmn"];
    const text = () => schema.text(`${pick(words)}${random() < 0.5 ? ` ${pick(words)}` : ""}`);
    const block = (depth: number): ProseNode => {
      const kind = random() * (depth > 1 ? 4 : 7);
      if (kind < 2) return paragraph.create(null, text());
      if (kind < 3) return heading.create({ level: 1 + Math.floor(random() * 3) }, text());
      if (kind < 4) return bullet_list.create(null, [list_item.create(null, paragraph.create(null, text())), list_item.create(null, paragraph.create(null, text()))]);
      if (kind < 5) return blockquote.create(null, paragraph.create(null, text()));
      const title = random() < 0.5 ? details_summary.create(null, text()) : details_heading.create(null, heading.create({ level: 1 + Math.floor(random() * 3) }, text()));
      const body = Array.from({ length: 1 + Math.floor(random() * 2) }, () => block(depth + 1));
      return details.create({ open: random() < 0.5 }, [title, details_body.create(null, body)]);
    };
    const started = Date.now();
    const cases = 300;
    for (let index = 0; index < cases; index += 1) {
      const content = Fragment.fromArray(Array.from({ length: 2 + Math.floor(random() * 3) }, () => block(0)));
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, content));
      const doc = view.state.doc;
      const spots: number[] = [];
      for (let pos = 0; pos <= doc.content.size; pos += 1) if (doc.resolve(pos).parent.inlineContent) spots.push(pos);
      const range = () => { const [a, b] = [pick(spots), pick(spots)]; return a <= b ? [a, b] : [b, a]; };
      const [from, to] = range();
      const data = copyRange(view, from, to);
      const [start, end] = range();
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end)));
      try {
        paste(view, data);
        view.state.doc.check();
        expect(toggleHeadingLevelsValid(view.state.doc)).toBe(true);
        const saved = editor.getMarkdown();
        expect(saved).not.toMatch(/<\/summary>[^\n]/);
      } catch (error) {
        throw new Error(`case ${index}: copy ${from}-${to} of ${doc.toString()}, paste ${start}-${end}, ${data["text/html"]}: ${String(error)}`);
      }
    }
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
