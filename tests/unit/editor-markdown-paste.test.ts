// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { closeHistory, redo, undo } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { insertTemplate } from "@/components/knowledge/editor/insert-template";
import { vscodeCodeLanguage } from "@/components/knowledge/editor/markdown-paste";
import { selectionToolbar } from "@/components/knowledge/editor/selection-toolbar";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";

// 2026-11-19 paste-and-links spec: Markdown text pastes as Markdown, an address as a link, and typed links.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

async function open(markdown: string, onImageRejected?: () => void) {
  const root = document.body.appendChild(document.createElement("div"));
  const toolbar = selectionToolbar(undefined, () => undefined);
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false,
    extraPlugins: toolbar.plugins, configure: toolbar.configure, onImageRejected,
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.dom.focus();
  view.dispatch(view.state.tr);
  return { editor, view };
}
const caretAt = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
const caretAtEnd = (view: EditorView) => caretAt(view, TextSelection.atEnd(view.state.doc).from);
function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => data[type] ?? "", files: [], types: Object.keys(data) } });
  view.dom.dispatchEvent(event);
  return event;
}
function type(view: EditorView, text: string) {
  for (const character of text) {
    const { from, to } = view.state.selection;
    if (!view.someProp("handleTextInput", handler => handler(view, from, to, character, () => view.state.tr.insertText(character, from, to)))) {
      view.dispatch(view.state.tr.insertText(character, from, to));
    }
  }
}
/** What the document holds after a save and a reopen: the same Markdown, so nothing was lost on the way. */
async function roundTrip(editor: MarkdownEditor) {
  const markdown = editor.getMarkdown();
  const again = await open(markdown);
  expect(again.editor.getMarkdown()).toBe(markdown);
  return markdown;
}

