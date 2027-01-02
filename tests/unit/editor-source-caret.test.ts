// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";

let editor: MarkdownEditor;
afterEach(async () => {
  await editor.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function open(markdown: string) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  const onUserEdit = vi.fn();
  editor = await createMarkdownEditor({
    root: document.body.appendChild(document.createElement("div")), markdown,
    className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit, onMarkdown: () => {}, allowImage: () => false,
  });
  return { view: editor.action(ctx => ctx.get(editorViewCtx)), onUserEdit };
}

it("maps the rendered caret to the matching occurrence in noncanonical source", async () => {
  const markdown = "# Heading\n\nSame words\n\n\nSame __words__ here\n\nLast";
  const { view, onUserEdit } = await open(markdown);
  const pos = view.state.doc.child(0).nodeSize + view.state.doc.child(1).nodeSize + 1 + "Same wo".length;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  const offset = editor.sourceOffset(markdown);
  expect(offset).toBe(markdown.lastIndexOf("words") + 2);
  editor.replaceMarkdown(markdown);
  editor.restoreSourceCaret(markdown, offset);
  expect(view.state.selection.head).toBe(pos);
  expect(onUserEdit).not.toHaveBeenCalled();
});

it("uses the edited source and respects list markers, nested text and fences", async () => {
  const { view, onUserEdit } = await open("Original");
  const markdown = "First\n\n- one\n- two\n\n~~~js\nfirst line\nsecond line\n~~~\n\nLast";
  editor.replaceMarkdown(markdown);
  for (const text of ["two", "second line"]) {
    const offset = markdown.indexOf(text) + 2;
    editor.restoreSourceCaret(markdown, offset);
    expect(view.state.selection.$head.parent.textContent).toContain(text);
    expect(editor.sourceOffset(markdown)).toBe(offset);
  }
  expect(onUserEdit).not.toHaveBeenCalled();
});

it("keeps a source caret on a heading marker in the heading", async () => {
  const markdown = "First\n\n###### Heading\n\nLast";
  const { view } = await open(markdown);
  editor.restoreSourceCaret(markdown, markdown.indexOf("#"));
  expect(view.state.selection.$head.parent.textContent).toBe("Heading");
});

it.each([
  ["![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)", ""],
  ["![Chart][pic]", "\n\n[pic]: /chart.png"],
])("maps both sides of %s between editing modes, including repeated alt text", async (image, definition) => {
  const markdown = image + "Chart" + image + definition;
  const { view } = await open(markdown);
  for (const [pos, offset] of [[1, 0], [2, image.length], [7, image.length + 5], [8, image.length * 2 + 5]]) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    expect(editor.sourceOffset(markdown)).toBe(offset);
    editor.restoreSourceCaret(markdown, offset);
    expect(view.state.selection.head).toBe(pos);
  }
});

it("preserves the editor document on a source round trip unless either side changed", async () => {
  const markdown = "Original **body**";
  const { view } = await open(markdown);
  const doc = view.state.doc;
  const offset = editor.sourceOffset(markdown);
  editor.replaceMarkdown(markdown, { returningFromSource: true });
  editor.restoreSourceCaret(markdown, offset);
  expect(view.state.doc).toBe(doc);

  editor.sourceOffset(markdown);
  editor.replaceMarkdown("Different", { returningFromSource: true });
  expect(view.state.doc.textContent).toBe("Different");
  editor.sourceOffset("Different");
  view.dispatch(view.state.tr.insertText("x", 1));
  editor.replaceMarkdown("Different", { returningFromSource: true });
  expect(view.state.doc.textContent).toBe("Different");
});

it.each([
  ["", " A &amp; B", 0],
  ["A &amp; B ", "", 4],
  ["A &amp; B ", " C &amp; D", 4],
] as const)("maps a long paragraph with encoded punctuation on either side (%s, %s)", async (prefix, suffix, extra) => {
  const markdown = prefix + "A long sentence. ".repeat(120) + "End" + suffix;
  const { view } = await open(markdown);
  const offset = prefix.length + 1250;
  editor.restoreSourceCaret(markdown, offset);
  expect(view.state.selection.head).toBe(offset - extra + 1);
  expect(editor.sourceOffset(markdown)).toBe(offset);
});

it("distinguishes literal and encoded copies of the same label around a long passage", async () => {
  const body = " A long sentence.".repeat(120);
  const markdown = "**AT&T**" + body + " **AT&amp;T**";
  const { view } = await open(markdown);
  const pos = 1 + "AT&T".length + 1250;
  const offset = "**AT&T**".length + 1250;
  expect(editor.sourceOffset(markdown, pos)).toBe(offset);
  editor.restoreSourceCaret(markdown, offset);
  expect(view.state.selection.head).toBe(pos);
});
