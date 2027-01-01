// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { expect, it, vi } from "vitest";
import { createMarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { imageActions, type ImageTarget } from "@/components/knowledge/editor/image-actions";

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

it("follows each image that is being replaced, whichever arrives first and even while a word is being composed", async () => {
  const asset = (number: number) => "/api/assets/0199f000-0000-7000-8000-00000000001" + number;
  const root = document.body.appendChild(document.createElement("div"));
  let target: ImageTarget | null = null;
  const editor = await createMarkdownEditor({
    root, markdown: `Text ![One](${asset(1)})\n\n![Two](${asset(2)})\n\n![Three](${asset(3)})`,
    className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit: () => {}, allowImage: () => true, extraPlugins: [imageActions(next => { target = next; })],
  });
  try {
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const [one, two, three] = Array.from(view.dom.querySelectorAll("img[data-kh-src]"), image => {
      image.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      return target!.prepareReplacement();
    });
    const places = () => [one, two, three].map(({ position }) => position());
    expect(places()).toEqual([6, 9, 12]);
    view.dispatch(view.state.tr.insertText("My ", 1));
    view.dispatch(view.state.tr.delete(12, 13));
    expect(places()).toEqual([9, null, 14]);
    vi.spyOn(view, "composing", "get").mockReturnValue(true);
    const image = (number: number) => [{ url: asset(number), alt: "New" }];
    expect([three(image(6)), two(image(5)), one(image(4)), one(image(7))]).toEqual([true, false, true, false]);
    expect(editor.getMarkdown()).toContain(`My Text ![One](${asset(4)})`);
    expect(editor.getMarkdown()).toContain(`![Three](${asset(6)})`);
    expect(places()).toEqual([null, null, null]);
  } finally {
    await editor.destroy();
    root.remove();
  }
});
