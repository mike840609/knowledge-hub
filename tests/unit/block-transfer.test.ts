// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { redo, undo } from "@milkdown/kit/prose/history";
import { afterEach, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { blockGutter } from "@/components/knowledge/editor/block-gutter";
import { transferBlocks } from "@/components/knowledge/editor/block-transfer";
import { sequenceOf } from "@/components/knowledge/editor/block-sequence";

const origin = { workspaceId: "ws", documentId: "source" };
const destination = { documentId: "dest", sourceId: "folder", title: "Other" };
const page = { ...destination, workspaceId: "ws", revisionId: "revision1", markdown: "Keep this", editHref: "/edit" };
let editor: MarkdownEditor;
async function open(markdown = "First\n\nSecond\n\nThird") {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  editor = await createMarkdownEditor({
    root: document.body.appendChild(document.createElement("div")), markdown, className: "kh-editor",
    editable: true, ariaLabel: "Content", onMarkdown: () => {}, onUserEdit: () => {}, allowImage: () => false,
    extraPlugins: [blockGutter(undefined, () => "/w/ws/knowledge/folder/source")],
  });
  const ctx = editor.action(context => context);
  const view = ctx.get(editorViewCtx);
  const blocks = sequenceOf(view.state.doc, 0).slice(0, 2);
  return { ctx, view, blocks };
}
afterEach(async () => {
  if (editor) await editor.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
it("appends a block range to the expected revision and keeps its deletion undoable", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({ revisionId: "new" }));
  vi.stubGlobal("fetch", fetch);
  const { ctx, view, blocks } = await open();
  await transferBlocks(ctx, view, blocks, origin, "Move", destination);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ expectedCurrentRevisionId: "revision1", markdown: "Keep this\n\nFirst\n\nSecond\n" });
  expect(view.state.doc.textContent).toBe("Third");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.textContent).toBe("FirstSecondThird");
});
it("preserves list wrappers when copying and leaves the original intact", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({ revisionId: "new" }));
  vi.stubGlobal("fetch", fetch);
  const { ctx, view, blocks } = await open("- First\n- Second\n- Third");
  await transferBlocks(ctx, view, blocks, origin, "Copy", destination);
  expect(JSON.parse(fetch.mock.calls[1][1].body).markdown).toMatch(/[-*] First\n[-*] Second/);
  expect(view.state.doc.textContent).toBe("FirstSecondThird");
});
it("keeps the source when a revision conflict prevents the append", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({error:{code:"REVISION_CONFLICT",message:"Conflict"}},{status:409})));
  const { ctx, view, blocks } = await open();
  await expect(transferBlocks(ctx, view, blocks, origin, "Move", destination)).rejects.toThrow("Conflict");
  expect(view.state.doc.textContent).toBe("FirstSecondThird");
});
it("never removes a changed source when the destination finishes saving", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({ revisionId: "new" })));
  const { ctx, view, blocks } = await open();
  const transfer = transferBlocks(ctx, view, blocks, origin, "Move", destination);
  view.dispatch(view.state.tr.insertText("Additional ", 1));
  expect(await transfer).toBe(false);
  expect(view.state.doc.textContent).toBe("Additional FirstSecondThird");
});
it("turns blocks into an exact link even when a second note has the same name", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(destination)));
  const { ctx, view, blocks } = await open();
  await transferBlocks(ctx, view, blocks, origin, "Turn into page", "Other");
  expect(editor.getMarkdown()).toContain("[Other](/w/ws/knowledge/folder/dest)");
  expect(view.state.doc.textContent).toBe("OtherThird");
});

it.each(["> quotation", "| First | Second |\n| --- | --- |\n| One | Two |", "<details open>\n<summary>Open</summary>\n\nInside\n\n</details>"])("keeps %s anchored across save and reload", async markdown => {
  const id = "kh-block-0f50db58-66f7-4d2b-b718-d65fc0dd56d8";
  const { view } = await open("<!-- " + id + " -->\n\n" + markdown);
  expect(view.state.doc.firstChild?.attrs.blockId).toBe(id);
  const saved = editor.getMarkdown();
  expect(saved).toContain(id);
  editor.replaceMarkdown(saved);
  expect(view.state.doc.firstChild?.attrs.blockId).toBe(id);
});

it("collapses nested toggles in one undo step", async () => {
  const { view } = await open("<details open>\n<summary>Outer</summary>\n\n<details open>\n<summary>Inner</summary>\n\nBody\n\n</details>\n\n</details>");
  view.focus();
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", altKey: true, bubbles: true, cancelable: true }));
  document.querySelector<HTMLButtonElement>('button[aria-label="Move block"]')!.click();
  const menu = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  menu.find(item => item.textContent === "Collapse all toggles")!.click();
  expect(editor.getMarkdown()).not.toContain("<details open>");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown().match(/<details open>/g)).toHaveLength(2);
});

