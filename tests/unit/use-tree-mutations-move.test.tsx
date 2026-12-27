// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  toast: vi.fn(),
  request: vi.fn(async () => undefined),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }),
  useParams: () => ({ workspaceId: "w1" }),
}));
// The real hook reads the provider; without one it throws, and the test only wants the request it makes.
vi.mock("@/components/ui/toast", () => ({ useToast: () => mocks.toast, RetryableUndoError: class RetryableUndoError extends Error {} }));
vi.mock("@/components/workspaces/governance-error", () => ({
  governanceRequest: mocks.request,
  // A code organizeFailure has no sentence for, so the server's own words come through.
  governanceFailure: (error: unknown) => ({ code: "TEST_REFUSAL", message: (error as Error).message }),
}));

import { useTreeMutations, type MoveNodeInput, type TreeMutations } from "@/components/knowledge/use-tree-mutations";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const request = mocks.request;
const toast = mocks.toast;

/** The hook needs a component to live in; this one hands its `moveNode` to the test. */
const harness: { archiveDocument?: TreeMutations["archiveDocument"]; moveNode: TreeMutations["moveNode"] | null; reorderNode: TreeMutations["reorderNode"] | null } = { moveNode: null, reorderNode: null };

function Harness({ workspaceId }: { workspaceId?: string }) {
  const mutations = useTreeMutations(workspaceId);
  harness.archiveDocument = mutations.archiveDocument;
  harness.moveNode = mutations.moveNode;
  harness.reorderNode = mutations.reorderNode;
  return null;
}

let root: Root;
let container: HTMLElement;
beforeEach(async () => {
  request.mockReset().mockResolvedValue(undefined);
  toast.mockReset();
  mocks.refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ tree: [] })));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  harness.moveNode = null;
  harness.reorderNode = null;
  vi.unstubAllGlobals();
});

function move(input: MoveNodeInput, report?: "dialog" | "toast") {
  if (!harness.moveNode) throw new Error("The harness did not render.");
  return harness.moveNode(input, report);
}

const input: MoveNodeInput = {
  sourceId: "s1",
  nodeId: "n1",
  label: "B",
  from: { parentId: null, position: 0 },
  to: { parentId: "f1", label: "F" },
};

function reorder(nodeId = "n2") {
  if (!harness.reorderNode) throw new Error("The harness did not render.");
  return harness.reorderNode({ sourceId: input.sourceId!, nodeId, position: 0 });
}