describe("Markdown text pastes as Markdown (1)", () => {
  it("only accepts plain Markdown image transfers where the Markdown image filter runs", async () => {
    const { editor, view } = await open("Paragraph\n\n`word`\n\n~~~\ncommand\n~~~\n\n| A | B |\n| - | - |\n| x | y |");
    const accepts = (text: string, extra: Record<string, string> = {}) => {
      const values: Record<string, string> = { "text/plain": text, ...extra };
      return editor.canPasteMarkdown?.({
        files: [], types: Object.keys(values), getData: (type: string) => values[type] ?? "",
      } as unknown as DataTransfer);
    };
    const image = "![](/s/token/assets/pic)";
    expect(accepts(image)).toBe(true);
    expect(accepts("![alt][picture]\n\n[picture]: /s/token/assets/pic")).toBe(true);
    expect(accepts("/s/token/assets/pic")).toBe(false);
    expect(accepts(image + "\tsecond")).toBe(false);
    for (const type of ["text/html", "text/uri-list", "vscode-editor-data"]) {
      expect(accepts(image, { [type]: "clipboard" })).toBe(false);
    }
    for (const block of ["word", "command", "x"]) {
      caretAt(view, endOf(view, block) - 1);
      expect(accepts(image)).toBe(false);
    }
    caretAt(view, 1);
    editor.setEditable(false);
    expect(accepts(image)).toBe(false);
  });

  it("removes a shared thumbnail address from pasted links while keeping their labels", async () => {
    const rejected = vi.fn();
    const { editor, view } = await open("", rejected);
    const text = "![Chart](/safe.png) [reference](/s/token/assets/pic) [Guide](guide.md)";
    paste(view, { "text/plain": text });
    expect(rejected).toHaveBeenCalledOnce();
    expect(editor.getMarkdown()).toBe("![Chart](/safe.png) reference [Guide](guide.md)\n");
  });

  it("keeps ordinary content and canonical images without offering to restore a pasted grant or embedded bytes", async () => {
    const rejected = vi.fn();
    const { editor, view } = await open("", rejected);
    const id = "0199f000-0000-7000-8000-000000000011";
    const path = "/api/assets/" + id;
    const text = `Before![private](/api/shares/token/assets/${id})![bytes](data:image/png;base64,AAAA)![Chart](${location.origin}${path})After`;
    expect(paste(view, { "text/plain": text }).defaultPrevented).toBe(true);
    await Promise.resolve();
    expect(rejected).toHaveBeenCalledOnce();
    expect(document.querySelector('[aria-label="Paste options"]')).toBeNull();
    expect(await roundTrip(editor)).toBe(`Before![Chart](${path})After\n`);
  });

  it("keeps selected text when every pasted Markdown image is refused", async () => {
    const rejected = vi.fn();
    const { editor, view } = await open("Keep this.", rejected);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5)));
    const text = "![shared](/s/token/assets/0199f000-0000-7000-8000-000000000011)\n\n![photo](blob:https://example.test/photo)";
    expect(paste(view, { "text/plain": text }).defaultPrevented).toBe(true);
    expect(rejected).toHaveBeenCalledOnce();
    expect(editor.getMarkdown()).toBe("Keep this.\n");
    expect(view.state.selection).toMatchObject({ from: 1, to: 5 });
  });

  it("makes headings, lists, marks and code of it", async () => {
    const { editor, view } = await open("Start.\n\n\n");
    caretAtEnd(view);
    expect(paste(view, { "text/plain": "## Pasted\n\n- a\n- b\n\n**bold** and `code`\n\n```js\nlet a\n```" }).defaultPrevented).toBe(true);
    expect(await roundTrip(editor)).toBe("Start.\n\n## Pasted\n\n- a\n- b\n\n**bold** and `code`\n\n```js\nlet a\n```\n");
  });

  it("keeps a pasted wikilink and a Markdown link as links the extractor reads", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "- see [[Some Page]]\n- and [site](https://example.com)" });
    const markdown = await roundTrip(editor);
    expect(extractDocumentLinks(markdown).map(link => link.target)).toEqual(["Some Page"]);
    expect(markdown).toContain("[site](https://example.com)");
    expect(markdown).not.toContain("\\[");
  });

  it("keeps the text of a pasted Markdown link to an address the editor will not draw, and drops the link", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "- see [this](javascript:alert(1))\n- and [site](https://example.com)" });
    const markdown = await roundTrip(editor);
    expect(markdown).toBe("- see this\n- and [site](https://example.com)\n");
  });

  it("joins an inline-only paste into the line it lands in", async () => {
    const { editor, view } = await open("before after\n");
    caretAt(view, 8);
    paste(view, { "text/plain": "**bold**" });
    expect(editor.getMarkdown()).toBe("before **bold**after\n");
  });

  it("reads VS Code's Markdown, whose HTML is only the source in colour", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "# Title\n\n- one", "text/html": "<div><span># Title</span></div>", "vscode-editor-data": '{"version":1,"mode":"markdown"}' });
    expect(editor.getMarkdown()).toBe("# Title\n\n- one\n");
  });

  it.each([
    ["plain lines", "line one\nline two", "line one\n\nline two\n"],
    ["a sentence with a dash in it", "a - b", "a - b\n"],
  ])("leaves %s to the text paste", async (_name, text, expected) => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": text });
    expect(editor.getMarkdown()).toBe(expected);
  });

  // The 2026-11-20 spec, decision 4: an address inside pasted text is linked, in either path.
  it.each([
    ["a sentence", "see https://example.com now", "see <https://example.com> now\n"],
    ["lines", "one https://a.example\ntwo https://b.example/x.", "one <https://a.example>\n\ntwo <https://b.example/x>.\n"],
    ["parentheses", "(see https://example.com/a_(b)) and https://c.example)", "(see <https://example.com/a_(b)>) and <https://c.example>)\n"],
    ["Markdown", "**bold** at https://example.com/path.", "**bold** at <https://example.com/path>.\n"],
  ])("links the addresses in pasted %s", async (_name, text, expected) => {
    const { editor, view } = await open("\n");
    expect(paste(view, { "text/plain": text }).defaultPrevented).toBe(true);
    expect(await roundTrip(editor)).toBe(expected);
  });

  it("keeps a pasted [[wikilink]] a link when the text also holds an address, and the marks at the caret", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "see [[Foo]] at https://example.com now" });
    const markdown = await roundTrip(editor);
    expect(markdown).toBe("see [[Foo]] at <https://example.com> now\n");
    expect(extractDocumentLinks(markdown).map((link) => [link.kind, link.target])).toEqual([["WIKI", "Foo"]]);
    const bold = await open("**ab**\n");
    bold.view.dispatch(bold.view.state.tr.setSelection(TextSelection.create(bold.view.state.doc, 2)));
    paste(bold.view, { "text/plain": "x https://e.com y" });
    expect(bold.editor.getMarkdown()).toBe("**ax <https://e.com> yb**\n");
  });

  it("leaves an address inside code, and an address that is not one, as text", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "run `curl https://example.com` and see http:// or httpx://example.com" });
    expect(editor.getMarkdown()).toBe("run `curl https://example.com` and see http\\:// or httpx://example.com\n");
  });

  it("pastes a lone address as the link paste does, and a sentence in a table cell as text", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "https://example.com" });
    expect(editor.getMarkdown()).toBe("<https://example.com>\n");
    const cell = await open("| a | b |\n| - | - |\n| x | y |\n");
    cell.view.dispatch(cell.view.state.tr.setSelection(TextSelection.create(cell.view.state.doc, 5)));
    paste(cell.view, { "text/plain": "see https://example.com" });
    expect(cell.editor.getMarkdown()).not.toContain("<https://example.com>");
  });

  it("puts a pasted heading on its own line, not into the one it lands in", async () => {
    const { editor, view } = await open("Start.\n");
    caretAtEnd(view);
    paste(view, { "text/plain": "## Pasted" });
    expect(editor.getMarkdown()).toBe("Start.\n\n## Pasted\n");
  });

  it("leaves HTML from other apps to the HTML paste", async () => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "# Not a heading", "text/html": "<p># Not a heading</p>" });
    expect(editor.getMarkdown()).not.toMatch(/^# /);
  });

  it("pastes into a code block as text", async () => {
    const { editor, view } = await open("```\nx\n```\n");
    caretAt(view, 2);
    paste(view, { "text/plain": "## kept\n- as typed" });
    expect(editor.getMarkdown()).toBe("```\nx## kept\n- as typed\n```\n");
  });
});

