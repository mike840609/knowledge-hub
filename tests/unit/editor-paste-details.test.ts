// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { Fragment, Slice, type Node as ProseNode, type ResolvedPos } from "@milkdown/kit/prose/model";
import { closeHistory, redo, undo } from "@milkdown/kit/prose/history";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { fixTables } from "@milkdown/kit/prose/tables";
import * as proseView from "@milkdown/kit/prose/view";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { asBodyBlocks, deleteSelectionInTitle, pasteAcrossToggleTitle, pasteBlocksIntoTitle, selectionCrossesToggleTitle, toggleCrossing, toggleHeadingLevelsValid } from "@/components/knowledge/editor/details-node";
import { toggleTitleDepth } from "@/components/knowledge/editor/details-toggle";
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

async function open(markdown = "", allowImage = false) {
  window.addEventListener("error", onError);
  const root = document.body.appendChild(document.createElement("div"));
  root.setAttribute("data-tab-stays", "");
  const slash = slashCommands();
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => allowImage,
    extraPlugins: slash.plugins, configure: slash.configure,
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return { editor, view };
}
/** ProseMirror's own clipboard parser (exported for tests, left out of its type declarations): the slice a paste is given. */
const parseFromClipboard = (proseView as unknown as { __parseFromClipboard: (view: EditorView, text: string, html: string | null, plainText: boolean, $context: ResolvedPos) => Slice | null }).__parseFromClipboard;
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
  expect(pasteReporting(view, data)).toEqual([]);
}
/** Dispatches a paste the way the browser does, and answers what the handlers threw. */
function pasteReporting(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => data[type] ?? "", files: [], types: Object.keys(data) } });
  const reported: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { reported.push(args[0]); };
  try { view.dom.dispatchEvent(event); } finally { console.error = original; }
  return [...reported, ...errors.splice(0)];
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
  doc.descendants(node => {
    if (node.type.name !== "details") return;
    let inline = false;
    node.firstChild!.descendants(child => { if (child.isInline) inline = true; });
    if (!inline) empty += 1;
  });
  return empty;
};
/** The clipboard HTML's toggles whose title is empty: an honest exception to decision 7's invariant. */
const clipboardEmptyTitles = (html: string) => {
  if (!html) return 0;
  const dom = new DOMParser().parseFromString(html, "text/html");
  let empty = 0;
  for (const details of Array.from(dom.querySelectorAll("details"))) {
    const summary = details.firstElementChild;
    if (!summary || summary.tagName !== "SUMMARY") continue;
    const hasText = (summary.textContent ?? "").trim().length > 0;
    const hasNode = summary.querySelector("img, a, span[data-kh-wiki-raw]") !== null;
    if (!hasText && !hasNode) empty += 1;
  }
  return empty;
};

describe("clipboardEmptyTitles", () => {
  it("does not count a summary that holds a wikilink with empty shown text, or an image", () => {
    const link = '<span data-kh-wiki-raw="Some Page"><a href="#"></a></span>';
    expect(clipboardEmptyTitles(`<details><summary>${link}</summary></details>`)).toBe(0);
    expect(clipboardEmptyTitles('<details><summary><img alt="x" src="/i.png"></summary></details>')).toBe(0);
    expect(clipboardEmptyTitles("<details><summary></summary></details>")).toBe(1);
    expect(clipboardEmptyTitles("<details><summary> </summary></details>")).toBe(1);
    expect(clipboardEmptyTitles("")).toBe(0);
  });
});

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

/** A document as JSON without heading ids, which are recomputed from the text and are harmless. */
const docShape = (doc: ProseNode) => JSON.parse(JSON.stringify(doc.toJSON(), (key, value) => (key === "id" ? undefined : value)));
const detailsCount = (doc: ProseNode) => { let found = 0; doc.descendants(node => { if (node.type.name === "details") found += 1; }); return found; };
/** The end position of the first `details` in `doc`. */
const detailsEnd = (doc: ProseNode) => {
  let end = -1;
  doc.descendants((node, pos) => { if (end < 0 && node.type.name === "details") end = pos + node.nodeSize; return end < 0; });
  if (end < 0) throw new Error("no toggle");
  return end;
};
/** The toggles of `doc` whose body holds only an empty paragraph. */
const emptyBodies = (doc: ProseNode) => {
  let empty = 0;
  doc.descendants(node => {
    if (node.type.name !== "details") return;
    const body = node.lastChild!;
    if (body.content.size === 2 && body.firstChild!.isTextblock && !body.firstChild!.content.size) empty += 1;
  });
  return empty;
};