describe("source-scoped arrangement writes", () => {
  it("refreshes the sidebar's explicit workspace after a move", async () => {
    await act(async () => root.render(<Harness workspaceId="sidebar-workspace" />));
    expect((await move(input)).ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/workspaces/sidebar-workspace/sources/s1/tree", expect.objectContaining({ cache: "no-store" }));
  });

  it("keeps the source locked after PATCH until the authoritative tree is retrieved", async () => {
    let finishRead!: (response: Response) => void;
    const fetchTree = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRead = resolve; }))
      .mockImplementation(async () => Response.json({ tree: [] }));
    vi.stubGlobal("fetch", fetchTree);
    const first = move(input);
    // Wait for the successful PATCH to begin a source-specific post-write GET.
    await act(async () => { await Promise.resolve(); });
    expect(fetchTree).toHaveBeenCalledWith("/api/workspaces/w1/sources/s1/tree", expect.objectContaining({ cache: "no-store" }));
    expect(await move({ ...input, nodeId: "n2" })).toEqual({ ok: false, message: "A tree change is still in progress." });
    await act(async () => { finishRead(Response.json({ tree: [] })); await first; });
    expect((await move({ ...input, nodeId: "n3" })).ok).toBe(true);
  });

  it("does not release the source lease while its owning component is unmounted after PATCH", async () => {
    let finishRead!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finishRead = resolve; })));
    const first = move(input);
    await act(async () => { await Promise.resolve(); });
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<Harness />));
    expect((await move({ ...input, nodeId: "n2" })).ok).toBe(false);
    await act(async () => { finishRead(Response.json({ tree: [] })); await first; });
  });

  it("blocks a dialog move while the tree has a pending keyboard reorder", async () => {
    let finish!: () => void;
    request.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finish = () => resolve(undefined); }));
    const first = reorder();
    const second = await move(input, "dialog");
    expect(second).toEqual({ ok: false, message: "A tree change is still in progress." });
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await first; });
    expect((await move(input, "dialog")).ok).toBe(true);
  });

  it("blocks Undo from issuing a competing PATCH during another arrangement", async () => {
    await move(input);
    const undo = toast.mock.calls[0][0].undo as { run: () => Promise<void> };
    let finish!: () => void;
    request.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finish = () => resolve(undefined); }));
    const first = reorder();
    await expect(undo.run()).rejects.toThrow("A tree change is still in progress.");
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { finish(); await first; });
    await undo.run();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("does not send another PATCH for one source while a prior move is unresolved", async () => {
    let finishFirst!: () => void;
    request.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finishFirst = () => resolve(undefined); }));
    const first = move({ ...input, sourceId: "s1" });
    expect(request).toHaveBeenCalledTimes(1);
    const second = await move({ ...input, sourceId: "s1", nodeId: "n2" });
    expect(second.ok).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { finishFirst(); await first; });
    const third = await move({ ...input, sourceId: "s1", nodeId: "n3" });
    expect(third.ok).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("keeps the source write lease even when the owning Sidebar remounts", async () => {
    let finishFirst!: () => void;
    request.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finishFirst = () => resolve(undefined); }));
    const first = move({ ...input, sourceId: "s1" });
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<Harness />));
    const second = await move({ ...input, sourceId: "s1", nodeId: "n2" });
    expect(second.ok).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { finishFirst(); await first; });
    expect((await move({ ...input, sourceId: "s1", nodeId: "n3" })).ok).toBe(true);
  });

  it("allows independent source writes while another source has a pending PATCH", async () => {
    let finishFirst!: () => void;
    request.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finishFirst = () => resolve(undefined); }));
    const first = move({ ...input, sourceId: "s1" });
    const second = await move({ ...input, sourceId: "s2", nodeId: "n2" });
    expect(second.ok).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { finishFirst(); await first; });
  });
});

describe("the move request", () => {
  it("sends the destination position when there is one, and omits it when there is not", async () => {
    await move({ ...input, to: { parentId: "f1", label: "F", position: 2 } });
    expect(request).toHaveBeenCalledWith("/api/tree-nodes/n1", "PATCH", { parentId: "f1", position: 2 });
    await move(input);
    expect(request).toHaveBeenLastCalledWith("/api/tree-nodes/n1", "PATCH", { parentId: "f1" });
  });

  it("toasts a refusal only when the drag surface asks it to", async () => {
    request.mockRejectedValueOnce(new Error("no"));
    expect(await move(input, "dialog")).toEqual({ ok: false, message: "no" });
    expect(toast).not.toHaveBeenCalled();
    request.mockRejectedValueOnce(new Error("no"));
    expect(await move(input, "toast")).toEqual({ ok: false, message: "no" });
    expect(toast).toHaveBeenCalledWith({ message: "no", tone: "danger" });
  });

  it("toasts where it went, with an Undo that puts it back where it was", async () => {
    await move({ ...input, to: { parentId: "f1", label: "F", position: 2 } });

    expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      message: "Moved “B” to “F”.",
      undo: expect.objectContaining({ label: "Undo" }),
    }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    const undo = toast.mock.calls[0][0].undo as { run: () => Promise<void> };
    await undo.run();
    expect(request).toHaveBeenLastCalledWith("/api/tree-nodes/n1", "PATCH", { parentId: null, position: 0 });
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });
});

it("leaves an archived note even when a scoped deployment opened it via a personal alias", async () => {
  const previous = window.location.pathname;
  try {
    window.history.replaceState(null, "", "/d/AZLzpFtsfY6fASNFZ4mrzQ");
    await act(async () => root.render(<Harness workspaceId="w1" />));
    await act(async () => harness.archiveDocument!({
      documentId: "0192f3a4-5b6c-7d8e-9f01-23456789abcd", sourceId: "s1", title: "Note",
    }));
    expect(mocks.push).toHaveBeenCalledWith("/w/w1/knowledge/s1?near=0192f3a4-5b6c-7d8e-9f01-23456789abcd");
  } finally {
    window.history.replaceState(null, "", previous);
  }
});
