// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";
import { sections } from "@/components/knowledge/editor/outline-sections";

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();
let editor: MarkdownEditor;
afterEach(async () => {
  await editor?.destroy();
  document.body.innerHTML = "";
  localStorage.clear();
});

async function setup(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const slash = slashCommands();
  editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: slash.plugins, configure: slash.configure });
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return view;
}

it("counts headings in quotes for anchor numbering but only lists top-level headings", async () => {
  const view = await setup("> ## A\n\n## A\n\n### Child");
  expect(sections(view.state.doc)).toEqual([
    { slug: "a-1", text: "A", depth: 2 },
    { slug: "child", text: "Child", depth: 3 },
  ]);
});

it("inserts a portable /toc with disambiguated headings as one undoable change", async () => {
  const view = await setup("Intro\n\n## A\n\n## A");
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6)).insertText("/toc"));
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  expect(editor.getMarkdown()).toContain("[A](#a-1)");
  undo(view.state, view.dispatch);
  expect(view.state.doc.textContent).toBe("/tocAA");
});

it("keeps the outline key across prose changes and invalidates nested, reordered and renamed headings", async () => {
  await setup("Intro\n\n> ## A\n\n## A\n\n### B");
  const initial = editor.headingKey();
  editor.replaceMarkdown("A new paragraph\n\n> ## A\n\n## A\n\n### B");
  expect(editor.headingKey()).toBe(initial);
  for (const changed of ["> ## C\n\n## A\n\n### B", "> ## A\n\n### B\n\n## A", "> ## A\n\n## A\n\n## B", "No headings"]) {
    editor.replaceMarkdown(changed);
    expect(editor.headingKey()).not.toBe(initial);
  }
});

it("shows a bound page label in /toc and retains the matching anchor", async () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const view = await setup(`# See [[kh:doc:${id}|Runbook]]`);
  expect(sections(view.state.doc)[0]).toMatchObject({ text: "See Runbook", slug: `see-khdoc${id}runbook` });
});