describe("an address pasted at a caret is a link (2)", () => {
  it("links the address to itself", async () => {
    const { editor, view } = await open("see .\n");
    caretAt(view, 5);
    expect(paste(view, { "text/plain": "https://example.com/a?b=1" }).defaultPrevented).toBe(true);
    type(view, " next");
    expect(await roundTrip(editor)).toBe("see <https://example.com/a?b=1> next.\n");
  });

  it("stays text inside inline code", async () => {
    const { editor, view } = await open("`code`\n");
    caretAt(view, 3);
    paste(view, { "text/plain": "https://example.com" });
    expect(editor.getMarkdown()).not.toContain("<https");
  });
});

describe("typed links (3, 4)", () => {
  it("links an address when a space follows it, punctuation left out", async () => {
    const { editor, view } = await open("\n");
    type(view, "go to https://example.com/x. then");
    expect(await roundTrip(editor)).toBe("go to <https://example.com/x>. then\n");
    const fresh = await open("\n");
    type(fresh.view, "go to https://example.com/x then");
    expect(await roundTrip(fresh.editor)).toBe("go to <https://example.com/x> then\n");
  });

  it("keeps a ) that closes a ( inside the address, and leaves out one that closes the sentence's", async () => {
    const { editor, view } = await open("\n");
    type(view, "https://en.wikipedia.org/wiki/Foo_(bar) x");
    expect(await roundTrip(editor)).toBe("<https://en.wikipedia.org/wiki/Foo_(bar)> x\n");
    const fresh = await open("\n");
    type(fresh.view, "(see https://example.com/a) x");
    expect(await roundTrip(fresh.editor)).toBe("(see <https://example.com/a>) x\n");
  });

  it("does nothing to a space typed over a selection but replace the selection", async () => {
    const { editor, view } = await open("\n");
    type(view, "go https://example.com/path");
    const end = view.state.selection.from;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end - 4, end)));
    type(view, " ");
    expect(editor.getMarkdown()).toBe("go https://example.com/ \n");
    expect(view.state.doc.rangeHasMark(0, view.state.doc.content.size, view.state.schema.marks.link)).toBe(false);
  });

  it("does not link an address typed in inline code or a code block", async () => {
    const { editor, view } = await open("```\n\n```\n");
    caretAt(view, 1);
    type(view, "https://example.com ");
    expect(editor.getMarkdown()).toBe("```\nhttps://example.com \n```\n");
  });

  it("makes [text](url) a link on its closing parenthesis", async () => {
    const { editor, view } = await open("\n");
    type(view, "read [the guide](https://example.com/g) now");
    expect(await roundTrip(editor)).toBe("read [the guide](https://example.com/g) now\n");
    let linked = "";
    view.state.doc.descendants(node => { if (node.marks.some(mark => mark.type.name === "link")) linked += node.text; });
    expect(linked).toBe("the guide");
  });

  it("never swallows a wikilink typed inside the brackets or after an address", async () => {
    // An input rule reads an inline node as U+FFFC; taken into a link, the node was lost.
    const bracketed = await open("[see [[Page]] here\n");
    caretAtEnd(bracketed.view);
    type(bracketed.view, "](https://x.com)");
    const first = bracketed.editor.getMarkdown();
    expect(first).not.toContain("\ufffc");
    expect(extractDocumentLinks(first).map(link => link.target)).toEqual(["Page"]);

    const after = await open("[[Page]]\n");
    caretAt(after.view, 1);
    type(after.view, "see https://x.com/");
    caretAtEnd(after.view);
    type(after.view, "abc z");
    // The address stops at the wikilink, so no link is made across it (its href was "https://x.com/\ufffcabc").
    const second = after.editor.getMarkdown();
    expect(second).not.toContain("\ufffc");
    expect(second).toBe("see https\\://x.com/[[Page]]abc z\n");
  });

  it("does not turn an image between typed double brackets into a wikilink placeholder", async () => {
    const image = "![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)";
    const { editor, view } = await open(image);
    caretAt(view, 1);
    type(view, "[[");
    caretAtEnd(view);
    type(view, "]]");
    expect(editor.getMarkdown()).toContain(image);
    expect(editor.getMarkdown()).not.toContain("\ufffc");
  });

  it("links an address typed straight after a line break", async () => {
    const { editor, view } = await open("a  \nb\n");
    caretAtEnd(view);
    view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodes.hardbreak.create()));
    type(view, "https://x.com/abc z");
    const markdown = editor.getMarkdown();
    expect(markdown).toContain("<https://x.com/abc>");
    expect(markdown).not.toContain("\ufffc");
  });

  it("leaves ![alt](src) and [[wikilinks]] to their own rules", async () => {
    const { editor, view } = await open("\n");
    type(view, "![alt](x.png) and [[Page]]");
    const markdown = editor.getMarkdown();
    expect(markdown).not.toContain("[alt](x.png)](");
    expect(extractDocumentLinks(markdown).map(link => link.target)).toEqual(["Page"]);
  });
});

