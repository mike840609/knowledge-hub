// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceKnowledgeNavigation } from "@/components/knowledge/workspace-knowledge-navigation";
import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "@/components/knowledge/document-flush";
import { DocumentTopbarContext, type DocumentTopbarState } from "@/components/shell/document-topbar-context";
import { WorkspaceAuthorizationContext } from "@/components/shell/use-workspace-authorization";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { KnowledgeTreeItem, SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import type { WorkspaceAccessView } from "@/server/workspace-access";

const navigation = vi.hoisted(() => ({ pathname: "/w/w/home", refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useParams: () => ({ workspaceId: "w", documentId: "other" }),
  useRouter: () => ({ refresh: navigation.refresh }),
  useSearchParams: () => new URLSearchParams(),
}));

const beta: SourceView = {
  id: "beta", name: "Beta", workspaceId: "w", sourceType: "FOLDER_SYNC",
  ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 1,
};
const notes: SourceView = { ...beta, id: "notes", name: "Notes", sourceRole: "NOTES", sourceType: "HUB", ownership: "HUB_MANAGED" };
const sources = [beta, notes];

function documentItem(documentId: string, label: string): KnowledgeTreeItem {
  return { type: "document", id: `node-${documentId}`, documentId, label, currentRevisionId: `rev-${documentId}`, parentId: null, position: 0, status: "ACTIVE" };
}

const actions: WorkspaceAccessView["actions"] = {
  canImport: false, canInspectSources: false,

  canSearch: true, canWrite: false,
};
let root: Root, host: HTMLElement, desktop: HTMLDivElement, drawer: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.pathname = "/w/w/home";
  navigation.refresh.mockClear();
  host = document.createElement("div");
  desktop = document.createElement("div");
  drawer = document.createElement("div");
  document.body.append(host, desktop, drawer);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  desktop.remove();
  drawer.remove();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function render(headers: SourceView[] | null = sources, target: HTMLElement = desktop, workspaceId = "w", overrides: Partial<WorkspaceAccessView["actions"]> = {}, reading: DocumentTopbarState | null = null) {
  const workspace = { id: workspaceId, name: "Workspace", type: "PERSONAL" as const, lifecycleState: "ACTIVE" as const };
  await act(async () => root.render(
    <WorkspaceAuthorizationContext.Provider value={{
      access: { workspace, isPersonalOwner: true, actions: { ...actions, ...overrides }, effectiveCapabilities: ["document.read"] },
      navigation: { items: [workspace] },
      confirmed: true,
      refresh: async () => {},
    }}>
      <ToastProvider>
        <TooltipProvider>
          <DocumentTopbarContext.Provider value={{ document: reading, setDocument: () => {} }}>
            <WorkspaceKnowledgeNavigation workspaceId={workspaceId} sources={headers} target={target} />
          </DocumentTopbarContext.Provider>
        </TooltipProvider>
      </ToastProvider>
    </WorkspaceAuthorizationContext.Provider>,
  ));
}

function mockTrees(resolveTree: (url: string) => Response | Promise<Response>) {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/shared-folders")) return Response.json({ folders: [], sources: [] });
    if (url.includes("/personal?view=favorites")) return Response.json([]);
    if (url.includes("/sidebar-shortcuts?")) return Response.json({ documents: [] });
    requests.push(url);
    return resolveTree(url);
  });
  return requests;
}

it("opens the active source and keeps one tree and its scroll position when moving to the drawer", async () => {
  navigation.pathname = "/w/w/knowledge/beta/doc";
  const requests = mockTrees(() => Response.json({
    tree: [documentItem("doc", "Read in Beta"), documentItem("other", "Another document")],
  }));
  await render();
  const tree = desktop.querySelector('nav[aria-label="Document tree"]')!;
  expect(tree.querySelector('[aria-current="page"]')?.getAttribute("aria-label")).toBe("Read in Beta");
  tree.scrollTop = 88;

  navigation.pathname = "/w/w/tasks/other";
  await render(sources, drawer);

  expect(desktop.childElementCount).toBe(0);
  expect(drawer.querySelector('nav[aria-label="Document tree"]')).toBe(tree);
  expect(tree.scrollTop).toBe(88);
  expect(tree.querySelector('[aria-current="page"]')).toBeNull();
  expect(requests).toEqual(["/api/workspaces/w/sources/beta/tree"]);
  expect(JSON.parse(localStorage.getItem("kh:document-shortcuts:w") ?? "{}").recent).toEqual(["beta:doc"]);
});