// Gap 2 of the 2026-12-08 spec: a selection that starts in a title and reaches its toggle's end or past it
// used to leave an empty-title toggle ahead of the paste. The selection is replaced at the toggle's block
// boundary with the title prefix as its own block plus the pasted blocks, in one transaction (decision 6).
describe("pasting across a selection that starts in a toggle's title", () => {
  const outer = "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n\nAfter\n\n";
  const headingOuter = "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n\nAfter\n\n";
  const emptyToggle = (doc: ProseNode) => { let found = false; doc.descendants(node => { if (node.type.name === "details" && !node.firstChild!.textContent && !node.lastChild!.textContent) found = true; }); return found; };

  it("from the title's start to past the toggle: exactly the pasted toggle, no empty title or body, one undo and one redo", async () => {
    const { editor, view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "After")))));
    paste(view, TOGGLE_LIST);
    const pasted = view.state.doc;
    valid(view);
    expect(detailsCount(pasted)).toBe(1);
    expect(emptyTitles(pasted)).toBe(0);
    expect(emptyBodies(pasted)).toBe(0);
    expect(textblocks(pasted)).toEqual(["Title", "Inside"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(pasted));
  });

  it("from the middle of a toggle list's title: the prefix is its own paragraph ahead of the pasted toggle, in order, one undo", async () => {
    const { editor, view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "After")))));
    paste(view, TOGGLE_LIST);
    valid(view);
    expect(view.state.doc.firstChild!.type.name).toBe("paragraph");
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Ou", "Title", "Inside"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("from the middle of a toggle heading's title: the prefix is a heading of the same level ahead of the paste, one undo", async () => {
    const { view } = await open(headingOuter);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "After")))));
    paste(view, TOGGLE_LIST);
    valid(view);
    expect(view.state.doc.firstChild!.type.name).toBe("heading");
    expect(view.state.doc.firstChild!.attrs.level).toBe(2);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Ou", "Title", "Inside"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("ending at the toggle's end replaces it and leaves what follows", async () => {
    const { editor, view } = await open(outer);
    // A doc-level boundary is not a valid TextSelection endpoint: the selection a drag past the toggle's end makes
    // ends at the start of the following block, which is at or past the toggle's end.
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), startOf(view, "After"))));
    expect(view.state.selection.to).toBeGreaterThanOrEqual(detailsEnd(view.state.doc));
    paste(view, TOGGLE_LIST);
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Title", "Inside", "After"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("from the title's start to the end of the body's text is the whole toggle: it is replaced, not filled", async () => {
    const { view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "Body")))));
    expect(selectionCrossesToggleTitle(view.state)).toBe(true);
    paste(view, TOGGLE_LIST);
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Title", "Inside", "After"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("from the title's start into the middle of the body keeps the toggle: the head is the title, the body's rest follows the paste", async () => {
    const { view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "Body") - 2))));
    expect(selectionCrossesToggleTitle(view.state)).toBe(false);
    paste(view, { "text/html": "<p>A</p><p>B</p>", "text/plain": "A\n\nB" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["A", "B", "dy", "After"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("from mid-title to the end of the body's text: the prefix stays the title, the emptied body block gives way to the paste", async () => {
    const { view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "Body")))));
    paste(view, { "text/html": "<p>A</p><p>B</p>", "text/plain": "A\n\nB" });
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["OuA", "B", "After"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  // Re-review High: the whole-toggle rule took a selection of the title's text alone as the whole toggle when the
  // body held nothing inline (a new toggle's empty paragraph, a rule), so the paste deleted the toggle. A selection
  // that stays in the title is the title's (2026-12-08 spec, decision 6).
  describe.each([
    ["an empty body", "<details open>\n<summary>Old title</summary>\n\n</details>\n\nAfter\n"],
    ["a body of only a rule", "<details open>\n<summary>Old title</summary>\n\n---\n\n</details>\n\nAfter\n"],
    ["a toggle heading with an empty body", "<details open>\n<summary>\n\n## Old title\n\n</summary>\n\n</details>\n\nAfter\n"],
  ])("the whole title selected, %s", (_name, markdown) => {
    it.each([
      ["plain text", { "text/plain": "New title" }, "New title"],
      ["a paragraph", { "text/html": "<p>New</p>", "text/plain": "New" }, "New"],
      ["two paragraphs", { "text/html": "<p>New</p><p>Second</p>", "text/plain": "New\n\nSecond" }, "New"],
      ["an empty paragraph", { "text/html": "<p></p>", "text/plain": "" }, ""],
    ])("pasting %s replaces the title; the toggle stays", async (_what, data, title) => {
      const { editor, view } = await open(markdown);
      const original = view.state.doc;
      view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Old title"), endOf(view, "Old title")))));
      expect(toggleCrossing(view.state)).toBeNull();
      paste(view, data);
      valid(view);
      expect(detailsCount(view.state.doc)).toBe(1);
      expect(textblocks(view.state.doc)[0]).toBe(title);
      expect(textblocks(view.state.doc).at(-1)).toBe("After");
      const saved = editor.getMarkdown();
      expect(saved).toMatch(/<details/);
      expect((await open(saved)).editor.getMarkdown()).toBe(saved);
      expect(undo(view.state, view.dispatch)).toBe(true);
      expect(docShape(view.state.doc)).toEqual(docShape(original));
    });
  });

  it("the title and on into an empty body is the whole toggle: the paste replaces it", async () => {
    const { view } = await open("<details open>\n<summary>Old title</summary>\n\n</details>\n\nAfter\n");
    const bodyText = endOf(view, "Old title") + 3;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Old title"), bodyText)));
    expect(view.state.doc.resolve(bodyText).parent.type.name).toBe("paragraph");
    expect(toggleCrossing(view.state)).not.toBeNull();
    paste(view, { "text/html": "<p>New</p>", "text/plain": "New" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["New", "After"]);
  });

  // Re-review Low: a selection ending at the end of a body list item's text left that item as an empty bullet. The
  // emptied block goes with every wrapper that held only it (2026-12-08 spec, decision 2b).
  it.each([
    ["a list item", "- one\n- two", ["TiP1", "P2", "two", "After"], 1],
    ["a list's only item", "- one", ["TiP1", "P2", "After"], 0],
    ["a quote's only paragraph", "> one", ["TiP1", "P2", "After"], 0],
  ])("from mid-title to the end of %s in the body: the emptied block is removed", async (_name, body, expected, items) => {
    const { editor, view } = await open(`<details open>\n<summary>Title</summary>\n\n${body}\n\n</details>\n\nAfter\n`);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Title") + 2, endOf(view, "one")))));
    paste(view, { "text/html": "<p>P1</p><p>P2</p>", "text/plain": "P1\n\nP2" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(expected);
    expect(nodesNamed(view.state.doc, "list_item")).toBe(items);
    expect(editor.getMarkdown()).not.toContain("<br />");
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("an emptied list item that still holds a nested list stays, so the document stays valid", async () => {
    const { view } = await open("<details open>\n<summary>Title</summary>\n\n- one\n  - sub\n- two\n\n</details>\n");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Title") + 2, endOf(view, "one"))));
    paste(view, { "text/html": "<p>P1</p><p>P2</p>", "text/plain": "P1\n\nP2" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["TiP1", "P2", "", "sub", "two"]);
  });

  // Review L1: ProseMirror's deleteSelection joined the body's rest into the title (`Ou|ter` … `Bo|dy` became the
  // title `Oudy`), so the blocks pasted at the body's head came after `dy`, and a code block's rest put a newline in
  // the title. The deletion keeps the toggle and joins nothing into the title (2026-12-08 spec, decision 2b).
  it("from mid-title into the middle of the body keeps the selection's text order", async () => {
    const { view } = await open(outer);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "Body") - 2)));
    paste(view, { "text/html": "<p>A</p><ul><li><p>B</p></li></ul>", "text/plain": "A\n\nB" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["OuA", "B", "dy", "After"]);
  });

  it("a single paragraph over mid-title into the body runs into the title and leaves the body's rest as its own block", async () => {
    const { view } = await open(outer);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "Body") - 2)));
    paste(view, { "text/html": "<p>Tail para</p>", "text/plain": "Tail para" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(["OuTail para", "dy", "After"]);
  });

  it("into a code block in the body: no line of the code's rest reaches the title", async () => {
    const { editor, view } = await open("<details>\n<summary>Outer</summary>\n\n```\nl1\nl2\nl3\n```\n\n</details>\n\nAfter\n\n");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, startOf(view, "l1\nl2\nl3") + 4)));
    paste(view, { "text/html": "<p>X</p>", "text/plain": "X" });
    valid(view);
    const title = togglesTitled(view.state.doc, "OuX");
    expect(title).toHaveLength(1);
    expect(title[0].lastChild!.firstChild!.type.name).toBe("code_block");
    expect(title[0].lastChild!.firstChild!.textContent).toBe("2\nl3");
    expect(editor.getMarkdown()).toContain("<summary>OuX</summary>");
  });

  // Review M2: the open context a copy carries is resolved as for a toggle's body (decision 6, step 4): a list or a
  // quote copied from inside stays one, a copy from inside a table is its cells' text; the prefix and the suffix stay
  // blocks of their own, and nothing is lost.
  const sources = "- li1\n- li2\n\n> q1\n>\n> q2\n\n| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |\n\nTail\n\n";
  const crossingCases: [string, (view: EditorView) => [number, number], string[], string | null][] = [
    ["from inside a list: a list of the copied items", view => [startOf(view, "li1") + 1, startOf(view, "li2") + 2], ["i1", "li"], "bullet_list"],
    ["from inside a quote: a quote of the copied paragraphs", view => [startOf(view, "q1") + 1, startOf(view, "q2") + 1], ["1", "q"], "blockquote"],
    ["from inside one table cell: a paragraph of the cell's text", view => [startOf(view, "c1"), endOf(view, "c1")], ["c1"], null],
    ["from a cell past the table: a paragraph of each cell's text, then the next block's", view => [startOf(view, "c1") + 1, startOf(view, "Tail") + 2], ["1", "c2", "d1", "d2", "Ta"], null],
  ];
  it.each(crossingCases)("an open copy %s, between the prefix and the suffix, one undo", async (_what, range, pasted, kind) => {
    const { editor, view } = await open(`${sources}${outer}`);
    const [from, to] = range(view);
    const data = copyRange(view, from, to);
    const original = view.state.doc;
    const blocks = original.childCount;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 2, endOf(view, "After") - 2))));
    paste(view, data);
    valid(view);
    const doc = view.state.doc;
    expect(detailsCount(doc)).toBe(0);
    expect(emptyTitles(doc)).toBe(0);
    // The source blocks are untouched; the toggle and "After" are replaced by the prefix, the paste, the suffix.
    const added: ProseNode[] = [];
    for (let index = blocks - 2; index < doc.childCount; index += 1) added.push(doc.child(index));
    expect(added[0].textContent).toBe("Ou");
    expect(added[added.length - 1].textContent).toBe("er");
    const middle = added.slice(1, -1);
    expect(middle.flatMap(node => (node.isTextblock ? [node.textContent] : textblocks(node)))).toEqual(pasted);
    if (kind) expect(middle.map(node => node.type.name)).toEqual([kind]);
    else expect(middle.every(node => node.type.name === "paragraph")).toBe(true);
    expect(nodesNamed(doc, "table")).toBe(1);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("a copy from inside a toggle's body adds no empty-title, empty-body toggle", async () => {
    const source = `<details open>\n<summary>Src</summary>\n\nCopied\n\n</details>\n\n${outer}`;
    const { view } = await open(source);
    const data = copyRange(view, startOf(view, "Copied"), endOf(view, "Copied"));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "After"))));
    const before = occurrences(view.state.doc, "Copied");
    paste(view, data);
    valid(view);
    expect(occurrences(view.state.doc, "Copied")).toBe(before + 1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(emptyToggle(view.state.doc)).toBe(false);
  });

  it("an HTML table over the selection replaces the toggle with the table, no empty title, one undo", async () => {
    const { view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "After")))));
    paste(view, { "text/html": "<table><tr><th>h</th></tr><tr><td>x</td></tr></table>", "text/plain": "h\tx" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["h", "x"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("an empty slice deletes the selection only, in one undo step", async () => {
    const { view } = await open(outer);
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer"), endOf(view, "After")))));
    expect(pasteAcrossToggleTitle(view, new Slice(Fragment.empty, 0, 0))).toBe(true);
    valid(view);
    expect(view.state.doc.textContent).toBe("");
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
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

// A copy cut inside a table's header row ends in a table with no row after it, which the schema requires. The slice
// closes at the toggle that holds it, so the table was pasted as it was (`doc.check()` threw), into a paragraph or a
// toggle's title alike; `tr.insert` into a title's body does not fill it either.
describe.each(["list", "heading"] as const)("pasting a copy that ends inside a table's header row, out of a %s toggle", kind => {
  const source = toggleMarkdown(kind, "Title", "| H1 | H2 |\n|---|---|\n| a | b |", true);
  it.each(PLACES)("into %s the document stays valid and the table has its row", async (_where, dest, caret) => {
    const { editor, view } = await open(`${source}${dest}`);
    const data = copyRange(view, startOf(view, "Title") + 2, endOf(view, "H1") - 1);
    caretAt(view, caret(view));
    paste(view, data);
    valid(view);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

/** How many nodes named `name` the document holds. */
const nodesNamed = (doc: ProseNode, name: string) => {
  let count = 0;
  doc.descendants(node => { if (node.type.name === name) count += 1; });
  return count;
};

// A copy that starts at the title of a toggle inside a list item ends in the middle of its body, so it is open through
// `bullet_list > list_item` with a toggle as the item's first block. The slice is closed at that toggle, and the title
// path found no textblock to take from it: the item, with no paragraph, was inserted as it stood
// (`doc.check()` threw "Invalid content for node list_item"; the Markdown written from it, `- <details>…`, read back
// with an extra empty paragraph). Where there is nothing to take, ProseMirror's own paste fits it, as on `main`
// (toggle heading spec, Follow-up fixes 4, "A paste open through a block with no text to take").
describe.each(["list", "heading"] as const)("pasting a copy that starts at a toggle in a list item, into a %s toggle", kind => {
  const source = "- Item\n\n  <details open>\n  <summary>Inner</summary>\n\n  Body\n\n  </details>\n\n";
  const dests: [string, string, (view: EditorView) => number][] = [
    ["a toggle's title", toggleMarkdown(kind, "Dest", "x", true), view => endOf(view, "Dest")],
    ["a toggle's body", toggleMarkdown(kind, "Dest", "x", true), view => endOf(view, "x")],
    ["the end of a paragraph", "Dest\n", view => endOf(view, "Dest")],
    ["the middle of a paragraph", "Dest\n", view => endOf(view, "Dest") - 2],
  ];
  it.each(dests)("into %s the document stays valid, loses nothing and reads back the same", async (where, dest, caret) => {
    const { editor, view } = await open(source + dest);
    const data = copyRange(view, startOf(view, "Inner"), startOf(view, "Body") + 2);
    caretAt(view, caret(view));
    const before = view.state.doc;
    paste(view, data);
    valid(view);
    const after = view.state.doc;
    expect(occurrences(after, "Inner")).toBe(occurrences(before, "Inner") + 1);
    expect(occurrences(after, "Bo")).toBe(occurrences(before, "Bo") + 1);
    if (where === "a toggle's title") {
      // The point of cutNestedToggleTitle: the copied toggle's title text joins the destination title and
      // its body tops the destination body, instead of the whole toggle landing in the body.
      expect(togglesTitled(after, "DestInner")).toHaveLength(1);
      const destination = togglesTitled(after, "DestInner")[0];
      const bodyTexts: string[] = [];
      destination.lastChild!.forEach(node => bodyTexts.push(node.textContent));
      expect(bodyTexts.slice(0, 2)).toEqual(["Bo", "x"]);
    }
    const saved = editor.getMarkdown();
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    valid(again.view);
    expect(textblocks(again.view.state.doc)).toEqual(textblocks(after));
  });
});

// A list-item copy that extends past the toggle to the next item drops the list wrapper: the toggle's title
// text joins the destination title and its body tops the destination body, but the following item is lifted
// to a paragraph (asBodyBlocks). The text is kept and the document round-trips; the structure loss is pinned
// here so a future change that keeps the list is visible.
describe("pasting a copy from a toggle in a list item through the next item", () => {
  it("keeps the toggle title, its body and the next item's text, as a paragraph", async () => {
    const source = "- Item\n\n  <details open>\n  <summary>Inner</summary>\n\n  Body\n\n  </details>\n\n- Next\n\n";
    const dest = toggleMarkdown("list", "Dest", "x", true);
    const { editor, view } = await open(source + dest);
    const data = copyRange(view, startOf(view, "Inner"), endOf(view, "Next"));
    caretAt(view, endOf(view, "Dest"));
    paste(view, data);
    valid(view);
    expect(togglesTitled(view.state.doc, "DestInner")).toHaveLength(1);
    const destination = togglesTitled(view.state.doc, "DestInner")[0];
    const bodyTexts: string[] = [];
    destination.lastChild!.forEach(node => bodyTexts.push(node.textContent));
    expect(bodyTexts).toEqual(["Body", "Next", "x"]);
    expect(destination.lastChild!.child(1).type.name).toBe("paragraph");
    const saved = editor.getMarkdown();
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(textblocks(view.state.doc));
  });
});

/** The texts of the blocks of the body of the first toggle titled `title`. */
const bodyOf = (doc: ProseNode, title: string) => {
  const texts: string[] = [];
  togglesTitled(doc, title)[0].lastChild!.forEach(node => texts.push(node.textContent));
  return texts;
};

// A copy that begins inside a table is flattened to its cells' text (2026-12-08 spec, decision 2c): the editor's own
// copy of one cell's text comes back re-wrapped in `table > table_row > table_cell`, which has no header row and
// cannot be completed, so it was swallowed in a title (review H1); a copy from a cell onward is the first cell's text
// in the title and every other cell's text, then what followed the table, at the body's head (review M1).
describe.each(["list", "heading"] as const)("pasting a copy that begins inside a table into a %s toggle's title", kind => {
  const table = "| a | b |\n|---|---|\n| c1 | c2 |\n| d1 | d2 |\n\nTail\n\n";

  it("from inside one cell: the cell's text runs into the title, nothing is swallowed and no table is pasted", async () => {
    const { editor, view } = await open(`${table}${toggleMarkdown(kind, "Dest", "x", true)}`);
    const data = copyRange(view, startOf(view, "c1"), endOf(view, "c1"));
    expect(data["text/html"]).toContain("table_cell");
    caretAt(view, endOf(view, "Dest"));
    const tables = nodesNamed(view.state.doc, "table");
    paste(view, data);
    valid(view);
    expect(togglesTitled(view.state.doc, "Destc1")).toHaveLength(1);
    expect(bodyOf(view.state.doc, "Destc1")).toEqual(["x"]);
    expect(nodesNamed(view.state.doc, "table")).toBe(tables);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("from part of one cell: only the copied characters run in", async () => {
    const { view } = await open(`${table}${toggleMarkdown(kind, "Dest", "x", true)}`);
    const data = copyRange(view, startOf(view, "d2") + 1, endOf(view, "d2"));
    caretAt(view, endOf(view, "Dest") - 2);
    paste(view, data);
    valid(view);
    expect(togglesTitled(view.state.doc, "De2st")).toHaveLength(1);
  });

  it("from a cell through the next row and past the table: every cell's text in order, as paragraphs, nothing lost", async () => {
    const { editor, view } = await open(`${table}${toggleMarkdown(kind, "Dest", "x", true)}`);
    const data = copyRange(view, startOf(view, "c1") + 1, startOf(view, "Tail") + 2);
    caretAt(view, endOf(view, "Dest"));
    const tables = nodesNamed(view.state.doc, "table");
    paste(view, data);
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(togglesTitled(view.state.doc, "Dest1")).toHaveLength(1);
    expect(bodyOf(view.state.doc, "Dest1")).toEqual(["c2", "d1", "d2", "Ta", "x"]);
    expect(nodesNamed(view.state.doc, "table")).toBe(tables);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

// A closed single paragraph is inline content for a title like an open one (2026-12-08 spec, decision 2a; review
// H1): ProseMirror placed it as a block, splitting the toggle and leaving an empty-title toggle after it.
describe.each([
  ["a toggle list", "list"],
  ["a toggle heading", "heading"],
] as const)("pasting a closed single paragraph into %s's title", (_name, kind) => {
  it("runs in at the caret, in one toggle, with no empty title", async () => {
    const { editor, view } = await open(toggleMarkdown(kind, "Outer", "Body", true));
    const original = view.state.doc;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Outer") - 2))));
    paste(view, { "text/html": '<p data-pm-slice="0 0 []">Closed <strong>b</strong></p>', "text/plain": "Closed b" });
    valid(view);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["OutClosed ber", "Body"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(docShape(view.state.doc)).toEqual(docShape(original));
  });

  it("over a selection inside the title replaces it", async () => {
    const { view } = await open(toggleMarkdown(kind, "Outer", "Body", true));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, "Outer") + 1, endOf(view, "Outer") - 1)));
    paste(view, { "text/html": '<p data-pm-slice="0 0 []">X</p>', "text/plain": "X" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["OXr", "Body"]);
  });
});

// The swallow net for a shape a real copy does not produce (revised spec, Out of scope): fillClosedEnds
// can only append, so a headerless table cannot be completed; both builds fail doc.check() and nothing is
// dispatched. The paste is still owned (true) so ProseMirror's own paste cannot split the toggle.
describe("a constructed headerless table into a toggle's title", () => {
  it("is owned and swallowed: the document is unchanged and nothing is dispatched", async () => {
    const { view } = await open("<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n");
    const { schema } = view.state;
    const { table, table_row, table_cell, paragraph } = schema.nodes;
    const cell = (text: string) => table_cell.create(null, paragraph.create(null, schema.text(text)));
    const row = table_row.create(null, [cell("c1"), cell("c2")]);
    const headerless = table.create(null, [row, row]);
    // The schema wants a table_header_row before any table_row.
    expect(() => headerless.check()).toThrow();
    caretAt(view, endOf(view, "Outer"));
    const before = view.state.doc;
    const dispatch = vi.spyOn(view, "dispatch");
    expect(pasteBlocksIntoTitle(view, new Slice(Fragment.from(headerless), 0, 0))).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
    expect(view.state.doc.eq(before)).toBe(true);
    dispatch.mockRestore();
  });
});

// A title that holds only a wikilink or an image has no text: `textContent` called it empty, and the rule that turns
// the end of a copy at the start of a title into an empty paragraph took it away. The link is an edge in the link
// index, so the paste lost it. A title is empty only when it holds no inline content at all.
describe("pasting a copy that ends in a toggle heading's title holding a link or an image", () => {
  const doc = (title: string) => `Alpha\n\n<details open>\n<summary>\n\n## ${title}\n\n</summary>\n\nBody\n\n</details>\n\nOmega\n`;
  const copyThrough = (view: EditorView, name: "wiki_link" | "image") => {
    let end = -1;
    view.state.doc.descendants((node, pos) => { if (end < 0 && node.type.name === name) end = pos + node.nodeSize; return end < 0; });
    return copyRange(view, 1, end);
  };
  const PG1 = [{ kind: "WIKI", target: "Pg1" }];

  it.each([
    ["only a wikilink", "[[Pg1]]", "Omega"],
    ["only a wikilink", "[[Pg1]]", "Alpha"],
    ["a wikilink then text", "[[Pg1]] tail", "Omega"],
    ["a wikilink then text", "[[Pg1]] tail", "Alpha"],
  ])("a title holding %s (%s), cut just after the link, keeps the link when pasted at the end of %s", async (_what, title, where) => {
    const { editor, view } = await open(doc(title));
    const data = copyThrough(view, "wiki_link");
    expect(links(editor.getMarkdown())).toEqual(PG1);
    caretAt(view, endOf(view, where));
    paste(view, data);
    valid(view);
    expect(nodesNamed(view.state.doc, "wiki_link")).toBe(2);
    const saved = editor.getMarkdown();
    expect(links(saved)).toEqual([...PG1, ...PG1]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(links(again.editor.getMarkdown())).toEqual([...PG1, ...PG1]);
  });

  it("a title holding only an image keeps the image", async () => {
    const { editor, view } = await open(doc("![alt](/i.png)"), true);
    const data = copyThrough(view, "image");
    caretAt(view, endOf(view, "Omega"));
    paste(view, data);
    valid(view);
    expect(nodesNamed(view.state.doc, "image")).toBe(2);
    const saved = editor.getMarkdown();
    expect(saved.match(/!\[alt\]\(\/i\.png/g)).toHaveLength(2);
    const again = await open(saved, true);
    expect(again.editor.getMarkdown()).toBe(saved);
  });

  it("a title holding nothing is still the end of the copy: no toggle is pasted", async () => {
    const { view } = await open(doc("Ti"));
    const data = copyRange(view, 1, startOf(view, "Ti"));
    caretAt(view, endOf(view, "Omega"));
    paste(view, data);
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Alpha", "Ti", "Body", "OmegaAlpha", ""]);
  });
});

// A paste over a selection that reaches into a toggle heading's title takes the title away, and the plugin appends the
// transaction that puts it back. A plugin is not offered its own appended transaction, so the one that makes the item a
// paste put a toggle into loose never ran after it: the item was written tight, the toggle's `<details>` lines as one HTML
// block, and the `[[…]]` in it were no edges of the link index (found by a random run: a toggle heading's copy, pasted as
// HTML from outside the editor over a range from a list item in a quote into a toggle heading in the next list).
describe("pasting a toggle into a list item over a selection that takes a toggle heading's title", () => {
  const source = "---\n\n> [[Lk2|al]] W1y\n>\n> - W2y\n\n- W3y\n\n  <details open>\n  <summary>\n\n  # W4y\n\n  </summary>\n\n  1. W5y\n  2. W6y *em*\n\n  > W7y [[Lk1]]\n  >\n  > - W8y *em*\n\n  </details>\n\n<details open>\n<summary>W9y</summary>\n\n<details>\n<summary>W10y </summary>\n\n1. W11y\n2. W12y\n\n</details>\n\n</details>\n\nW13y\n";
  it("makes the item loose and keeps every link an edge", async () => {
    const { editor, view } = await open(source);
    // From the second character of W4y's title to the end of W10y's: the copy ends in a toggle with no body.
    const data = copyRange(view, 31, 93);
    // As from outside the editor: HTML with no slice marker, so the editor's own parsing of it is not used.
    data["text/html"] = data["text/html"].replace(/ data-pm-slice="[^"]*"/, "");
    // Over a range from W2y, in the quote, into W4y's title.
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 15, 56)));
    paste(view, data);
    valid(view);
    expect(toggleHeadingLevelsValid(view.state.doc)).toBe(true);
    const saved = editor.getMarkdown();
    expect(links(saved)).toHaveLength(nodesNamed(view.state.doc, "wiki_link"));
    expect(saved).not.toMatch(/^> {3}<details open>\n> {3}<summary>\n> {3}#/m);
  });
});

// Gap 1 of the 2026-12-08 spec: a paste with no toggle into a toggle's title that holds blocks after
// its first text split the toggle. The first textblock becomes the title's text and the rest goes to
// the top of the body, in one toggle.
describe.each([
  ["a toggle list", "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n"],
  ["a toggle heading", "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n"],
])("pasting blocks with no toggle into %s's title", (_name, outer) => {
  it("two paragraphs: the first joins the title, the second goes to the top of the body", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>A</p><p>B</p>", "text/plain": "A\n\nB" });
    const doc = view.state.doc;
    expect(() => doc.check()).not.toThrow();
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(textblocks(doc)).toEqual(["OuterA", "B", "Body"]);
    const saved = editor.getMarkdown();
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(["OuterA", "B", "Body"]);
  });

  it.each([
    ["a heading then a paragraph", "<h3>Hd</h3><p>P</p>", ["OuterHd", "P", "Body"]],
    ["a bullet list", "<ul><li>a</li><li>b</li></ul>", ["Outera", "b", "Body"]],
    ["an ordered list", "<ol><li>a</li><li>b</li></ol>", ["Outera", "b", "Body"]],
    ["a task list", `<ul><li><input type="checkbox"><p>a</p></li><li><input type="checkbox" checked><p>b</p></li></ul>`, ["Outera", "b", "Body"]],
    ["a quote then a paragraph", "<blockquote><p>q</p></blockquote><p>P</p>", ["Outerq", "P", "Body"]],
    ["a nested list", "<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>", ["Outera", "b", "Body"]],
    ["a code block with a newline then a paragraph", "<pre><code>l1\nl2</code></pre><p>P</p>", ["Outerl1 l2", "P", "Body"]],
    ["a paragraph with a hard break then a paragraph", "<p>l1<br>l2</p><p>P</p>", ["Outerl1 l2", "P", "Body"]],
    ["several blocks", "<p>A</p><h2>H</h2><p>C</p>", ["OuterA", "H", "C", "Body"]],
    ["a table first", "<table><tr><th>h</th></tr><tr><td>x</td></tr></table><p>P</p>", ["Outer", "h", "x", "P", "Body"]],
  ])("%s puts one textblock in the title and the rest at the body's head", async (_what, html, texts) => {
    const { editor, view } = await open(outer);
    const before = editor.getMarkdown();
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": html, "text/plain": "x" });
    const doc = view.state.doc;
    expect(() => doc.check()).not.toThrow();
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(textblocks(doc)).toEqual(texts);
    const saved = editor.getMarkdown();
    expect(saved).not.toBe(before);
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(texts);
  });

  it("a selection inside the title is replaced by the head, the remainder goes to the body's head", async () => {
    const { editor, view } = await open(outer);
    const start = startOf(view, "Outer");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + 2, start + 4)));
    paste(view, { "text/html": "<p>A</p><p>B</p>", "text/plain": "A\n\nB" });
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["OuAr", "B", "Body"]);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it.each([
    ["a heading", "<h3>Hd</h3>", ["OuterHd", "Body"]],
    ["a list", "<ul><li>a</li></ul>", ["Outera", "Body"]],
    ["a quote", "<blockquote><p>q</p></blockquote>", ["Outerq", "Body"]],
    ["a code block", "<pre><code>c1\nc2</code></pre>", ["Outerc1 c2", "Body"]],
  ])("a single %s with nothing after it becomes the title's text", async (_what, html, texts) => {
    const { editor, view } = await open(outer);
    const before = editor.getMarkdown();
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": html, "text/plain": "x" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(texts);
    expect(editor.getMarkdown()).not.toBe(before);
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("a single paragraph still runs into the title", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>x</p>", "text/plain": "x" });
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "Body"]);
  });

  it("a single paragraph with a hard break runs into the title as a space", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>l1<br>l2</p>", "text/plain": "l1\nl2" });
    const doc = view.state.doc;
    valid(view);
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(textblocks(doc)).toEqual(["Outerl1 l2", "Body"]);
    const saved = editor.getMarkdown();
    expect(saved).not.toContain("<br>");
    expect(saved).not.toContain("<br />");
    const again = await open(saved);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(["Outerl1 l2", "Body"]);
  });

  it("a single paragraph holding an image writes its alt text into the title", async () => {
    const { editor, view } = await open(outer, true);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": '<p><img alt="alt" src="/i.png"></p>', "text/plain": "" });
    const doc = view.state.doc;
    valid(view);
    expect(doc.childCount).toBe(1);
    expect(emptyTitles(doc)).toBe(0);
    expect(textblocks(doc)).toEqual(["Outeralt", "Body"]);
    expect(nodesNamed(doc, "image")).toBe(0);
    const saved = editor.getMarkdown();
    expect(saved).not.toContain("![alt]");
    const again = await open(saved, true);
    expect(again.editor.getMarkdown()).toBe(saved);
    expect(textblocks(again.view.state.doc)).toEqual(["Outeralt", "Body"]);
  });

  // Documented swallow (spec Out of scope): an image is its alt text in a title, and keeping the image node
  // is not taken, so an image with no alt has nothing to write. The document is unchanged, not split.
  it("a single image with no alt writes nothing and is swallowed", async () => {
    const { editor, view } = await open(outer, true);
    const before = editor.getMarkdown();
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": '<p><img src="/i.png"></p>', "text/plain": "" });
    valid(view);
    expect(editor.getMarkdown()).toBe(before);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body"]);
    expect(nodesNamed(view.state.doc, "image")).toBe(0);
  });

  it("a single empty paragraph changes nothing", async () => {
    const { editor, view } = await open(outer);
    const before = editor.getMarkdown();
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p></p>", "text/plain": "" });
    valid(view);
    expect(editor.getMarkdown()).toBe(before);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body"]);
  });

  it("a single table goes whole to the body and the title is unchanged", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<table><tr><th>h</th></tr><tr><td>x</td></tr></table>", "text/plain": "h\tx" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "h", "x", "Body"]);
  });

  it("a quote holding a toggle keeps the quote and the toggle whole at the body's head", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": `<blockquote>${TOGGLE_LIST["text/html"]}</blockquote>`, "text/plain": "Title\n\nInside" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Title", "Inside", "Body"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(nodesNamed(view.state.doc, "blockquote")).toBe(1);
    expect(detailsCount(view.state.doc)).toBe(2);
  });

  it("a table cut to its header row after a text head goes to the body completed", async () => {
    const source = `Head\n\n<details open>\n<summary>Src</summary>\n\n| H1 | H2 |\n|---|---|\n| a | b |\n\n</details>\n\n${outer}`;
    const { editor, view } = await open(source);
    const data = copyRange(view, 1, endOf(view, "H1") - 1);
    caretAt(view, endOf(view, "Outer"));
    paste(view, data);
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    const rows: number[] = [];
    view.state.doc.descendants(node => { if (node.type.name === "table") rows.push(node.childCount); });
    expect(rows).toContain(2);
    expect(textblocks(view.state.doc)).toContain("OuterHead");
    expect(textblocks(view.state.doc)).toEqual(expect.arrayContaining(["H1", "H2"]));
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });
});

describe.each([
  ["a toggle heading", "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n"],
  ["a toggle list", "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n"],
])("a first textblock holding a wikilink, pasted into %s's title", (name, outer) => {
  it("keeps the link an edge and the title text with the rest at the body's head", async () => {
    const heading = name === "a toggle heading";
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>A [[Page]] <strong>B</strong></p><p>P</p>", "text/plain": "A [[Page]] B\n\nP" });
    valid(view);
    expect(emptyTitles(view.state.doc)).toBe(0);
    const texts = textblocks(view.state.doc).map(text => text.replace(/\s+/g, " ").trim());
    expect(texts).toEqual(heading ? ["OuterA B", "P", "Body"] : ["Outer", "A B", "P", "Body"]);
    expect(nodesNamed(view.state.doc, "wiki_link")).toBe(1);
    const saved = editor.getMarkdown();
    expect(links(saved)).toEqual(PAGE);
    expect(links((await open(saved)).editor.getMarkdown())).toEqual(PAGE);
  });
});

// A toggle list's title is `text*`: a paragraph holding a wikilink cannot run into it (decision 4).
describe("pasting a single paragraph holding a wikilink into a toggle list's title", () => {
  it("goes to the body as a paragraph, link intact, and the title is unchanged", async () => {
    const { editor, view } = await open("<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n");
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>See [[Page]]</p>", "text/plain": "See [[Page]]" });
    valid(view);
    expect(textblocks(view.state.doc).map(text => text.replace(/\s+/g, " ").trim())).toEqual(["Outer", "See", "Body"]);
    expect(nodesNamed(view.state.doc, "wiki_link")).toBe(1);
    const saved = editor.getMarkdown();
    expect(links(saved)).toEqual(PAGE);
    expect(links((await open(saved)).editor.getMarkdown())).toEqual(PAGE);
  });
});

// A paste into a toggle's title now goes through the same fitter whether or not it holds a toggle
// (2026-12-08 spec). Plain text is still Markdown, parsed by `markdownPaste` before the fitter; HTML is
// ProseMirror's own parse. The two expectations below were superseded by that spec.
describe.each([
  ["a toggle list", "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n"],
  ["a toggle heading", "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n"],
])("pasting with no toggle into %s's title", (_name, outer) => {
  it("a table with only a header row changes nothing instead of splitting the toggle", async () => {
    const { editor, view } = await open(outer);
    const before = editor.getMarkdown();
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<table><tr><th>h</th></tr></table>", "text/plain": "h" });
    valid(view);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body"]);
    expect(editor.getMarkdown()).toBe(before);
  });

  it("plain text that is Markdown is parsed, not written into the title as text", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "- x\n- y" });
    valid(view);
    // The list is parsed before the title fitter sees it: `x` joins the title, `y` stays a list at the body's
    // head, and the withdrawn `- x`/`- y` written as title text cannot occur (2026-12-08 spec, decision 1).
    expect(view.state.doc.toString()).toContain('bullet_list(list_item(paragraph("y")))');
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "y", "Body"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc).join("|")).not.toContain("- x");
  });

  it("a single paragraph still runs into the title", async () => {
    const { view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/html": "<p>x</p>", "text/plain": "x" });
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "Body"]);
  });
});