describe("a typed [text](url) keeps its formatting (2026-11-20, decision 3)", () => {
  it("makes a bold link of [**bold**](url) and keeps a mark around it", async () => {
    const { editor, view } = await open("\n");
    type(view, "[**bold** and *it*](https://example.com)");
    // The link is one mark over both pieces; the writer puts it around each differently-marked run.
    expect(await roundTrip(editor)).toBe("**[bold](https://example.com)** [and *it*](https://example.com)\n");
    const { editor: second, view: line } = await open("\n");
    type(line, "see ");
    line.dispatch(line.state.tr.addStoredMark(line.state.schema.marks.strong.create()));
    type(line, "[words](https://example.com)");
    expect(second.getMarkdown()).toBe("see **[words](https://example.com)**\n");
  });
});

// 2026-12-08 spec, decision 1: markdownPaste runs before the toggle plugin, so every text it recognises is
// parsed before the title/body fitter sees a slice. Raw `- x` can never reach a title (the withdrawn attempt).
const textblocks = (doc: ProseNode) => {
  const texts: string[] = [];
  doc.descendants(node => { if (node.isTextblock) texts.push(node.textContent); });
  return texts;
};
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
const detailsCount = (doc: ProseNode) => { let found = 0; doc.descendants(node => { if (node.type.name === "details") found += 1; }); return found; };
const endOf = (view: EditorView, text: string) => {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === text) found = pos + 1 + node.content.size;
    return found < 0;
  });
  if (found < 0) throw new Error(`no block ${text}`);
  return found;
};
const links = (markdown: string) => extractDocumentLinks(markdown).map(link => link.target);
const LIST_TITLE = "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n";
const HEADING_TITLE = "<details>\n<summary>\n\n## Outer\n\n</summary>\n\nBody\n\n</details>\n";
const TOGGLE_TEXT = "# x\n\n<details open>\n<summary>Title</summary>\n\nInside\n\n</details>";

describe.each([
  ["a toggle list", LIST_TITLE],
  ["a toggle heading", HEADING_TITLE],
])("Markdown pasted into %s's title", (_name, outer) => {
  it("a list: the first item joins the title, the rest stays a list at the body's head, never `- x` as text", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "- x\n- y" });
    expect(view.state.doc.toString()).toContain('bullet_list(list_item(paragraph("y")))');
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "y", "Body"]);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc).join("|")).not.toContain("- x");
    expect(emptyTitles(view.state.doc)).toBe(0);
    await roundTrip(editor);
  });

  it.each([
    ["an ordered list", "1. a\n2. b", ["Outera", "b", "Body"]],
    ["a quote", "> q\n> r", ["Outerq r", "Body"]],
    ["a heading then a paragraph", "# h\n\nP", ["Outerh", "P", "Body"]],
    ["a fenced code block", "```\nl1\nl2\n```", ["Outerl1 l2", "Body"]],
    ["a Markdown table", "| a | b |\n|---|---|\n| c | d |", ["Outer", "a", "b", "c", "d", "Body"]],
  ])("%s: only its first textblock becomes the title", async (_what, text, texts) => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": text });
    expect(textblocks(view.state.doc)).toEqual(texts);
    expect(emptyTitles(view.state.doc)).toBe(0);
    await roundTrip(editor);
  });

  it("a Markdown toggle: its heading joins the title, the toggle goes to the body's head", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": TOGGLE_TEXT });
    expect(detailsCount(view.state.doc)).toBe(2);
    expect(textblocks(view.state.doc)).toEqual(["Outerx", "Title", "Inside", "Body"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    await roundTrip(editor);
  });

  it("a plain line with no Markdown sign still runs into the title", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "tail" });
    expect(textblocks(view.state.doc)).toEqual(["Outertail", "Body"]);
    await roundTrip(editor);
  });
});

