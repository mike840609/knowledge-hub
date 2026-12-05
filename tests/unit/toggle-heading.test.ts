// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it } from "vitest";
import { blockKind, canTurnInto, turnBlockInto } from "@/components/knowledge/editor/block-actions";
import { headingSlugAt, TURN_OPTIONS } from "@/components/knowledge/editor/block-gutter";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { matchingCommands, slashCommands } from "@/components/knowledge/editor/slash-commands";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { extractOutline } from "@/shared/markdown/outline";

// docs/superpowers/specs/2026-12-05-toggle-heading-design.md, through the rendered editor.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; localStorage.clear(); });

async function open(markdown = "") {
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
  return { editor, view, root };
}
const CODES: Record<string, number> = { Backspace: 8, Enter: 13, Delete: 46 };
function press(view: EditorView, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, "keyCode", { value: CODES[key] ?? key.toUpperCase().charCodeAt(0) });
  view.dom.dispatchEvent(event);
  return event;
}
const caretAt = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => data[type] ?? "", files: [], types: Object.keys(data) } });
  view.dom.dispatchEvent(event);
}
/** Types as the browser does: each character through `handleTextInput` (where the input rules run), else inserted. */
function type(view: EditorView, text: string) {
  for (const character of text) {
    const { from, to } = view.state.selection;
    if (!view.someProp("handleTextInput", handler => handler(view, from, to, character, () => view.state.tr.insertText(character, from, to)))) {
      view.dispatch(view.state.tr.insertText(character, from, to));
    }
  }
}
const textblocks = (doc: ProseNode) => {
  const texts: string[] = [];
  doc.descendants(node => { if (node.isTextblock && node.textContent) texts.push(node.textContent); });
  return texts;
};
const toggle = (opening: string, title: string, body = "Body") => `${opening}\n<summary>\n\n${title}\n\n</summary>\n\n${body}\n\n</details>\n`;
const links = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target, fragment, display }) => ({ kind, target, fragment, display }));
/** The position just inside the toggle heading's heading (details > details_heading > heading). */
const titleStart = (detailsPos = 0) => detailsPos + 3;

describe("the Markdown of a toggle heading", () => {
  it.each([
    ["closed, level 1", toggle("<details>", "# Setup")],
    ["closed, level 2", toggle("<details>", "## Setup")],
    ["open, level 3", toggle("<details open>", "### Setup")],
    ["with Markdown in its title and body", toggle("<details open>", "## A *b* `c` [[Page|p]]", "- one\n- two [[Other]]")],
    ["inside a toggle list", `<details>\n<summary>Outer</summary>\n\n${toggle("<details>", "## Inner")}\n</details>\n`],
    ["holding another toggle heading", toggle("<details open>", "## Outer", toggle("<details>", "### Inner").trimEnd())],
  ])("reads and writes back unchanged: %s", async (_name, markdown) => {
    const { editor } = await open(markdown);
    expect(editor.getMarkdown()).toBe(markdown);
    expect((await open(editor.getMarkdown())).editor.getMarkdown()).toBe(markdown);
  });

  it("is a details whose title is a real heading node, drawn as a summary around its heading", async () => {
    const { view, root } = await open(toggle("<details open>", "## Setup"));
    const details = view.state.doc.firstChild!;
    expect(details.type.name).toBe("details");
    expect(details.firstChild!.type.name).toBe("details_heading");
    expect(details.firstChild!.firstChild!.type.name).toBe("heading");
    expect(details.firstChild!.firstChild!.attrs.level).toBe(2);
    const summary = root.querySelector("details > summary")!;
    expect(summary.classList.contains("kh-toggle-heading")).toBe(true);
    expect(summary.classList.contains("kh-focus-ring")).toBe(true);
    expect(summary.querySelector(":scope > h2")?.textContent).toBe("Setup");
  });

  it("leaves a level 4 one, and a plain-text summary, as they were", async () => {
    const deep = toggle("<details>", "#### Deep");
    const { editor, view } = await open(deep);
    expect(view.state.doc.firstChild!.type.name).not.toBe("details");
    expect(editor.getMarkdown()).toContain("#### Deep");
    const plain = "<details>\n<summary>## Not a heading</summary>\n\nBody\n\n</details>\n";
    const other = await open(plain);
    expect(other.view.state.doc.firstChild!.firstChild!.type.name).toBe("details_summary");
    expect(other.editor.getMarkdown()).toBe(plain);
  });

  it("keeps a wikilink in its title as a link through an edit and a save", async () => {
    const markdown = toggle("<details open>", "## See [[Install Guide]]", "and [[Config]]");
    const { editor, view } = await open(markdown);
    let wikilinks = 0;
    view.state.doc.descendants(node => { if (node.type.name === "wiki_link") wikilinks += 1; });
    expect(wikilinks).toBe(2);
    view.dispatch(view.state.tr.insertText("Read: ", titleStart()));
    const saved = editor.getMarkdown();
    expect(saved).toContain("## Read: See [[Install Guide]]");
    expect(links(saved)).toEqual(links(markdown));
  });

  it("gives its heading the anchor the reader and the outline give it", async () => {
    const markdown = `## Setup\n\n${toggle("<details>", "## Setup")}`;
    const { view, root } = await open(markdown);
    const outline = extractOutline(markdown).map(entry => entry.slug);
    expect(outline).toEqual(["setup", "setup-1"]);
    const second = view.state.doc.child(0).nodeSize + 2;
    expect(headingSlugAt(view, second)).toBe("setup-1");
    expect([...root.querySelectorAll("h2")].map(h => h.id)).toEqual(outline);
  });
});

