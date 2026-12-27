// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SourceSidebar } from "@/components/knowledge/source-sidebar";
import { DocumentTopbarContext, type DocumentTopbarState } from "@/components/shell/document-topbar-context";
import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";

const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: "/w/w/knowledge/a/d1", search: "includeArchived=true&revision=2" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search), useParams: () => ({}) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ useWorkspaceAuthorization: () => ({ access: { actions: {}, workspace: { type: "PERSONAL" }, isPersonalOwner: true }, confirmed: true }) }));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({ useDocumentShortcuts: () => ({ shortcuts: { favorites: [], recent: [] }, ready: true, update: vi.fn() }), documentShortcutKey: (s: string, d: string) => `${s}:${d}` }));
vi.mock("@/components/knowledge/use-tree-mutations", () => ({ useTreeMutations: () => ({}) }));
vi.mock("@/components/actions/action-menu", async (original) => ({ ...await original<object>(), useActionRunner: () => () => {} }));
vi.mock("@/components/knowledge/shared-folders", () => ({ useSharedTargets: () => ({ folderIds: new Set<string>(), sourceIds: new Set<string>() }) }));
vi.mock("@/components/knowledge/knowledge-tree", () => ({ KnowledgeTree: () => null }));
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const source = { id: "a", name: "Alpha", status: "ACTIVE", ownership: "HUB_MANAGED", sourceType: "HUB" } as SourceView;
const target = { documentId: "d1", sourceId: "a", label: "Old note", ownership: "HUB_MANAGED", status: "ARCHIVED", sourceStatus: "ACTIVE", revision: "CURRENT" } as const;

let root: Root, host: HTMLElement;
beforeEach(() => { nav.push.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ""; localStorage.clear(); });

/** Switches "Show archived" off with this document open, and answers where the reader is taken. */
async function hideArchived(open: Partial<DocumentTopbarState["target"]>, pathname = nav.pathname) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const document_ = { pathname, title: "Old note", visible: false, onDetailsClick: () => {}, target: { ...target, ...open } } as DocumentTopbarState;
  await act(async () => root.render(
    <DocumentTopbarContext.Provider value={{ document: document_, setDocument: () => {} }}>
      <SourceSidebar workspaceId="w" source={source} sources={[source]} collections={[{ source, tree: [] }]} selectedDocumentId="d1" />
    </DocumentTopbarContext.Provider>,
  ));
  await act(async () => host.querySelector<HTMLElement>('[aria-label="Document options"]')!.click());
  await act(async () => document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!.click());
  expect(nav.push).toHaveBeenCalledTimes(1);
  return nav.push.mock.calls[0][0];
}

it("leaves an active document where it is, only without the archived ones around it", async () => {
  expect(await hideArchived({ status: "ACTIVE" })).toBe("/w/w/knowledge/a/d1?revision=2");
});

// Its plain address opens it among archived ones again, so staying would undo the choice just made.
it("leaves an archived document for what stands beside it, as archiving it does", async () => {
  expect(await hideArchived({})).toBe("/w/w/knowledge/a?near=d1");
});

it("goes home from an archived source, which has nothing left to show", async () => {
  expect(await hideArchived({ sourceStatus: "ARCHIVED" })).toBe("/w/w/home");
});

it("does not take the document of the page before for the one on screen", async () => {
  expect(await hideArchived({}, "/w/w/knowledge/a/d0")).toBe("/w/w/knowledge/a/d1?revision=2");
});