async function moveWithToast() {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ revisionId: "appended", changed: true }));
  vi.stubGlobal("fetch", fetch);
  const { ctx, view, blocks } = await open();
  const notify = vi.fn<(request: import("@/components/ui/toast").ToastRequest) => void>();
  const saveSource = vi.fn<(markdown: string) => Promise<string>>().mockResolvedValueOnce("removed");
  const sourceCurrent = vi.fn().mockReturnValue(true);
  await transferBlocks(ctx, view, blocks, origin, "Move", destination, { notify, saveSource, sourceCurrent });
  const toast = notify.mock.calls[0][0];
  return { fetch, view, toast, saveSource, sourceCurrent };
}

const removed = { ...page, documentId: origin.documentId, revisionId: "removed", markdown: "Third\n" };
const appended = { ...page, revisionId: "appended", markdown: "Keep this\n\nFirst\n\nSecond\n" };

it("offers the exact destination and waits for durable source restoration before reverting the append", async () => {
  const { toast, saveSource, fetch, view } = await moveWithToast();
  expect(toast.link).toEqual({ href: "/w/ws/knowledge/folder/dest", label: "Open destination" });
  expect(saveSource).toHaveBeenCalledWith("Third\n");
  fetch.mockResolvedValueOnce(Response.json(removed)).mockResolvedValueOnce(Response.json(appended))
    .mockResolvedValueOnce(Response.json({ revisionId: "reverted" }));
  let acknowledge!: (revision: string) => void;
  saveSource.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
  const reversing = toast.undo!.run();
  await vi.waitFor(() => expect(saveSource).toHaveBeenCalledWith("First\n\nSecond\n\nThird\n"));
  expect(view.state.doc.textContent).toBe("FirstSecondThird");
  expect(fetch).toHaveBeenCalledTimes(4);
  acknowledge("restored");
  await reversing;
  expect(redo(view.state, view.dispatch)).toBe(false);
  expect(fetch.mock.calls[4][0]).toBe("/api/documents/dest");
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({
    title: "Other", markdown: "Keep this", expectedCurrentRevisionId: "appended",
  });
});

it.each(["source", "destination"])("refuses undo when the remote %s changed", async changed => {
  const { toast, saveSource, fetch, view } = await moveWithToast();
  fetch.mockResolvedValueOnce(Response.json(changed === "source" ? { ...removed, revisionId: "other" } : removed))
    .mockResolvedValueOnce(Response.json(changed === "destination" ? { ...appended, revisionId: "other" } : appended));
  await expect(toast.undo!.run()).rejects.toThrow();
  expect(view.state.doc.textContent).toBe("Third");
  expect(saveSource).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("never consumes an intervening local edit", async () => {
  const { toast, fetch, view } = await moveWithToast();
  view.dispatch(view.state.tr.insertText("New ", 1));
  await expect(toast.undo!.run()).rejects.toThrow();
  expect(view.state.doc.textContent).toBe("New Third");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps the destination intact if saving the restored source fails", async () => {
  const { toast, fetch, saveSource } = await moveWithToast();
  fetch.mockResolvedValueOnce(Response.json(removed)).mockResolvedValueOnce(Response.json(appended));
  saveSource.mockRejectedValueOnce(new Error("Conflict"));
  await expect(toast.undo!.run()).rejects.toThrow("Conflict");
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("does not claim an identical concurrent append as our move", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ revisionId: "another-writer", changed: false })));
  const { ctx, view, blocks } = await open();
  await expect(transferBlocks(ctx, view, blocks, origin, "Move", destination)).rejects.toThrow();
  expect(view.state.doc.textContent).toBe("FirstSecondThird");
});

it("uses the active shell when the editor's short URL has no workspace segment", async () => {
  const { blockOrigin } = await import("@/components/knowledge/editor/block-transfer");
  const shell = document.createElement("main");
  shell.id = "kh-workspace-main";
  shell.dataset.workspaceId = "0199f100-0000-7000-8000-000000000001";
  document.body.append(shell);
  try {
    expect(blockOrigin("/d/AZLzpFtsfY6fASNFZ4mrzQ")).toEqual({
      workspaceId: shell.dataset.workspaceId, documentId: "0192f3a4-5b6c-7d8e-9f01-23456789abcd",
    });
    expect(blockOrigin("/s/bxwsnkxeS4qdLjobLD1OXw")).toBeNull();
  } finally {
    shell.remove();
  }
});
