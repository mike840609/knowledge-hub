// @vitest-environment jsdom
import { urlCode } from "../fixtures/url";
import { editorViewCtx } from "@milkdown/kit/core";
import { redo, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { selectionToolbar } from "@/components/knowledge/editor/selection-toolbar";

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const toolbar = selectionToolbar(undefined, () => undefined);
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false,
    extraPlugins: toolbar.plugins, configure: toolbar.configure,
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

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
});

const choices = () => document.querySelector<HTMLElement>('[aria-label="Paste options"]');
const choice = (label: string) => Array.from(choices()?.querySelectorAll("button") ?? []).find(button => button.textContent?.startsWith(label));

it.each([
  ["**bold**", "Plain text", "before **bold**"],
  ["one\ntwo", "Bulleted list", "beforeonetwo"],
  ["https://example.com/guide", "Bookmark", "beforeexample.com"],
  ["https://example.com/guide", "Plain URL", "before https://example.com/guide"],
])("converts %s via %s and undoes in one step", async (text, label, expected) => {
  const { editor, view } = await open("before");
  caretAtEnd(view);
  view.dispatch(view.state.tr.insertText(" "));
  const original = view.state.doc;
  paste(view, { "text/plain": text });
  await Promise.resolve();
  expect(choice(label)).toBeDefined();
  choice(label)!.click();
  expect(view.state.doc.textContent.trim().replace(/ (one|example)/g, "$1")).toBe(expected);
  if (label === "Plain URL") expect(view.state.doc.rangeHasMark(1, view.state.doc.content.size, view.state.schema.marks.link)).toBe(false);
  if (label === "Bulleted list") expect(editor.getMarkdown()).toContain("- one\n- two");
  if (label === "Bookmark") expect(editor.getMarkdown()).toContain("> [example.com]");
  const converted = view.state.doc;
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(original)).toBe(true);
  expect(redo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(converted)).toBe(true);
});

const workspaceId = "019ab151-1234-7456-8abc-123456789012";
const sourceId = "019ab151-1234-7456-8abc-123456789013";
const documentId = "019ab151-1234-7456-8abc-123456789014";
const path = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
const url = location.origin + path;

it("only fetches Hub page metadata for same-origin links in this workspace", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  history.replaceState({}, "", path);
  const { view } = await open("");
  for (const address of ["https://elsewhere.test" + path, url.replace(workspaceId, sourceId), "https://example.com"]) {
    paste(view, { "text/plain": address });
    await Promise.resolve();
    expect(choice("Bookmark")).toBeDefined();
    expect(fetch).not.toHaveBeenCalled();
  }
});

it("offers a real wikilink with the page title on a confirmed target", async () => {
  history.replaceState({}, "", path);
  const target = { documentId, workspaceId, sourceId, title: "Field guide", pageIcon: "🌿", mention: true };
  const fetch = vi.fn(async () => Response.json(target));
  vi.stubGlobal("fetch", fetch);
  const { editor, view } = await open("");
  paste(view, { "text/plain": url });
  await vi.waitFor(() => expect(choice("Mention page")?.textContent).toContain("🌿 Field guide"));
  choice("Mention page")!.click();
  expect(editor.getMarkdown()).toBe("[[Field guide]]\n");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.textContent).toBe("");
});

it("drops the menu when the caret moves", async () => {
  const { view } = await open("");
  paste(view, { "text/plain": "line one\nline two" });
  await Promise.resolve();
  expect(choices()).not.toBeNull();
  caretAt(view, 1);
  expect(choices()).toBeNull();
});

it("resolves a compact document link in the current personal shell without sending the short id to the API", async () => {
  const shell = document.body.appendChild(document.createElement("main"));
  shell.id = "kh-workspace-main";
  shell.dataset.workspaceId = workspaceId;
  shell.dataset.workspaceType = "PERSONAL";
  history.replaceState({}, "", "/d/AZLzpFtsfY6fASNFZ4mrzQ");
  const fetch = vi.fn(async () => Response.json({ documentId, workspaceId, sourceId, title: "Field guide", pageIcon: null, mention: true }));
  vi.stubGlobal("fetch", fetch);
  const { view } = await open("");
  paste(view, { "text/plain": location.origin + "/d/" + urlCode(documentId) });
  await vi.waitFor(() => expect(choice("Mention page")?.textContent).toContain("Field guide"));
  expect(fetch).toHaveBeenCalledWith(`/api/documents/${documentId}/peek?paste`, expect.anything());
});

it("never treats a personal URL as a page mention inside a Team workspace", async () => {
  const shell = document.body.appendChild(document.createElement("main"));
  shell.id = "kh-workspace-main";
  shell.dataset.workspaceId = workspaceId;
  shell.dataset.workspaceType = "TEAM";
  history.replaceState({}, "", path);
  const fetch = vi.fn(async () => Response.json({ documentId, workspaceId, sourceId, title: "Team note", pageIcon: null, mention: true }));
  vi.stubGlobal("fetch", fetch);
  const { view } = await open("");
  paste(view, { "text/plain": location.origin + "/d/" + urlCode(documentId) });
  await Promise.resolve();
  expect(choice("Bookmark")).toBeDefined();
  expect(fetch).not.toHaveBeenCalled();
  expect(choice("Mention page")).toBeUndefined();
});