// A seeded run of copy and paste between random places of random toggle documents (2026-12-08 spec, "Tests"): whatever
// is copied from where — tables (in a cell, across rows, past them), code blocks, lists, quotes, toggles — closed or
// open, or plain text with or without a trailing newline, and pasted over what, the document holds only what the
// schema allows and every change undoes and redoes in one step. A paste whose selection starts in a title (routed)
// leaves no more empty-title toggles than its deletion, keeps every wikilink and every character it pasted and did
// not select, in the order pasted, and is never swallowed when it carries text.
describe("copy and paste over random toggle documents", () => {
  const mulberry = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** The non-whitespace characters of `text`, sorted, so two texts with the same characters compare equal. */
  const chars = (text: string) => [...text.replace(/\s+/g, "")].sort().join("");
  /** Whether the characters of `part` (whitespace aside) appear in `whole` in their order. */
  const inOrder = (part: string, whole: string) => {
    const want = part.replace(/\s+/g, "");
    let at = 0;
    for (const char of whole.replace(/\s+/g, "")) if (char === want[at]) at += 1;
    return at === want.length;
  };
  const textOf = (doc: ProseNode, from = 0, to = doc.content.size) => doc.textBetween(from, to, "\n");
  const wikiLinks = (node: ProseNode | Fragment) => {
    const raws: string[] = [];
    node.descendants(child => { if (child.type.name === "wiki_link") raws.push(String(child.attrs.raw)); });
    return raws.sort();
  };

  it.each([20261205, 4242, 777])("keeps the schema, one-step undo, every wikilink and every character, and never swallows a routed paste (seed %i, 250 cases)", async (seed) => {
    const { editor, view } = await open("x\n");
    const { schema } = view.state;
    const { paragraph, heading, bullet_list, list_item, blockquote, code_block, table, table_header_row, table_row, table_header, table_cell, details, details_summary, details_heading, details_body, wiki_link, hr } = schema.nodes;
    const random = mulberry(seed);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const words = ["Ab", "Cd", "Efg", "H", "Ij k", "Lmn"];
    const phrase = () => `${pick(words)}${random() < 0.5 ? ` ${pick(words)}` : ""}`;
    const text = () => schema.text(phrase());
    /** Inline content for a textblock that may hold a wikilink. */
    const inline = () => (random() < 0.2 ? [text(), wiki_link.create({ raw: `[[${pick(words)}]]` }), text()] : [text()]);
    const cell = (type: typeof table_cell) => type.create(null, paragraph.create(null, text()));
    const block = (depth: number): ProseNode => {
      const kind = random() * (depth > 1 ? 6 : 9);
      if (kind < 2) return paragraph.create(null, inline());
      if (kind < 3) return heading.create({ level: 1 + Math.floor(random() * 3) }, inline());
      if (kind < 4) return bullet_list.create(null, [list_item.create(null, paragraph.create(null, text())), list_item.create(null, paragraph.create(null, text()))]);
      if (kind < 5) return blockquote.create(null, [paragraph.create(null, text()), paragraph.create(null, text())]);
      if (kind < 5.5) return code_block.create(null, schema.text(`${phrase()}\n${phrase()}`));
      if (kind < 6) {
        const rows = Array.from({ length: 1 + Math.floor(random() * 2) }, () => table_row.create(null, [cell(table_cell), cell(table_cell)]));
        return table.create(null, [table_header_row.create(null, [cell(table_header), cell(table_header)]), ...rows]);
      }
      const title = random() < 0.5 ? details_summary.create(null, text()) : details_heading.create(null, heading.create({ level: 1 + Math.floor(random() * 3) }, inline()));
      // A body with nothing inline (a new toggle's empty paragraph, or only a rule) as often as one in four: the
      // whole-toggle rule must not take a selection of its title alone as the whole toggle (re-review High).
      const body = random() < 0.25
        ? [random() < 0.5 ? paragraph.create() : hr.create()]
        : Array.from({ length: 1 + Math.floor(random() * 2) }, () => block(depth + 1));
      return details.create({ open: random() < 0.5 }, [title, details_body.create(null, body)]);
    };
    const started = Date.now();
    const routedBy: Record<string, number> = { copy: 0, closed: 0, text: 0, "text-newline": 0 };
    let crossings = 0;
    let wholeTitles = 0;
    const cases = 250;
    for (let index = 0; index < cases; index += 1) {
      const content = Fragment.fromArray(Array.from({ length: 2 + Math.floor(random() * 3) }, () => block(0)));
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, content));
      const doc = view.state.doc;
      const shape = docShape(doc);
      const spots: number[] = [];
      for (let pos = 0; pos <= doc.content.size; pos += 1) if (doc.resolve(pos).parent.inlineContent) spots.push(pos);
      const range = () => { const [a, b] = [pick(spots), pick(spots)]; return a <= b ? [a, b] : [b, a]; };
      // The clipboard: the editor's copy, the same copy closed, or plain text with or without a trailing newline.
      const way = pick(["copy", "copy", "closed", "text", "text-newline"] as const);
      let data: Record<string, string>;
      let pastedText: string;
      let pastedLinks: string[];
      if (way === "copy" || way === "closed") {
        const [from, to] = range();
        data = copyRange(view, from, to);
        if (way === "closed" && data["text/html"]) data["text/html"] = data["text/html"].replace(/data-pm-slice="[^"]*"/, 'data-pm-slice="0 0 []"');
        pastedText = "";
        pastedLinks = [];
      } else {
        const lines = Array.from({ length: 1 + Math.floor(random() * 3) }, phrase);
        pastedText = lines.join("\n");
        data = { "text/plain": `${pastedText}${way === "text-newline" ? "\n" : ""}` };
        pastedLinks = [];
      }
      // Paste targets are outside tables: a paste into a cell with no toggle is the table's own (and ProseMirror's
      // known errors there are not this spec's); copies still come from anywhere, tables included.
      const outsideTables = spots.filter(pos => { const $pos = doc.resolve(pos); for (let d = $pos.depth; d > 0; d -= 1) if ($pos.node(d).type.name === "table") return false; return true; });
      if (!outsideTables.length) continue;
      // A title's whole text, as often as one in five where a toggle has one: the selection a double-click or a
      // drag over the title makes, which must replace the title and keep the toggle.
      const titles: [number, number][] = [];
      doc.descendants((node, pos) => {
        if (node.type.name === "details_summary" && node.content.size) titles.push([pos + 1, pos + 1 + node.content.size]);
        if (node.type.name === "details_heading" && node.firstChild!.content.size) titles.push([pos + 2, pos + 2 + node.firstChild!.content.size]);
        return !node.isTextblock;
      });
      const wholeTitle = titles.length > 0 && random() < 0.2;
      const [start, end] = wholeTitle
        ? pick(titles)
        : (() => { const [a, b] = [pick(outsideTables), pick(outsideTables)]; return a <= b ? [a, b] : [b, a]; })();
      if (wholeTitle) wholeTitles += 1;
      view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end))));
      const state = view.state;
      // What a copy pastes is the slice ProseMirror's clipboard parser makes of it at this place (the copy is what the
      // editor wrote, which the table plugin's selection handling can make narrower than the range, and a closed
      // copy of a partial table can parse to less): that slice is what the toggle paths are given.
      if (data["text/html"]) {
        const held = parseFromClipboard(view, data["text/plain"] ?? "", data["text/html"], false, state.selection.$from);
        pastedText = held ? held.content.textBetween(0, held.content.size, "\n") : "";
        pastedLinks = held ? wikiLinks(held.content) : [];
      }
      const crossing = toggleCrossing(state);
      // Decision 7's invariant is about the pastes the toggle paths own: every one whose selection starts in a title.
      const routed = toggleTitleDepth(state.selection.$from) !== null;
      if (routed) routedBy[way] += 1;
      if (crossing) crossings += 1;
      // The bound mirrors what the paste deletes: a crossing selection replaces its range from the toggle's
      // boundary; any other keeps the toggle (decision 2b). A toggle that arrived empty on the clipboard is an
      // honest exception, counted here from the clipboard HTML.
      const deletionDoc = crossing ? state.tr.delete(crossing.from, crossing.to).doc : deleteSelectionInTitle(state).doc;
      // A closed copy of a toggle's body context is a `<details>` with no `<summary>`: parsed closed, ProseMirror
      // gives it the empty title its schema requires, so it arrives as an empty-title toggle of the clipboard's own.
      const titleless = way === "closed" ? (data["text/html"]?.match(/<details[^>]*>(?!<summary)/g) ?? []).length : 0;
      const limit = emptyTitles(deletionDoc) + clipboardEmptyTitles(data["text/html"] ?? "") + titleless;
      // What the document keeps of itself: everything outside the selection (a crossing range past the selection
      // holds no text, decision 6).
      const keptText = textOf(doc, 0, start) + textOf(doc, end);
      const keptLinks = [...wikiLinks(doc.slice(0, start).content), ...wikiLinks(doc.slice(end).content)];
      // A toggle may be lost only when the selection took it: it crossed a toggle's start or end, or it starts in a
      // title and goes past that title (decision 6's whole toggle). Judged from the selection, not from
      // `toggleCrossing`, so a wrong crossing rule cannot excuse itself. A selection that stays in a title keeps
      // every toggle.
      const beyondTitle = routed && end > state.selection.$from.end();
      let boundaryCrossed = false;
      doc.descendants((node, pos) => {
        if (node.type.name === "details" && ((start < pos && pos < end) || (start < pos + node.nodeSize && pos + node.nodeSize < end))) boundaryCrossed = true;
        return !node.isTextblock;
      });
      try {
        const thrown = pasteReporting(view, data);
        // ProseMirror's own paste of a slice open through a table into a textblock outside one can throw inside its
        // `replaceRange` and change nothing, as on `main`: no toggle is involved and these paths do not route it
        // (2026-12-08 spec, "Related gaps recorded"). Every other paste throws nothing.
        if (routed || !/<table/.test(data["text/html"] ?? "")) expect(thrown).toEqual([]);
        view.state.doc.check();
        expect(toggleHeadingLevelsValid(view.state.doc)).toBe(true);
        const saved = editor.getMarkdown();
        expect(saved).not.toMatch(/<\/summary>[^\n]/);
        const pastedDoc = view.state.doc;
        const pasted = docShape(pastedDoc);
        // Whether the paste dispatched a change (one history step), even one that leaves the same document.
        const changed = view.state.doc !== state.doc;
        if (!beyondTitle && !boundaryCrossed) expect(detailsCount(view.state.doc), "toggles kept").toBeGreaterThanOrEqual(detailsCount(doc));
        if (routed) {
          expect(emptyTitles(view.state.doc)).toBeLessThanOrEqual(limit);
          expect(wikiLinks(view.state.doc)).toEqual([...keptLinks, ...pastedLinks].sort());
          const after = textOf(view.state.doc);
          expect(chars(after)).toBe(chars(keptText + pastedText));
          expect(inOrder(pastedText, after)).toBe(true);
          // The swallow bound is zero: a routed paste that carries text is always dispatched.
          if (pastedText.trim() || pastedLinks.length) expect(changed).toBe(true);
        }
        if (changed) {
          expect(undo(view.state, view.dispatch)).toBe(true);
          expect(docShape(view.state.doc), "undo").toEqual(shape);
          expect(redo(view.state, view.dispatch)).toBe(true);
          // A paste that leaves a table cut across its rows (ProseMirror's own paste of one, or a selection that ended
          // inside a table) is completed by the table plugin on the change that follows, so its redo gives the
          // completed table: recorded out of scope in the toggle heading spec ("Redo of a paste that holds a table
          // cut across its rows"). The undo is exact either way.
          if (!fixTables(EditorState.create({ doc: pastedDoc }))) expect(docShape(view.state.doc), "redo").toEqual(pasted);
        }
      } catch (error) {
        throw new Error(`seed ${seed} case ${index} (${way}, routed ${routed}): ${doc.toString()}, paste ${start}-${end}, ${JSON.stringify(data)}: ${String(error)} AFTER ${view.state.doc.toString()} DEL ${deletionDoc.toString()}`);
      }
    }
    // The run reaches the routed paths with every kind of clipboard, crossing selections among them.
    for (const kind of ["copy", "closed", "text", "text-newline"]) expect(routedBy[kind], kind).toBeGreaterThan(5);
    expect(crossings).toBeGreaterThan(5);
    expect(wholeTitles).toBeGreaterThan(5);
    expect(Date.now() - started).toBeLessThan(15000);
    // Past the budget above, so that a slow run fails by it and not by the runner's five seconds.
  }, 20_000);
});