function knowledgeHeading() {
  const heading = [...desktop.querySelectorAll("h2")].find((h) => h.textContent === "Knowledge");
  expect(heading).toBeDefined();
  return heading!;
}

const notePath = "/w/w/knowledge/notes/doc";
const readNote = (title: string, revision: "CURRENT" | "HISTORICAL" = "CURRENT") => render(sources, desktop, "w", { canWrite: true }, {
  pathname: notePath, title, visible: false, onDetailsClick: () => {},
  target: { documentId: "doc", sourceId: "notes", label: title, ownership: "HUB_MANAGED", status: "ACTIVE", sourceStatus: "ACTIVE", revision },
});

async function shareRow(label: string) {
  await act(async () => desktop.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${label}"]`)!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === "Share link…")!.click());
  await act(async () => { await vi.dynamicImportSettled(); });
}

const shareTitle = () => document.querySelector('[role="dialog"] h2')?.textContent;

it("shares the open note under its current title while the sidebar still shows the last saved name", async () => {
  navigation.pathname = notePath;
  const links = "/api/documents/doc/share-links";
  const requests = mockTrees(url => url === links
    ? Response.json({ links: [], link: { id: "new", path: "/s/new", active: true, audience: "LINK", createdAt: "2026-11-01T00:00:00Z" } })
    : Response.json({ tree: [documentItem("doc", "Old name")] }));
  await readNote("Renamed note");
  await shareRow("Old name");
  expect(shareTitle()).toBe("Share link for Renamed note");

  // A newer editor snapshot can arrive after the menu opened. It changes only the name.
  await readNote("Final name");
  expect(shareTitle()).toBe("Share link for Final name");
  let finish!: () => void;
  const saving = new Promise<void>(resolve => { finish = resolve; });
  const editor = (event: Event) => {
    const request = (event as CustomEvent<DocumentFlushRequest>).detail;
    if (request.documentId === "doc") request.wait(saving);
  };
  window.addEventListener(DOCUMENT_FLUSH_EVENT, editor);
  try {
    await act(async () => { document.querySelector<HTMLFormElement>('[role="dialog"] form')!.requestSubmit(); });
    expect(requests.filter(url => url === links)).toHaveLength(1);
    await act(async () => { finish(); });
    expect(requests.filter(url => url === links)).toHaveLength(2);
    expect(shareTitle()).toBe("Share link for Final name");
  } finally { window.removeEventListener(DOCUMENT_FLUSH_EVENT, editor); }
});

it.each([
  [notePath, "CURRENT", "Other note"],
  [notePath, "HISTORICAL", "Saved name"],
  ["/w/w/home", "CURRENT", "Saved name"],
] as const)("keeps the row name for %s with a %s view when sharing %s", async (pathname, revision, label) => {
  navigation.pathname = pathname;
  mockTrees(url => Response.json(url.endsWith("/share-links") ? { links: [] } : {
    tree: [documentItem("doc", "Saved name"), documentItem("other", "Other note")],
  }));
  await readNote("Unrelated title", revision);
  await shareRow(label);
  expect(shareTitle()).toBe(`Share link for ${label}`);
});

it("keeps the Knowledge heading while source headers fail and recover", async () => {
  navigation.pathname = "/w/w/graph";
  const requests = mockTrees(() => Response.json({ tree: [] }));
  await render(null);
  const heading = knowledgeHeading();
  expect(desktop.querySelector('[role="status"]')?.textContent).toContain("Sources could not be loaded");
  await act(async () => [...desktop.querySelectorAll("button")].find((button) => button.textContent === "Retry")!.click());
  expect(navigation.refresh).toHaveBeenCalledOnce();
  expect(requests).toEqual([]);
  await render([]);
  expect(desktop.contains(heading)).toBe(true);
  expect(desktop.textContent).not.toContain("Sources could not be loaded");
});

it("leaves the page destinations to the primary navigation", async () => {
  navigation.pathname = "/w/w/graph";
  await render([]);
  expect(desktop.querySelector('a[href="/w/w/graph"]')).toBeNull();
});

it("fetches only Notes by default and refreshes its visible rows after a new header snapshot", async () => {
  let finishRefresh!: (response: Response) => void;
  const refreshed = new Promise<Response>((resolve) => { finishRefresh = resolve; });
  let notesRead = false;
  const requests = mockTrees(() => {
    if (notesRead) return refreshed;
    notesRead = true;
    return Response.json({ tree: [documentItem("doc", "Before rename")] });
  });
  await render();
  const row = desktop.querySelector('[role="treeitem"]');
  expect(row?.getAttribute("aria-label")).toBe("Before rename");

  await render([...sources]);
  expect(desktop.querySelector('[role="treeitem"]')).toBe(row);
  expect(requests).toEqual(["/api/workspaces/w/sources/notes/tree", "/api/workspaces/w/sources/notes/tree"]);

  await act(async () => finishRefresh(Response.json({ tree: [documentItem("doc", "After rename")] })));
  expect(desktop.querySelector('[role="treeitem"]')?.getAttribute("aria-label")).toBe("After rename");
});

it("drops an archived favorite from a collapsed source without reloading that tree", async () => {
  const favorite = { documentId: "doc", sourceId: "beta", sourceName: "Beta", label: "Read in Beta", ownership: "SOURCE_MANAGED", pageIcon: null };
  let availableFavorites = [favorite];
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/shared-folders")) return Response.json({ folders: [], sources: [] });
    if (url.includes("/personal?view=favorites")) return Response.json([{ key: "favorite:doc", sourceId: "beta" }]);
    if (url.includes("/sidebar-shortcuts?")) return Response.json({ documents: availableFavorites });
    requests.push(url);
    return Response.json({ tree: url.endsWith("/beta/tree") ? [documentItem("doc", "Read in Beta")] : [] });
  });
  await render();
  const expand = desktop.querySelector<HTMLButtonElement>('[aria-controls="collection-beta"]')!;
  await act(async () => expand.click());
  await act(async () => expand.click());
  availableFavorites = [];
  await render([...sources]);

  const favorites = desktop.querySelector<HTMLButtonElement>('button[aria-label="Favorite documents"]')!;
  await act(async () => favorites.click());
  expect(document.querySelector('[role="menu"]')?.textContent).toContain("No favorite documents");
  expect(requests).toEqual([
    "/api/workspaces/w/sources/notes/tree",
    "/api/workspaces/w/sources/beta/tree",
    "/api/workspaces/w/sources/notes/tree",
  ]);
});

it("replaces the tree and cache when switching workspace", async () => {
  const requests = mockTrees((url) => Response.json({
    tree: [documentItem("doc", url.includes("/workspaces/w/") ? "Old workspace note" : "New workspace note")],
  }));
  await render();
  await render([{ ...notes, workspaceId: "other" }], desktop, "other");

  expect(desktop.querySelectorAll('aside[aria-label="Knowledge explorer"]')).toHaveLength(1);
  expect(desktop.querySelector('[role="treeitem"]')?.getAttribute("aria-label")).toBe("New workspace note");
  expect(requests).toEqual(["/api/workspaces/w/sources/notes/tree", "/api/workspaces/other/sources/notes/tree"]);
});

it("offers a shell refresh when the workspace source headers are unavailable", async () => {
  const requests = mockTrees(() => Response.json({ tree: [] }));
  await render(null);

  expect(desktop.querySelector('[role="status"]')?.textContent).toContain("Sources could not be loaded.");
  await act(async () => desktop.querySelector<HTMLButtonElement>('[role="status"] button')?.click());
  expect(navigation.refresh).toHaveBeenCalledOnce();
  expect(requests).toEqual([]);
});