describe("the keys of a toggle heading", () => {
  it("Enter in the title opens it and goes to the first line of the body", async () => {
    const { view } = await open(toggle("<details>", "## Setup"));
    caretAt(view, titleStart() + 2);
    expect(press(view, "Enter").defaultPrevented).toBe(true);
    const details = view.state.doc.firstChild!;
    expect(details.attrs.open).toBe(true);
    expect(view.state.selection.$from.parent.textContent).toBe("Body");
    expect(view.state.selection.$from.node(-1).type.name).toBe("details_body");
    expect(details.firstChild!.firstChild!.textContent).toBe("Setup");
  });

  it("Mod-Enter and Alt+Enter in the title open and close it, keeping the caret there", async () => {
    const { view } = await open(toggle("<details>", "## Setup"));
    caretAt(view, titleStart() + 1);
    press(view, "Enter", { ctrlKey: true });
    expect(view.state.doc.firstChild!.attrs.open).toBe(true);
    press(view, "Enter", { altKey: true });
    expect(view.state.doc.firstChild!.attrs.open).toBe(false);
    expect(view.state.selection.$from.parent.type.name).toBe("heading");
  });

  it("Backspace at the start of the title leaves the heading and the body, one undo step", async () => {
    const { editor, view } = await open(toggle("<details open>", "## Setup"));
    caretAt(view, titleStart());
    const before = view.state.doc;
    expect(press(view, "Backspace").defaultPrevented).toBe(true);
    expect(editor.getMarkdown()).toBe("## Setup\n\nBody\n");
    undo(view.state, view.dispatch);
    expect(view.state.doc.eq(before)).toBe(true);
  });

  it("forward Delete at the end of the title dissolves it too, with the caret where the title ended", async () => {
    const { editor, view } = await open(toggle("<details open>", "## Setup"));
    caretAt(view, titleStart() + "Setup".length);
    press(view, "Delete");
    expect(editor.getMarkdown()).toBe("## Setup\n\nBody\n");
    expect(view.state.selection.from).toBe(1 + "Setup".length);
  });

  it("refuses a title of level 4–6, which the Markdown would not read back as a toggle heading", async () => {
    const { editor, view } = await open(toggle("<details open>", "### Setup"));
    const markdown = editor.getMarkdown();
    view.dispatch(view.state.tr.setNodeMarkup(2, undefined, { ...view.state.doc.nodeAt(2)!.attrs, level: 4 }));
    expect(editor.getMarkdown()).toBe(markdown);
    view.dispatch(view.state.tr.setNodeMarkup(2, undefined, { ...view.state.doc.nodeAt(2)!.attrs, level: 1 }));
    expect(editor.getMarkdown()).toContain("<summary>\n\n# Setup\n\n</summary>");
  });
});

describe("follow-up fixes (toggle heading spec, Follow-up fixes)", () => {
  it("pastes HTML whose summary starts with an h4–h6 as a toggle list, keeping every block", async () => {
    const { editor, view } = await open();
    paste(view, { "text/html": "<details open><summary><h5>a</h5><h2>b</h2></summary><div data-details-body><p>c</p></div></details>", "text/plain": "a b c" });
    expect(editor.getMarkdown()).not.toBe("");
    expect(textblocks(view.state.doc)).toEqual(["a", "b", "c"]);
    expect(view.state.doc.firstChild!.firstChild!.type.name).toBe("details_summary");
    const saved = editor.getMarkdown();
    expect((await open(saved)).editor.getMarkdown()).toBe(saved);
  });

  it("still pastes a summary that starts with an h1–h3 as a toggle heading", async () => {
    const { editor, view } = await open();
    paste(view, { "text/html": "<details open><summary><h2>b</h2></summary><div data-details-body><p>c</p></div></details>", "text/plain": "b c" });
    expect(blockKind(view.state.doc.firstChild!)).toBe("toggleH2");
    expect(editor.getMarkdown()).toBe(toggle("<details open>", "## b", "c"));
  });

  it.each([["### ", "## ### Title"], ["## ", "## ## Title"], ["#### ", "## #### Title"]])(
    "typing %j at the start of an H2 title that would leave levels 1–3 types it as text, space included",
    async (typed, written) => {
      const { editor, view } = await open(toggle("<details open>", "## Title"));
      caretAt(view, titleStart());
      type(view, typed);
      expect(view.state.doc.firstChild!.firstChild!.firstChild!.attrs.level).toBe(2);
      expect(editor.getMarkdown()).toBe(toggle("<details open>", written));
      expect(view.state.selection.from).toBe(titleStart() + typed.length);
    },
  );

  it("typing \"# \" at the start of an H2 title still makes it an H3", async () => {
    const { editor, view } = await open(toggle("<details open>", "## Title"));
    caretAt(view, titleStart());
    type(view, "# ");
    expect(editor.getMarkdown()).toBe(toggle("<details open>", "### Title"));
  });

  it("deleting from a paragraph into the title keeps it a toggle heading of its level, losing nothing outside the selection", async () => {
    const { editor, view } = await open(`para\n\n${toggle("<details open>", "## Title")}`);
    const before = view.state.doc;
    // pa|ra … Ti|tle
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3, 6 + titleStart() + 2)));
    press(view, "Backspace");
    const details = view.state.doc.child(1);
    expect(blockKind(details)).toBe("toggleH2");
    expect(textblocks(view.state.doc)).toEqual(["patle", "Body"]);
    expect(view.state.selection.from).toBe(3);
    expect(editor.getMarkdown().startsWith("patle\n\n<details open>\n<summary>\n\n##")).toBe(true);
    undo(view.state, view.dispatch);
    expect(view.state.doc.eq(before)).toBe(true);
  });
});