describe("plain text with no Markdown sign, pasted into a title", () => {
  it("puts the first paragraph in the title and the second at the body's head", async () => {
    const { editor, view } = await open(LIST_TITLE);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "A\n\nB" });
    expect(textblocks(view.state.doc)).toEqual(["OuterA", "B", "Body"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    await roundTrip(editor);
  });

  it("a line holding a wikilink into a toggle list's title goes to the body and keeps its edge", async () => {
    const { editor, view } = await open(LIST_TITLE);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "see [[Page]] tail" });
    expect(emptyTitles(view.state.doc)).toBe(0);
    const saved = await roundTrip(editor);
    expect(links(saved)).toEqual(["Page"]);
    expect(textblocks(view.state.doc)[0]).toBe("Outer");
  });

  it("VS Code's Markdown HTML with a list is parsed as Markdown", async () => {
    const { editor, view } = await open(LIST_TITLE);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "# Title\n\n- one", "text/html": "<div><span># Title</span></div>", "vscode-editor-data": '{"version":1,"mode":"markdown"}' });
    expect(textblocks(view.state.doc)).toEqual(["OuterTitle", "one", "Body"]);
    expect(emptyTitles(view.state.doc)).toBe(0);
    await roundTrip(editor);
  });
});

describe("Markdown pasted over a selection that starts in a title and ends outside its toggle", () => {
  const outer = "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n\nAfter\n\n";
  const crossing = (view: EditorView) => {
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Outer") - 5, endOf(view, "After")))));
  };

  it.each([
    ["a Markdown list", "- x\n- y", ["x", "y"]],
    ["a Markdown heading", "# H\n\nP", ["H", "P"]],
  ])("%s replaces the toggle with those blocks, no empty title, one undo", async (_what, text, texts) => {
    const { view } = await open(outer);
    const original = view.state.doc;
    crossing(view);
    paste(view, { "text/plain": text });
    expect(detailsCount(view.state.doc)).toBe(0);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(texts);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);
    expect(redo(view.state, view.dispatch)).toBe(true);
  });

  it("a Markdown toggle takes the crossing path: heading in the title spot, the toggle after it, one toggle", async () => {
    const { view } = await open(outer);
    crossing(view);
    paste(view, { "text/plain": TOGGLE_TEXT });
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["x", "Title", "Inside"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
  });
});


// 2026-12-08 spec, decision 10 (review M3): a lone address keeps the link paste in and over a title, a trailing
// newline or not, and other plain text with a trailing newline runs into the title without minting a block. The
// toggle plugin used to take `https://…\n` as two paragraphs, so the selected words were replaced and an empty
// paragraph was added to the body.
describe("plain text with a trailing newline, and an address, in a toggle's title", () => {
  const outer = (kind: "list" | "heading") => (kind === "list" ? LIST_TITLE : HEADING_TITLE) + "\nAfter\n";
  /** Selects `words` inside the title `Outer` (the characters `ute`). */
  const selectWords = (view: EditorView) => view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Outer") - 4, endOf(view, "Outer") - 1))));
  const linked = (doc: ProseNode) => {
    const found: string[] = [];
    doc.descendants(node => { if (node.isText && node.marks.some(mark => mark.type.name === "link")) found.push(`${node.text}->${node.marks.find(mark => mark.type.name === "link")!.attrs.href}`); });
    return found;
  };

  it.each(["https://example.com", "https://example.com\n"])("%j over words in a toggle heading's title links them, as on main", async (text) => {
    const { view } = await open(outer("heading"));
    selectWords(view);
    expect(paste(view, { "text/plain": text }).defaultPrevented).toBe(true);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body", "After"]);
    expect(linked(view.state.doc)).toEqual(["ute->https://example.com"]);
  });

  it("an address with a trailing newline at a caret in a toggle heading's title is a link to itself, no block added", async () => {
    const { view } = await open(outer("heading"));
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "https://example.com\n" });
    expect(textblocks(view.state.doc)).toEqual(["Outerhttps://example.com", "Body", "After"]);
    expect(linked(view.state.doc)).toEqual(["https://example.com->https://example.com"]);
  });

  it("an address over a crossing selection links the selection; the toggle stays, as on main", async () => {
    const { view } = await open(outer("heading"));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Outer") - 4, endOf(view, "After") - 2)));
    paste(view, { "text/plain": "https://example.com\n" });
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body", "After"]);
    expect(linked(view.state.doc).length).toBeGreaterThan(0);
  });

  it("an address with a trailing newline over words in a toggle list's title links them", async () => {
    const { editor, view } = await open(outer("list"));
    selectWords(view);
    expect(paste(view, { "text/plain": "https://example.com\n" }).defaultPrevented).toBe(true);
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(["Outer", "Body", "After"]);
    expect(linked(view.state.doc)).toEqual(["ute->https://example.com"]);
    expect(editor.getMarkdown()).toContain('<summary>O<a href="https://example.com">ute</a>r</summary>');
  });

  it.each([["list"], ["heading"]] as const)("`foo\\n` at a caret and over words in a toggle %s's title runs in, the body unchanged", async (kind) => {
    const { editor, view } = await open(outer(kind));
    const original = view.state.doc;
    caretAt(view, endOf(view, "Outer"));
    view.dispatch(closeHistory(view.state.tr));
    paste(view, { "text/plain": "foo\n" });
    expect(detailsCount(view.state.doc)).toBe(1);
    expect(textblocks(view.state.doc)).toEqual(["Outerfoo", "Body", "After"]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);
    selectWords(view);
    paste(view, { "text/plain": "foo\r\n" });
    expect(emptyTitles(view.state.doc)).toBe(0);
    expect(textblocks(view.state.doc)).toEqual(["Ofoor", "Body", "After"]);
    await roundTrip(editor);
  });

  it("two lines and a trailing newline: the first runs into the title, the second tops the body, no empty paragraph", async () => {
    const { view } = await open(outer("list"));
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "foo\nbar\n" });
    expect(textblocks(view.state.doc)).toEqual(["Outerfoo", "bar", "Body", "After"]);
  });
});

// docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decisions 6 and 8.
describe("a link in a toggle list's title", () => {
  const outer = LIST_TITLE + "\nAfter\n";
  const linked = (doc: ProseNode) => {
    const found: string[] = [];
    doc.descendants(node => { if (node.isText && node.marks.some(mark => mark.type.name === "link")) found.push(`${node.text}->${node.marks.find(mark => mark.type.name === "link")!.attrs.href}`); });
    return found;
  };
  const selectWords = (view: EditorView) => view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, endOf(view, "Outer") - 4, endOf(view, "Outer") - 1))));

  it("a URL pasted over selected words links them and keeps them, in one undo", async () => {
    const { editor, view } = await open(outer);
    const original = view.state.doc;
    selectWords(view);
    view.dispatch(closeHistory(view.state.tr));
    expect(paste(view, { "text/plain": "https://example.com" }).defaultPrevented).toBe(true);
    expect(editor.getMarkdown()).toContain('<summary>O<a href="https://example.com">ute</a>r</summary>');
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(linked(view.state.doc)).toEqual(["ute->https://example.com"]);
  });

  it("a URL pasted at a caret in the title is a link to itself", async () => {
    const { editor, view } = await open(outer);
    const original = view.state.doc;
    caretAt(view, endOf(view, "Outer"));
    view.dispatch(closeHistory(view.state.tr));
    expect(paste(view, { "text/plain": "https://example.com" }).defaultPrevented).toBe(true);
    expect(textblocks(view.state.doc)).toEqual(["Outerhttps://example.com", "Body", "After"]);
    expect(linked(view.state.doc)).toEqual(["https://example.com->https://example.com"]);
    expect(editor.getMarkdown()).toContain('<summary>Outer<a href="https://example.com">https://example.com</a></summary>');
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(linked(view.state.doc)).toEqual(["https://example.com->https://example.com"]);
  });

  it("a backslash address is normalized before it reaches the writer", async () => {
    const { editor, view } = await open(outer);
    selectWords(view);
    paste(view, { "text/plain": "https://e.example/a\\b" });
    const markdown = editor.getMarkdown();
    expect(markdown).not.toContain("\\");
    expect(markdown).toContain('<summary>O<a href="https://e.example/a/b">ute</a>r</summary>');
  });

  it("normalizes an upper-case pasted address to the browser's lower-case form", async () => {
    const { editor, view } = await open(outer);
    selectWords(view);
    paste(view, { "text/plain": "HTTPS://E.EXAMPLE" });
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('<summary>O<a href="https://e.example/">ute</a>r</summary>');
  });

  it("a Markdown paragraph with a link pasted into the title keeps the link", async () => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": "See [notes](notes/other.md)" });
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('<summary>OuterSee <a href="notes/other.md">notes</a></summary>');
    expect(extractDocumentLinks(markdown).map(link => link.target)).toEqual(["notes/other.md"]);
  });

  it.each([["tel:123"], ["HTTPS://E.EXAMPLE"]])("never leaves a link mark the summary writer would drop: %s", async (href) => {
    const { editor, view } = await open(outer);
    caretAt(view, endOf(view, "Outer"));
    paste(view, { "text/plain": `[call](${href})` });
    const markdown = editor.getMarkdown();
    expect(markdown).toContain("<summary>Outercall</summary>");
    expect(markdown).not.toContain("<a ");
    expect(linked(view.state.doc)).toEqual([]);
  });

  it("a crossing selection keeps the link in the title's prefix", async () => {
    const markdown = '<details>\n<summary>See <a href="https://example.com">notes</a> here</summary>\n\nBody\n\n</details>\n\nAfter\n';
    const { editor, view } = await open(markdown);
    const here = endOf(view, "See notes here") - 1;
    view.dispatch(closeHistory(view.state.tr.setSelection(TextSelection.create(view.state.doc, here, endOf(view, "After")))));
    paste(view, { "text/plain": "P" });
    const saved = editor.getMarkdown();
    expect(saved).toContain("[notes](https://example.com)");
    expect(saved).not.toContain("<details");
  });
});

