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
  return editor.action(ctx => ctx.get(editorViewCtx));
}

it("stores the last active selection and restores a valid caret without stealing focus", async () => {
  const view = await open();
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
  window.dispatchEvent(new Event("pagehide"));
  expect(localStorage.getItem("caret")).toBe("5");
  const resumed = await open();
  expect(resumed.state.selection.head).toBe(5);
  expect(resumed.hasFocus()).toBe(false);
  const shorter = await open("a");
  expect(shorter.state.selection.head).toBe(1);
});