// One undo of a paste puts the document back as it was, and one redo puts the paste back
// (toggle heading spec, Follow-up fixes: an undo is not a paste).
describe("undoing and redoing a paste that took a toggle heading's title", () => {
  /** A doc as JSON without the heading `id`, which is recomputed from the text on every change and is harmless. */
  const shape = (doc: ProseNode) => JSON.parse(JSON.stringify(doc.toJSON(), (key, value) => (key === "id" ? undefined : value)));
  const count = (doc: ProseNode, name: string) => { let found = 0; doc.descendants(node => { if (node.type.name === name) found += 1; }); return found; };

  // Seeded cases from a fuzz of copy and paste over random toggle documents: the Markdown the document starts as,
  // the copied range, the pasted-over range, and whether the clipboard carried the editor's own slice or plain HTML
  // (what another app writes). Each failed on `main`, one undo turning a toggle list's title into a toggle heading's.
  const CASES: { name: string; markdown: string; copy: [number, number]; at: [number, number]; plain?: boolean }[] = [
    {
      name: "a copy from a list item into a toggle heading's title, over a toggle list's title",
      markdown: "- W1y\n\n  <details>\n  <summary>\n\n  ## [[Lk3]]\n\n  </summary>\n\n  <details open>\n  <summary>\n\n  ### W2y [[Lk1]]\n\n  </summary>\n\n  - W3y\n\n    W4y\n\n  ---\n\n  </details>\n\n  </details>\n\n- W5y\n\n  <details open>\n  <summary> W6y</summary>\n\n  > W7y\n  >\n  > - W8y\n\n  - W9y\n\n    - W10y ![im](/i.png)\n      - W11y `cd`\n    - W12y\n\n  </details>\n\n",
      copy: [3, 21], at: [35, 99],
    },
    {
      name: "a copy out of a quote and a toggle heading, over a toggle list's title and its body",
      markdown: "> [[Lk2|al]] W1y\n>\n> - W2y\n\n<details open>\n<summary></summary>\n\n<details open>\n<summary>\n\n## W3y\n\n</summary>\n\nW4y\n\n</details>\n\n<details>\n<summary></summary>\n\n> W5y\n>\n> - [[Lk1|al]] W6y\n\nW7y\n\n</details>\n\n</details>\n\n",
      copy: [27, 56], at: [34, 47],
    },
    {
      name: "plain HTML copied across nested toggles, over the toggles below",
      markdown: "- W1y\n\n  <details open>\n  <summary>\n\n  # W2y\n\n  </summary>\n\n  - W3y\n\n    1. W4y\n    2. W5y\n\n  ---\n\n  </details>\n\n<details open>\n<summary>\n\n### W6y `cd`\n\n</summary>\n\n<details open>\n<summary>\n\n# W7y\n\n</summary>\n\n<details>\n<summary>\n\n## W8y\n\n</summary>\n\n- W9y\n\n  W10y\n\n[[Lk0|al]] W11y\n\n</details>\n\n</details>\n\n- W12y\n\n  <details open>\n  <summary>\n\n  ## W13y\n\n  </summary>\n\n  ---\n\n  </details>\n\n</details>\n\n<details open>\n<summary>\n\n# [[Lk0]]\n\n</summary>\n\n- W14y\n\n  ### W15y\n\n</details>\n\n<details open>\n<summary></summary>\n\n1. W16y\n2. [[Lk3|al]] W17y\n\n- W18y\n\n  - W19y\n\n    - W20y\n\n      - W21y\n\n        ### W22y `cd`\n\n</details>\n\n- W23y\n\n  > W24y [ex](https://e.x)\n  >\n  > - W25y\n\n",
      copy: [140, 242], at: [64, 208], plain: true,
    },
    {
      name: "a copy across a toggle heading and a toggle list, over a heading title and the blocks after it",
      markdown: "W1y\n\n<details>\n<summary>\n\n### W2y *em*\n\n</summary>\n\n<details>\n<summary>\n\n### W3y [[Lk0]]\n\n</summary>\n\n- W4y\n\n  > W5y [[Lk0]]\n  >\n  > - W6y\n\n<details open>\n<summary>W7y cd</summary>\n\nW8y\n\n</details>\n\n</details>\n\n> W9y [[Lk3]]\n>\n> - W10y\n\n</details>\n\n<details open>\n<summary> </summary>\n\n<details open>\n<summary>W11y</summary>\n\n> > W12y *em*\n> >\n> > - W13y\n\n- [[Lk3|al]] W14y\n  - W15y\n- W16y\n\n</details>\n\n1. W17y\n2. W18y\n\n</details>\n\n",
      copy: [98, 126], at: [39, 148],
    },
  ];

  it.each(CASES)("$name: one undo restores the document, one redo the paste", async ({ markdown, copy: [from, to], at: [start, end], plain }) => {
    const { view } = await open(markdown);
    const original = view.state.doc;
    const data = copyRange(view, from, to);
    if (plain && data["text/html"]) data["text/html"] = data["text/html"].replace(/ data-pm-slice="[^"]*"/, "");
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end))));
    paste(view, data);
    const pasted = view.state.doc;
    expect(pasted.eq(original)).toBe(false);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(shape(view.state.doc)).toEqual(shape(original));
    // A toggle list stays one and a toggle heading stays one: nothing is "restored" onto a title by an undo.
    expect(count(view.state.doc, "details_summary")).toBe(count(original, "details_summary"));
    expect(count(view.state.doc, "details_heading")).toBe(count(original, "details_heading"));
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(shape(view.state.doc)).toEqual(shape(pasted));
  });

  it("a paste that takes a toggle heading's title still leaves a heading, and one undo undoes the whole paste", async () => {
    const { view } = await open("Above\n\n<details open>\n<summary>\n\n## Head\n\n</summary>\n\nBody\n\n</details>\n");
    const original = view.state.doc;
    const data = copyRange(view, 1, 3);
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3, endOf(view, "Head") - 1))));
    paste(view, data);
    expect(count(view.state.doc, "details_heading")).toBe(1);
    expect(count(view.state.doc, "details_summary")).toBe(0);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(shape(view.state.doc)).toEqual(shape(original));
  });
});

// Copying part of a linked title: the plain text is the words, and the clipboard HTML keeps the link.
it("copying part of a linked title gives the words as text and keeps the link in HTML", async () => {
  const markdown = '<details open>\n<summary>See <a href="notes/other.md">notes</a> here</summary>\n\nBody\n\n</details>\n';
  const { view } = await open(markdown);
  let from = -1;
  let to = -1;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === "notes") from = pos;
    if (node.type.name === "details_summary") to = pos + 1 + node.content.size;
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  const copied = copy(view);
  expect(copied["text/plain"]).toBe("notes here");
  expect(copied["text/html"]).toContain('href="notes/other.md"');
});
