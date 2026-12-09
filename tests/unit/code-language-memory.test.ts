// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { closeHistory, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { duplicateBlock, moveBlock } from "@/components/knowledge/editor/block-actions";
import { duplicateBlocks, moveBlocks, sequenceOf } from "@/components/knowledge/editor/block-sequence";
import { codeLanguageMemory, rememberCodeLanguage, rememberedCodeLanguage } from "@/components/knowledge/editor/code-language-memory";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";

// Live code block spec, decision 14: a new code block takes the last language chosen.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit() {}, onMarkdown() {}, allowImage: () => false, extraPlugins: [$prose(codeLanguageMemory)] });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return { editor, view };
}
function press(view: EditorView, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "keyCode", { value: key === "Enter" ? 13 : 0 });
  view.dom.dispatchEvent(event);
}
/** Typed as the browser types it, so input rules run. */
function type(view: EditorView, text: string) {
  for (const character of text) {
    const { from, to } = view.state.selection;
    if (!view.someProp("handleTextInput", handler => handler(view, from, to, character, () => view.state.tr.insertText(character, from, to)))) view.dispatch(view.state.tr.insertText(character, from, to));
  }
}
/** A new line after the document's last text, holding `line`, the caret at its end. */
function lineAtEnd(view: EditorView, line: string) {
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
  press(view, "Enter");
  view.dispatch(view.state.tr.insertText(line));
}
const languages = (view: EditorView) => { const found: string[] = []; view.state.doc.descendants(node => { if (node.type.name === "code_block") found.push(String(node.attrs.language)); return true; }); return found; };
const links = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target }) => ({ kind, target }));

describe("the last language (decision 14)", () => {
  it("a block made with a language is the choice; the next block made with none takes it", async () => {
    const { editor, view } = await open("See [[Target]]\n");
    lineAtEnd(view, "```py");
    press(view, "Enter");
    expect(rememberedCodeLanguage()).toBe("py");
    view.dispatch(view.state.tr.insertText("x = 1"));
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    // Out of the block by a new paragraph after it, then a new block with no language typed.
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    view.dispatch(view.state.tr.insertText("```"));
    press(view, "Enter");
    expect(languages(view)).toEqual(["py", "py"]);
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    expect(editor.getMarkdown()).toContain("```py\nx = 1\n```\n\n```py\n");
    expect(links(editor.getMarkdown())).toEqual(links("See [[Target]]\n"));
  });

  it("``` and a space make a block in the last language too", async () => {
    rememberCodeLanguage("go");
    const { view } = await open("Intro\n");
    lineAtEnd(view, "");
    type(view, "``` ");
    expect(languages(view)).toEqual(["go"]);
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
  });

  it("``` and a language and a space are the choice", async () => {
    const { view } = await open("Intro\n");
    lineAtEnd(view, "");
    type(view, "```py ");
    expect(languages(view)).toEqual(["py"]);
    expect(rememberedCodeLanguage()).toBe("py");
  });

  it("an empty block moved or duplicated keeps the language it has", async () => {
    rememberCodeLanguage("rust");
    const { editor, view } = await open("```\n```\n\nA\n\nB\n");
    const caretIn = (pos: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)));
    // From the grip: moved below B, then back up, then duplicated.
    expect(moveBlock(view, 0, view.state.doc.content.size)).toBe(true);
    expect(editor.getMarkdown()).toBe("A\n\nB\n\n```\n```\n");
    const last = view.state.doc.content.size - view.state.doc.lastChild!.nodeSize;
    expect(moveBlock(view, last, 0)).toBe(true);
    expect(duplicateBlock(view, 0)).toBe(true);
    expect(languages(view)).toEqual(["", ""]);
    // By the keys and the range: moved and duplicated as a sequence, the caret in the block.
    caretIn(0);
    const blocks = sequenceOf(view.state.doc, 0);
    view.dispatch(moveBlocks(view.state, [blocks[0]], 3).tr);
    caretIn(sequenceOf(view.state.doc, 0)[3].pos);
    view.dispatch(duplicateBlocks(view.state, [sequenceOf(view.state.doc, 0)[0]]).tr);
    expect(languages(view)).toEqual(["", "", ""]);
    expect(rememberedCodeLanguage()).toBe("rust");
  });

  it("a toggle dissolved around an empty block leaves the block's language as it was", async () => {
    rememberCodeLanguage("rust");
    const { editor, view } = await open("<details>\n<summary></summary>\n\n```\n```\n\n</details>\n");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(view.state.selection.$from.parent.type.name).toBe("details_summary");
    press(view, "Backspace");
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    expect(editor.getMarkdown()).toBe("```\n```\n");
  });

  it("Plain text is a choice: the next block has no language", async () => {
    rememberCodeLanguage("");
    const { view } = await open("Intro\n");
    lineAtEnd(view, "```");
    press(view, "Enter");
    expect(languages(view)).toEqual([""]);
  });

  it("leaves a block it did not just make alone: as opened, emptied, or turned into code with text", async () => {
    rememberCodeLanguage("rust");
    const { view } = await open("```\nold\n```\n\nText here\n");
    expect(languages(view)).toEqual([""]);
    // Emptied, the caret in it: it was a code block before.
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    view.dispatch(view.state.tr.delete(1, 4));
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    expect(languages(view)).toEqual([""]);
    // A paragraph with text turned into code, the caret in it.
    let at = -1;
    view.state.doc.forEach((node, offset) => { if (node.type.name === "paragraph") at = offset; });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 2)));
    view.dispatch(view.state.tr.setBlockType(at, at + 1, view.state.schema.nodes.code_block, { language: "" }));
    expect(languages(view)).toEqual(["", ""]);
  });

  it("an undo that brings back an empty block does not change its language", async () => {
    const { view } = await open("Intro\n");
    lineAtEnd(view, "```");
    press(view, "Enter");
    expect(languages(view)).toEqual([""]);
    // Backspace in the empty block makes it a paragraph (decision 12); undo brings the block back, caret in it.
    view.dispatch(closeHistory(view.state.tr));
    press(view, "Backspace");
    expect(languages(view)).toEqual([]);
    rememberCodeLanguage("ts");
    undo(view.state, view.dispatch);
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    expect(languages(view)).toEqual([""]);
  });

  it("reads back only a fence word, and a store that refuses is none", async () => {
    localStorage.setItem("kh:code-language", "js\n# Injected");
    expect(rememberedCodeLanguage()).toBe("");
    rememberCodeLanguage("bad word");
    expect(localStorage.getItem("kh:code-language")).toBe("js\n# Injected");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(rememberedCodeLanguage()).toBe("");
    expect(() => rememberCodeLanguage("py")).not.toThrow();
    const { view } = await open("Intro\n");
    lineAtEnd(view, "```");
    press(view, "Enter");
    expect(languages(view)).toEqual([""]);
  });
});
