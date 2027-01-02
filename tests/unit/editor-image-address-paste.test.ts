// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { ClipboardEvent as ReactClipboardEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { selectionToolbar } from "@/components/knowledge/editor/selection-toolbar";
import { pasteImageAddress } from "@/components/knowledge/markdown-source";

// Image storage design §1: a page loads smaller sizes, and no address of one may end up in a document.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

const path = "/api/assets/0199f000-0000-7000-8000-000000000011";
const original = location.origin + path;
const sized = `${original}?w=1080`;

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const toolbar = selectionToolbar(undefined, () => undefined);
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => true,
    extraPlugins: toolbar.plugins, configure: toolbar.configure,
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.dom.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
  return { editor, view };
}
function paste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => data[type] ?? "", files: [], types: Object.keys(data) } });
  view.dom.dispatchEvent(event);
}

describe("a copied image address in the rendered editor", () => {
  it("links to the image, at a caret and over chosen words", async () => {
    const { editor, view } = await open("Before\n\nchosen");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7)));
    paste(view, { "text/plain": `${sized}\n` });
    const end = view.state.doc.content.size - 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end - 6, end)));
    paste(view, { "text/plain": sized });
    expect(editor.getMarkdown()).toBe(`Before<${original}>\n\n[chosen](${original})\n`);
  });

  it("is the image in pasted Markdown, HTML and running text", async () => {
    for (const [data, markdown] of [
      [{ "text/plain": `![Photo](${path}?w=320) [file](${path}?w=1680)` }, `![Photo](${path}) [file](${path})\n`],
      [{ "text/html": `<p><img src="${sized}" alt="Photo"> <a href="${sized}">${sized}</a></p>` }, `![Photo](${path} "Photo") <${original}>\n`],
      [{ "text/plain": `See ${sized} for it` }, `See <${original}> for it\n`],
    ] as const) {
      const { editor, view } = await open("");
      paste(view, data);
      expect(editor.getMarkdown()).toBe(markdown);
    }
  });

  it("stays as written in code", async () => {
    const { editor, view } = await open("```\n\n```");
    paste(view, { "text/plain": sized });
    expect(editor.getMarkdown()).toContain(sized);
    const inline = await open("");
    paste(inline.view, { "text/plain": `**Use** \`${path}?w=320\`` });
    expect(inline.editor.getMarkdown()).toBe(`**Use** \`${path}?w=320\`\n`);
  });

  it("is the image through the paste options too", async () => {
    const { view } = await open("before ");
    paste(view, { "text/plain": sized });
    await Promise.resolve();
    const choice = [...document.querySelectorAll<HTMLElement>('[aria-label="Paste options"] button')].find(button => button.textContent?.startsWith("Plain URL"));
    expect(choice).toBeDefined();
    choice!.click();
    expect(view.state.doc.textContent).toBe("before" + original);
  });
});

describe("a copied image address in the Markdown field", () => {
  const event = (text: string) => ({ clipboardData: { getData: () => text }, preventDefault: vi.fn() }) as unknown as ReactClipboardEvent<HTMLTextAreaElement>;
  afterEach(() => { Reflect.deleteProperty(document, "execCommand"); });

  it("is typed in as the image, and only then replaces the browser's own paste", () => {
    const typed = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { configurable: true, value: typed });
    const copied = event(`![Photo](${sized})`);
    pasteImageAddress(copied);
    expect(typed).toHaveBeenCalledExactlyOnceWith("insertText", false, `![Photo](${original})`);
    expect(copied.preventDefault).toHaveBeenCalledOnce();

    const ordinary = event("Some text");
    pasteImageAddress(ordinary);
    expect(typed).toHaveBeenCalledOnce();
    expect(ordinary.preventDefault).not.toHaveBeenCalled();

    typed.mockReturnValue(false);
    const refused = event(sized);
    pasteImageAddress(refused);
    expect(refused.preventDefault).not.toHaveBeenCalled();
  });
});