describe("code copied in VS Code pastes as a code block (live code block spec, decision 13)", () => {
  const vscode = (mode: string) => JSON.stringify({ version: 1, isFromEmptySelection: false, mode });
  const html = "<div><span>const a = 1;</span></div>";
  it("is one block in its language, the code exactly as copied", async () => {
    const { editor, view } = await open("See [[Target]]\n\n\n");
    caretAtEnd(view);
    const code = "function f() {\r\n\tconst a = `[[Target]]`;\r\n    return a;\r\n}\r\n";
    expect(paste(view, { "text/plain": code, "text/html": html, "vscode-editor-data": vscode("typescript") }).defaultPrevented).toBe(true);
    // The empty line it went into is the block; one trailing newline dropped, the tab and spaces kept.
    expect(editor.getMarkdown()).toBe("See [[Target]]\n\n```typescript\nfunction f() {\n\tconst a = `[[Target]]`;\n    return a;\n}\n```\n");
    // Code is never a link: the document's links are the line before it.
    expect(extractDocumentLinks(editor.getMarkdown()).map(link => link.target)).toEqual(["Target"]);
    await roundTrip(editor);
  });

  it.each([["typescriptreact", "tsx"], ["javascriptreact", "jsx"], ["shellscript", "bash"], ["jsonc", "json"], ["plaintext", ""], ["python", "python"], ["some mode", ""]])("takes %s as %j", async (mode, language) => {
    const { editor, view } = await open("\n");
    paste(view, { "text/plain": "a\nb", "text/html": html, "vscode-editor-data": vscode(mode) });
    expect(editor.getMarkdown()).toBe(`\`\`\`${language}\na\nb\n\`\`\`\n`);
  });

  it("splits a line with text, as a pasted block does", async () => {
    const { editor, view } = await open("BeforeAfter\n");
    caretAt(view, 1 + "Before".length);
    paste(view, { "text/plain": "x = 1\ny = 2", "vscode-editor-data": vscode("python") });
    expect(editor.getMarkdown()).toBe("Before\n\n```python\nx = 1\ny = 2\n```\n\nAfter\n");
  });

  it("leaves one line, code pasted inside a code block, and VS Code's Markdown as they were", async () => {
    const one = await open("\n");
    paste(one.view, { "text/plain": "const a = 1;\n", "vscode-editor-data": vscode("typescript") });
    expect(one.editor.getMarkdown()).not.toContain("```");
    const inside = await open("```js\nlet a\n```\n");
    caretAt(inside.view, 2);
    paste(inside.view, { "text/plain": "b\nc", "text/html": html, "vscode-editor-data": vscode("typescript") });
    expect(inside.view.state.doc.childCount).toBe(1);
    expect(inside.view.state.doc.firstChild!.attrs.language).toBe("js");
    const md = await open("\n");
    paste(md.view, { "text/plain": "# Title\n\n- one", "text/html": "<div><span># Title</span></div>", "vscode-editor-data": vscode("markdown") });
    expect(md.editor.getMarkdown()).toBe("# Title\n\n- one\n");
  });

  it("reads no language from a clipboard that is not VS Code's", () => {
    expect(vscodeCodeLanguage("not json")).toBeNull();
    expect(vscodeCodeLanguage("{}")).toBeNull();
    expect(vscodeCodeLanguage('{"mode":"markdown"}')).toBeNull();
    expect(vscodeCodeLanguage('{"mode":"go"}')).toBe("go");
    // A name on every object is a mode like any other, not a word from the table.
    expect(vscodeCodeLanguage('{"mode":"constructor"}')).toBe("constructor");
    expect(vscodeCodeLanguage('{"mode":"__proto__"}')).toBe("__proto__");
  });

  it("leaves a copy of only blank lines as it was", async () => {
    const { editor, view } = await open("Text\n");
    caretAtEnd(view);
    paste(view, { "text/plain": "\r\n  \r\n", "text/html": html, "vscode-editor-data": vscode("python") });
    expect(editor.getMarkdown()).not.toContain("```");
  });
});

