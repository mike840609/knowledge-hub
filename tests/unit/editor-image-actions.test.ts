// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { expect, it, vi } from "vitest";
import { createMarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { imageActions } from "@/components/knowledge/editor/image-actions";

it("keeps ordinary typing out of the image UI and clears an active target once", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  const show = vi.fn();
  const editor = await createMarkdownEditor({
    root, markdown: "Text\n\n![Chart](/api/assets/0199f000-0000-7000-8000-000000000019)",
    className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => true,
    extraPlugins: [imageActions(show)],
  });
  try {
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const type = () => view.dispatch(view.state.tr.insertText("x", 1));
    for (let i = 0; i < 40; i++) type();
    expect(show).not.toHaveBeenCalled();

    const image = view.dom.querySelector("img[data-kh-src]")!;
    image.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ element: image }));
    type();
    type();
    expect(show).toHaveBeenLastCalledWith(null);
    expect(show).toHaveBeenCalledTimes(2);

    const pos = view.posAtDOM(image, 0);
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ element: image, pos }));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    type();
    expect(show).toHaveBeenLastCalledWith(null);
    expect(show).toHaveBeenCalledTimes(4);
  } finally {
    await editor.destroy();
    root.remove();
  }
});