describe("the / list", () => {
  it("offers Toggle heading 1–3 after Toggle, by alias and by name", () => {
    expect(matchingCommands("th2").map(command => command.id)[0]).toBe("toggleH2");
    expect(matchingCommands("toggle").map(command => command.id).slice(0, 4)).toEqual(["toggle", "toggleH1", "toggleH2", "toggleH3"]);
    expect(matchingCommands("toggle heading").map(command => command.id)).toEqual(["toggleH1", "toggleH2", "toggleH3"]);
  });

  it.each([[1], [2], [3]])("makes an open toggle heading %i with the caret in its title, and saves it", async (level) => {
    const { editor, view } = await open();
    view.dispatch(view.state.tr.insertText(`/th${level}`));
    press(view, "Enter");
    const details = view.state.doc.firstChild!;
    expect(blockKind(details)).toBe(`toggleH${level}`);
    expect(details.attrs.open).toBe(true);
    expect(view.state.selection.$from.parent.type.name).toBe("heading");
    view.dispatch(view.state.tr.insertText("Title"));
    // The end of the body's empty paragraph: inside the paragraph, the body and the details.
    caretAt(view, view.state.doc.firstChild!.nodeSize - 3);
    view.dispatch(view.state.tr.insertText("Inside"));
    expect(editor.getMarkdown()).toBe(toggle("<details open>", `${"#".repeat(level)} Title`, "Inside"));
  });
});

describe("Turn into", () => {
  const top = (view: EditorView): ProseNode => view.state.doc.firstChild!;

  it("lists Toggle heading 1–3 after Toggle", () => {
    const labels = TURN_OPTIONS.map(([, label]) => label);
    expect(labels.slice(labels.indexOf("Toggle"), labels.indexOf("Toggle") + 4)).toEqual(["Toggle", "Toggle heading 1", "Toggle heading 2", "Toggle heading 3"]);
  });

  it("turns a paragraph with a wikilink into a toggle heading, keeping the link, caret in the body", async () => {
    const { editor, view } = await open("Read [[Guide]] **now**\n");
    expect(turnBlockInto(view, 0, "toggleH2")).toBe(true);
    expect(blockKind(top(view))).toBe("toggleH2");
    expect(view.state.selection.$from.node(-1).type.name).toBe("details_body");
    const saved = editor.getMarkdown();
    expect(saved).toBe(toggle("<details open>", "## Read [[Guide]] **now**", "<br />"));
    expect(links(saved)).toEqual(links("[[Guide]]"));
  });

  it("turns a heading into one and changes a toggle heading's level, keeping its body", async () => {
    const { editor, view } = await open("### Title\n");
    expect(turnBlockInto(view, 0, "toggleH1")).toBe(true);
    view.dispatch(view.state.tr.insertText("Kept"));
    expect(canTurnInto(top(view), "toggleH3")).toBe(true);
    expect(turnBlockInto(view, 0, "toggleH3")).toBe(true);
    expect(editor.getMarkdown()).toBe(toggle("<details open>", "### Title", "Kept"));
  });

  it("refuses what would drop its title or its body", async () => {
    const { view } = await open(toggle("<details open>", "## Title"));
    for (const kind of ["paragraph", "h2", "toggle", "quote", "bullet", "callout", "toggleH2"] as const) expect(canTurnInto(top(view), kind)).toBe(false);
    const list = await open("- a\n- b\n");
    expect(canTurnInto(list.view.state.doc.firstChild!, "toggleH1")).toBe(false);
  });
});