describe("spreadsheet ranges", () => {
  it("pastes plain TSV as a single table with literal cells and quoted breaks", async () => {
    const { view, editor } = await open("");
    paste(view, { "text/plain": 'Item\tValue\r\n**a**\t"one\ntwo"\r\n' });
    const table = view.state.doc.firstChild!;
    expect(table.type.name).toBe("table");
    expect(table.child(1).firstChild!.textContent).toBe("**a**");
    expect(editor.getMarkdown()).toContain("<br");
    undo(view.state, view.dispatch);
    expect(view.state.doc.textContent).toBe("");
  });

  it("expands rows and columns in a single undo without replacing neighbours", async () => {
    const { view, editor } = await open("| A | B |\n|---|---|\n| keep | old |");
    const original = editor.getMarkdown();
    caretAtEnd(view);
    paste(view, { "text/plain": "a\tb\nc\td" });
    const table = view.state.doc.firstChild!;
    expect(table.childCount).toBe(3);
    expect(table.child(1).textContent).toBe("keepab");
    expect(table.child(2).child(2).textContent).toBe("d");
    undo(view.state, view.dispatch);
    expect(editor.getMarkdown()).toBe(original);
  });
});

it("inserts a template as a single undoable edit and never overwrites typed content", async () => {
  const { editor, view } = await open("");
  expect(insertTemplate(editor, "## Goals\n\n- [ ] Test")).toBe(true);
  expect(editor.getMarkdown()).toContain("## Goals");
  expect(insertTemplate(editor, "overwrite")).toBe(false);
  undo(view.state, view.dispatch);
  expect(view.state.doc.textContent).toBe("");
});

it("skips the temporary HTML slice for long Markdown and keeps adjacent typing out of undo", async () => {
  const { view } = await open("start");
  caretAtEnd(view);
  view.dispatch(view.state.tr.insertText("!"));
  const before = view.state.doc;
  const input = "## Import\n\n" + "A **formatted** paragraph with some words. ".repeat(300) + "https://example.org";
  expect(paste(view, { "text/plain": input }).defaultPrevented).toBe(true);
  const pasted = view.state.doc;
  expect(pasted.child(1).type.name).toBe("heading");
  expect(pasted.lastChild?.lastChild?.marks[0]?.type.name).toBe("link");
  view.dispatch(view.state.tr.insertText("x"));
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(pasted)).toBe(true);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
  expect(redo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(pasted)).toBe(true);
});

describe("background Markdown paste", () => {
  const text = "## Pasted\n\n" + "Example **formatted** paragraph. ".repeat(390);
  afterEach(() => { vi.unstubAllGlobals(); });

  function mockWorker() {
    let finish: ((tree: unknown) => void) | undefined;
    const terminate = vi.fn();
    vi.stubGlobal("Worker", class {
      onmessage?: (message: { data: unknown }) => void;
      postMessage() { finish = data => this.onmessage?.({ data }); }
      terminate = terminate;
    });
    return { deliver: (tree: unknown) => finish!(tree), terminate };
  }

  it("applies the prepared document once and restores the original with one undo", async () => {
    const { parseMarkdown } = await import("@/shared/markdown/parse");
    const { view } = await open("original");
    const worker = mockWorker();
    const original = view.state.doc;
    expect(paste(view, { "text/plain": text }).defaultPrevented).toBe(true);
    expect(view.state.doc).toBe(original);
    worker.deliver(parseMarkdown(text));
    await vi.waitFor(() => expect(view.state.doc.textContent).toContain("Pasted"));
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("filters referenced images in a worker-parsed paste without changing code examples", async () => {
    const { parseMarkdown } = await import("@/shared/markdown/parse");
    const rejected = vi.fn();
    const { view, editor } = await open("", rejected);
    const worker = mockWorker();
    const pasted = text + "![hidden][grant] and `![example](/s/demo/assets/example)`\n\n[grant]: /s/token/assets/private";
    paste(view, { "text/plain": pasted });
    worker.deliver(parseMarkdown(pasted));
    await vi.waitFor(() => expect(view.state.doc.textContent).toContain("Pasted"));
    expect(rejected).toHaveBeenCalledOnce();
    expect(editor.getMarkdown()).not.toContain("/s/token/");
    expect(editor.getMarkdown()).toContain("`![example](/s/demo/assets/example)`");
  });

  it("cancels with Escape and ignores a late result", async () => {
    const { view } = await open("original");
    const worker = mockWorker();
    paste(view, { "text/plain": text });
    view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    worker.deliver(null);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(view.state.doc.textContent).toBe("original");
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="status"]')).toBeNull();
  });

  it("finishes before another paste without duplicating the first one", async () => {
    const { view } = await open("original");
    const worker = mockWorker();
    paste(view, { "text/plain": text });
    paste(view, { "text/plain": "**next**" });
    worker.deliver(null);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(view.state.doc.textContent.match(/Pasted/g)).toHaveLength(1);
    expect(view.state.doc.textContent).toContain("next");
  });
});
