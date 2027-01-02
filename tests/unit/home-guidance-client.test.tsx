// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PersonalHome } from "@/components/knowledge/personal-home";
import { QuickSearch } from "@/components/search/quick-search";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/w/ws/home",
  useParams: () => ({ workspaceId: "ws" }),
}));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({
    confirmed: true,
    access: { workspace: { id: "ws", type: "PERSONAL" }, actions: { canSearch: true, canWrite: true } },
  }),
}));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({
  useDocumentShortcuts: () => ({ shortcuts: { recent: [], favorites: [] }, update: () => {}, ready: true }),
  documentShortcutKey: (sourceId: string, documentId: string) => `${sourceId}:${documentId}`,
}));
vi.mock("@/components/actions/action-menu", () => ({ useActionRunner: () => () => {} }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => () => {} }));

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  router.refresh.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function renderHome(search: boolean, dismissed = false) {
  return act(async () => root.render(<>
    <QuickSearch workspaceId="ws" />
    <PersonalHome workspaceId="ws" documents={[]} drafts={[]} guidance={{
      initial: { value: { schemaVersion: 1, dismissed }, version: 1 },
      imported: true,
      progress: { read: true, search, context: true },
    }} />
  </>));
}

function searchCompleted(workspaceId: string) {
  window.dispatchEvent(new CustomEvent("kh:quick-search-complete", { detail: workspaceId }));
}

it("refreshes the open guide once on a successful palette search and collapses only when completion arrives", async () => {
  const fetch = vi.fn(async (url: string) => ({
    ok: true, json: async () => ({ hits: [], timedOut: url.endsWith("q=slow"), tooLong: false }),
  }));
  vi.stubGlobal("fetch", fetch);
  await renderHome(false);
  const details = document.querySelector<HTMLDetailsElement>('[aria-label="Get started"] details')!;
  const toggle = () => act(async () => {
    details.querySelector("summary")!.click();
    // Native details dispatches toggle on the next task.
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await toggle();
  expect(details.open).toBe(true);
  searchCompleted("other-workspace");
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
  });
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const search = async (query: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("q=" + query), expect.anything()));
    });
  };
  await search("slow");
  expect(router.refresh).not.toHaveBeenCalled();
  await search("notes");
  expect(router.refresh).toHaveBeenCalledTimes(1);
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(1);
  expect(details.open).toBe(true);
  await renderHome(true);
  expect(details.textContent).toContain("4 of 4 steps complete");
  expect(details.open).toBe(false);
  await toggle();
  await renderHome(true);
  expect(details.open).toBe(true);
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("leaves a hidden guide alone when a search succeeds", async () => {
  await renderHome(false, true);
  searchCompleted("ws");
  expect(router.refresh).not.toHaveBeenCalled();
});

it("can refresh again if an earlier success did not persist the search step", async () => {
  await renderHome(false);
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(1);

  // A failed preferences write need not fail the search itself.
  await renderHome(false);
  searchCompleted("ws");
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(2);

  await renderHome(true);
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(2);
});

it("coalesces searches during a refresh and rechecks only if the returned snapshot is stale", async () => {
  await renderHome(false);
  searchCompleted("ws");
  searchCompleted("ws");
  searchCompleted("ws");
  expect(router.refresh).toHaveBeenCalledTimes(1);

  // The second search may have saved after Home read its first snapshot.
  await renderHome(false);
  expect(router.refresh).toHaveBeenCalledTimes(2);
  await renderHome(false);
  expect(router.refresh).toHaveBeenCalledTimes(2);
});
