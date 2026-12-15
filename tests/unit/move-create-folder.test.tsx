// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MoveDialogHost } from "@/components/knowledge/move-dialog-host";
import { requestMove } from "@/components/knowledge/move-request";

const createFolder = vi.fn(async () => ({ ok: true, treeNodeId: "new" }));
const moveNode = vi.fn(async () => ({ ok: true }));
vi.mock("@/components/knowledge/use-tree-mutations", () => ({ useTreeMutations: () => ({ createFolder, moveNode }) }));

it("moves into the created id and remembers the successful destination", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const collections = [{ source: { id: "s" }, tree: [
    { id: "n", type: "document", label: "Note", documentId: "d", parentId: null, position: 0 },
  ] }];
  try {
    await act(async () => root.render(<MoveDialogHost userId="me" workspaceId="w" collections={collections as never} />));
    await act(async () => requestMove({ sourceId: "s", node: { type: "document", documentId: "d" }, label: "Note" }));
    await act(async () => { await vi.dynamicImportSettled(); });
    const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Research");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const click = (label: string) => act(async () => [...document.querySelectorAll("button")].find(el => el.textContent === label)!.click());
    await click("New folder…");
    await click("Create and move");
    expect(createFolder).toHaveBeenCalledWith({ name: "Research", parentId: null, sourceId: "s" });
    expect(moveNode).toHaveBeenCalledWith(expect.objectContaining({ to: { parentId: "new", label: "Research" } }));
    expect(localStorage.getItem("kh:move:me:w:s")).toBe('["new"]');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
