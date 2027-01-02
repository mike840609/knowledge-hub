// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), toast: vi.fn(), request: vi.fn(), download: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }),
  usePathname: () => "/w/w1/knowledge/s1/d1",
  useParams: () => ({ workspaceId: "w1" }),
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => mocks.toast, RetryableUndoError: class RetryableUndoError extends Error {} }));
vi.mock("@/components/workspaces/governance-error", () => ({
  governanceRequest: mocks.request,
  governanceFailure: (error: unknown) => ({ code: "TEST_REFUSAL", message: (error as Error).message }),
}));
vi.mock("@/lib/start-download", () => ({ startDownload: mocks.download }));

import { useActionRunner } from "@/components/actions/action-menu";
import { availableActions, type Action, type ActionId } from "@/components/actions/action-registry";
import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "@/components/knowledge/document-flush";

const PAGE = "/w/w1/knowledge/s1/d1";
let run!: (action: Action) => void;
function Harness() {
  run = useActionRunner({ workspaceId: "w1", onToggleFavorite: () => {} });
  return null;
}

let root: Root;
let container: HTMLElement;
/** Settles the open editor's save. */
let save: { finish: () => void; fail: () => void };
let saves = 0;
const answer = (event: Event) => {
  const { documentId, wait } = (event as CustomEvent<DocumentFlushRequest>).detail;
  if (documentId === "d1") saves += 1;
  if (documentId === "d1") wait(new Promise<void>((resolve, reject) => { save = { finish: resolve, fail: () => reject(new Error("conflict")) }; }));
};
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const mock of Object.values(mocks)) mock.mockReset();
  saves = 0;
  mocks.request.mockResolvedValue({ documentId: "copy", backlinks: null });
  window.history.replaceState(null, "", PAGE);
  window.addEventListener(DOCUMENT_FLUSH_EVENT, answer);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => {
  window.removeEventListener(DOCUMENT_FLUSH_EVENT, answer);
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const actions = availableActions({
  workspaceId: "w1",
  can: { canSearch: true, canWrite: true, canImport: true, canInspectSources: true },
  confirmed: true,
  isPersonalOwner: true,
  target: { documentId: "d1", sourceId: "s1", label: "Plan", ownership: "HUB_MANAGED", status: "ACTIVE", sourceStatus: "ACTIVE", revision: "CURRENT", favorite: false, showsImages: true },
});
async function choose(id: ActionId) {
  const action = actions.find(item => item.id === id);
  if (!action) throw new Error(`${id} is not offered.`);
  await act(async () => run(action));
}
const happened = () => mocks.request.mock.calls.length + mocks.push.mock.calls.length + mocks.download.mock.calls.length;

const CASES: { id: ActionId; done: string; expected: () => void }[] = [
  { id: "document.duplicate", done: "duplicated", expected: () => expect(mocks.request).toHaveBeenCalledWith("/api/documents/d1/duplicate", "POST") },
  { id: "document.archive", done: "archived", expected: () => expect(mocks.request).toHaveBeenCalledWith("/api/documents/d1/archive", "POST") },
  { id: "document.export", done: "downloaded", expected: () => expect(mocks.download).toHaveBeenCalledWith("/api/documents/d1/export") },
  { id: "document.export-images", done: "downloaded", expected: () => expect(mocks.download).toHaveBeenCalledWith("/api/documents/d1/export?images=1") },
  { id: "document.agent-context", done: "copied for an agent", expected: () => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining("/agent-context?document=d1")) },
];
describe.each(CASES)("$id on a page with unsaved words", ({ id, done, expected }) => {
  it("does nothing until they are saved, then goes on", async () => {
    await choose(id);
    expect(happened()).toBe(0);
    await act(async () => save.finish());
    expected();
  });
  it("does not happen when they cannot be saved, and says so", async () => {
    await choose(id);
    await act(async () => save.fail());
    expect(happened()).toBe(0);
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({
      message: `Your latest changes to this page could not be saved, so it was not ${done}. Save or discard them, then try again.`,
      tone: "danger",
    });
  });
});

describe.each(CASES)("$id chosen again while it waits", ({ id, expected }) => {
  it("happens once, and can be chosen again afterwards", async () => {
    await choose(id);
    await choose(id);
    expect(saves).toBe(1);
    await act(async () => save.finish());
    expected();
    expect(happened()).toBe(id === "document.duplicate" || id === "document.archive" ? 2 : 1);
    await choose(id);
    expect(saves).toBe(2);
  });
  it("can be chosen again after a refusal", async () => {
    await choose(id);
    await act(async () => save.fail());
    await choose(id);
    await act(async () => save.finish());
    expected();
  });
  it("says what it waits for when that takes long, and nothing when it does not", async () => {
    vi.useFakeTimers();
    try {
      await choose(id);
      await act(async () => vi.advanceTimersByTime(500));
      expect(mocks.toast).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(500));
      expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({ message: "Saving your latest changes first…" });
      await act(async () => save.finish());
      expected();
    } finally { vi.useRealTimers(); }
  });
});

it("an archived page gives way to the one beside it", async () => {
  await choose("document.archive");
  await act(async () => save.finish());
  expect(mocks.push).toHaveBeenCalledWith("/w/w1/knowledge/s1?near=d1");
});

describe("a reader who leaves while the save is on its way", () => {
  it("still has the page archived, and is not taken from where they went", async () => {
    await choose("document.archive");
    window.history.replaceState(null, "", "/w/w1/knowledge/s1/elsewhere");
    await act(async () => save.finish());
    expect(mocks.request).toHaveBeenCalledWith("/api/documents/d1/archive", "POST");
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it("has the copy made, and is told, but is not taken to it", async () => {
    await choose("document.duplicate");
    window.history.replaceState(null, "", "/w/w1/knowledge/s1/elsewhere");
    await act(async () => save.finish());
    expect(mocks.request).toHaveBeenCalledWith("/api/documents/d1/duplicate", "POST");
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ message: "Duplicated “Plan”." }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
  });
  it("is not taken to Copy for Agent", async () => {
    await choose("document.agent-context");
    window.history.replaceState(null, "", "/w/w1/knowledge/s1/elsewhere");
    await act(async () => save.finish());
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
