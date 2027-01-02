// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { afterEach, expect, it } from "vitest";
import { caretMemory } from "@/components/knowledge/editor/caret-memory";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";

const opened = new Set<MarkdownEditor>();
afterEach(async () => {
  for (const editor of opened) await editor.destroy();
  opened.clear();
  document.body.innerHTML = "";
  localStorage.clear();
});

async function open(markdown = "abcdef") {
  const editor = await createMarkdownEditor({
    root: document.body.appendChild(document.createElement("div")), markdown, className: "kh-editor", editable: true,
    ariaLabel: "Content", allowImage: () => false, onMarkdown: () => {}, onUserEdit: () => {},
    extraPlugins: [$prose(() => caretMemory("caret"))],
  });
  opened.add(editor);
  return { editor, view: editor.action(ctx => ctx.get(editorViewCtx)) };
}

it("stores the last active selection and restores a valid caret without stealing focus", async () => {
  const { view } = await open();
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
  window.dispatchEvent(new Event("pagehide"));
  expect(localStorage.getItem("caret")).toBe("5");
  const { view: resumed } = await open();
  expect(resumed.state.selection.head).toBe(5);
  expect(resumed.hasFocus()).toBe(false);
  const { view: shorter } = await open("a");
  expect(shorter.state.selection.head).toBe(1);
});

it("keeps the new source caret when replacing the article rebuilds the editor plugins", async () => {
  localStorage.setItem("caret", "4");
  const { editor, view } = await open();
  expect(view.state.selection.head).toBe(4);
  const changed = "abcXYZdef";
  editor.replaceMarkdown(changed, { returningFromSource: true });
  editor.restoreSourceCaret(changed, 6, { scrollTop: 0 });
  await Promise.resolve();
  expect(view.state.selection.head).toBe(7);
});
