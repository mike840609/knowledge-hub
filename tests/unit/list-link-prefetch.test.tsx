import { existsSync, readdirSync } from "node:fs";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BacklinksFooter } from "@/components/knowledge/backlinks-footer";
import { DocumentLinksPanel } from "@/components/knowledge/document-links-panel";
import { ViewportNotePrefetch } from "@/components/knowledge/document-row-link";
import { GraphList } from "@/components/knowledge/graph-list";
import type { GraphViewData } from "@/components/knowledge/graph-model";
import { UnreadDiscussions } from "@/components/knowledge/home-attention";
import { InboxDiscussionRow } from "@/components/knowledge/inbox-discussion-row";
import { PersonalHome } from "@/components/knowledge/personal-home";
import { ShareManagementView } from "@/components/knowledge/share-management-view";
import { UpdatesList } from "@/components/knowledge/updates-list";
import { NavTabs } from "@/components/shell/nav-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { PrimaryNav } from "@/components/shell/primary-nav";
import { ImportHistory } from "@/components/sources/import-history";
import { SourceListRow } from "@/components/sources/source-list-row";
import { RecentAgentDocuments } from "@/components/task-knowledge/recent-agent-documents";
import { RecentTaskResults } from "@/components/task-knowledge/recent-task-results";
import { TaskDetail } from "@/components/task-knowledge/task-detail";
import { TaskList, type TaskListItemView } from "@/components/task-knowledge/task-list";
import { TaskSearchResults } from "@/components/task-knowledge/task-search-results";
import { pagePrefetch } from "@/lib/hub-paths";
import type { DocumentLinkView } from "@/modules/knowledge/application/knowledge-link-service";
import type { InboxDiscussionView } from "@/modules/knowledge/domain/inbox-discussion";
import type { ManagedShareLink } from "@/modules/knowledge/domain/share-management";
import type { FolderUpdatesPage } from "@/modules/personal/application/list-folder-updates";
import type { SyncRun } from "@/modules/sources/domain/sync-run";
import type { TaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import type { SourceListItemModel } from "@/server/source-read";

// Next prefetches every link in view unless `prefetch` says otherwise.
vi.mock("next/link", () => ({
  default: ({ children, href, prefetch, ...props }: { children: ReactNode; href: string; prefetch?: boolean }) =>
    <a href={href} data-prefetch={prefetch === undefined ? "in view" : String(prefetch)} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/w/ws/home", useParams: () => ({ workspaceId: "ws" }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  requestWorkspaceAccessCheck: () => {},
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { actions: { canWrite: true, canImport: true, canInspectSources: true, canSearch: true }, workspace: { lifecycleState: "ACTIVE" } } }),
}));

const at = "2026-10-22T00:00:00.000Z";
const linkView: DocumentLinkView = {
  documentId: "here", workspaceId: "ws",
  outgoing: [{ kind: "WIKI", target: "Doc", fragment: null, display: null, lookupKey: "doc", count: 1, resolution: { status: "RESOLVED", documentId: "doc", sourceId: "src", title: "Doc", ambiguousWith: 0 } }],
  unresolved: [],
  backlinks: [{ documentId: "doc", sourceId: "src", sourceName: "Notes", title: "Doc", count: 1, context: null }],
  backlinkTotal: 1, index: { documents: 1, stale: 0 }, localGraph: null,
};
const share: ManagedShareLink = { id: "link", kind: "DOCUMENT", audience: "LINK", recipientCount: null, documentId: "doc", folderNodeId: null, sourceId: "src", title: "Doc", sourceName: "Notes", label: null, path: "/s/token", status: "active", createdAt: new Date(at), expiresAt: null, revokedAt: null, totalViews: 0, lastViewedAt: null };
const discussion: InboxDiscussionView = { threadId: "t", kind: "OWNER", documentId: "doc", sourceId: "src", documentTitle: "Doc", quote: "", href: "/w/ws/knowledge/src/doc?thread=t", latest: { excerpt: "Hi", createdAt: new Date(at) }, latestAt: new Date(at), commentCount: 1, unreadCount: 1, status: "OPEN", following: false, mentioned: false };
const updates = {
  runs: [{
    run: { id: "run", sourceId: "src", startedAt: new Date(at), completedAt: new Date(at) }, sourceName: "Notes", totalChanges: 1, added: 0, updated: 1, firstImport: false,
    changes: [{ id: "c", documentId: "doc", title: "Doc", unread: true, labels: ["UPDATED"], sourcePath: "doc.md", afterRevisionNo: 2 }],
  }],
  nextCursor: null,
} as unknown as FolderUpdatesPage;
const graph: GraphViewData = {
  nodes: [{ id: "doc", kind: "DOCUMENT", title: "Doc", href: "/w/ws/knowledge/src/doc", createHref: null, sourceName: "Notes", inDegree: 0, outDegree: 0, x: 0, y: 0, radius: 4 }],
  edges: [],
} as unknown as GraphViewData;

const lists: [string, ReactElement][] = [
  ["Home's drafts", <PersonalHome key="home" workspaceId="ws"
    documents={[{ sourceId: "src", documentId: "doc", title: "Doc", ownership: "HUB_MANAGED", status: "ACTIVE", sourceStatus: "ACTIVE", updatedAt: at }]}
    drafts={[{ key: "draft:doc", title: "Doc", sourceId: "src", updatedAt: at }]} />],
  ["Home's discussions", <UnreadDiscussions key="discussions" notices={[{ id: "n", workspaceId: "ws", documentId: "doc", sourceId: "src", documentTitle: "Doc", threadId: "t", commentId: "c", authorName: "Ana", excerpt: "Hi", createdAt: at, readAt: null, threadStatus: "OPEN", kind: "OWNER" }]} />],
  ["the Inbox", <InboxDiscussionRow key="inbox" discussion={discussion} selected={false} split busy={false} onSelect={() => {}} onMarkRead={() => {}} />],
  ["Shares", <ShareManagementView key="shares" workspaceId="ws" model={{ items: [share], query: { q: "", status: "all", page: 1 }, hasNext: false }} />],
  ["Updates", <UpdatesList key="updates" workspaceId="ws" page={updates} />],
  ["Agents", <RecentAgentDocuments key="agents" workspaceId="ws" view={{ sourceId: "src", documents: [{ documentId: "doc", title: "Doc", revisionNo: 1, updatedAt: at }] }} />],
  ["a task's references", <TaskDetail key="task" workspaceId="ws" detail={{ taskResultId: "task", lifecycle: "ACTIVE", latestRevisionNo: 1, revisionNo: 1, revisionHistory: [], binding: { label: "Laptop", status: "ACTIVE" },
    content: { agent: "codex", title: "Task", summary: "Done", completedAt: at, verification: { status: "PASSED" } },
    references: [{ reference: { type: "WIKI", documentId: "doc" }, state: "RESOLVED", document: { documentId: "doc", sourceId: "src", title: "Doc" } }] }} />],
  ["the graph's list", <GraphList key="graph" data={graph} query="" />],
  ["Linked from", <BacklinksFooter key="footer" view={linkView} />],
  ["the Links tab", <DocumentLinksPanel key="panel" view={linkView} localGraph={null} focusId="here" />],
];

/** The links below `address`: how each is prefetched, and whether pointing at it does. */
function linksTo(address: string, element: ReactElement, touch = false) {
  const html = renderToStaticMarkup(<ViewportNotePrefetch.Provider value={touch}>{element}</ViewportNotePrefetch.Provider>);
  const links = [...html.matchAll(/<a href="([^"?]*)[^>]*>/g)].filter(([, href]) => href.startsWith(address));
  expect(links.length).toBeGreaterThan(0);
  return links.map(([tag, href]) => ({ href, prefetch: /data-prefetch="([^"]*)"/.exec(tag)![1], onIntent: tag.includes("data-note-prefetch") }));
}

// Prefetching a document runs its layout, which checks the reader's access above the loading screen:
// six statements a link, for every row on the page.
describe.each(lists)("a link to a document in %s", (_name, element) => {
  it("waits on a desktop for the reader to point at it", () => {
    for (const link of linksTo("/w/ws/knowledge/src/doc", element)) expect(link).toMatchObject({ prefetch: "false", onIntent: true });
  });

  it("is prefetched in view on a touch screen, which has no pointer to wait for", () => {
    for (const link of linksTo("/w/ws/knowledge/src/doc", element, true)) expect(link.prefetch).toBe("in view");
  });
});

// What a prefetch brings back of a page made per request is its loading screen. Without one it is only
// the page's address: a request for nothing, for every link in view.
const pages = readdirSync("src/app", { recursive: true, encoding: "utf8" }).map((file) => `src/app/${file}`)
  .filter((file) => /^src\/app\/(\(personal\)|w\/\[workspaceId\])\/(.*\/)?page\.tsx$/.test(file) && !file.includes("@modal"));
const addressOf = (file: string) => file.slice("src/app/".length, -"/page.tsx".length)
  .replace("(personal)", "").replace("[workspaceId]", "ws").replace(/\[\w+\]/g, "id").replace(/^\/?/, "/");

it.each(pages.map((file) => [addressOf(file), file]))("a link to %s is prefetched only if that page has a loading screen", (address, file) => {
  const folders = file.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"));
  const loadingScreen = folders.some((folder) => existsSync(`${folder}/loading.tsx`));
  expect(pagePrefetch(address)).toBe(loadingScreen ? undefined : false);
  expect(pagePrefetch(`${address}?days=30`)).toBe(pagePrefetch(address));
});

const task: TaskListItemView = { taskResultId: "task", title: "Task", agent: "codex", completedAt: at, verificationStatus: "PASSED", latestRevisionNo: 1, bindingLabel: "Laptop", bindingStatus: "ACTIVE" };
const search: TaskSearchQuery = { q: "", terms: [], agent: null, verification: null, from: null, to: null, offsetMinutes: 0, fromEpochMs: null, beforeEpochMs: null, lifecycle: "ACTIVE" };
const folder: SourceListItemModel = { source: { id: "src", workspaceId: "ws", name: "Notes", sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 1 }, latestRun: null, pendingPreviewId: "preview" };
const run = { id: "run", sourceId: "src", status: "APPLIED", startedAt: new Date(at), completedAt: new Date(at), triggeredBy: "u" } as unknown as SyncRun;

const views: [string, string[], ReactElement][] = [
  ["the sidebar", ["/inbox", "/home", "/graph", "/sources", "/shares", "/agents"], <PrimaryNav key="sidebar" workspaceId="ws" inboxUnread={0} />],
  ["the rail", ["/inbox", "/home", "/graph", "/sources", "/shares", "/agents", "/profile"], <PrimaryNav key="rail" workspaceId="ws" compact inboxUnread={0} />],
  ["a page's header", ["/home"], <PageHeader key="header" location="My Space" locationHref="/w/ws/home" title="Shares" />],
  ["a page's tabs", ["/agents", "/tasks"], <NavTabs key="tabs" label="Agents" tabs={[{ href: "/w/ws/agents", label: "Overview" }, { href: "/w/ws/tasks", label: "Task results" }]} />],
  ["the task list", ["/tasks/task"], <TaskList key="tasks" workspaceId="ws" archived={false} items={[task]} nextCursor={null} />],
  ["the task search", ["/tasks/task"], <TaskSearchResults key="search" workspaceId="ws" query={search} items={[task]} nextCursor={null} />],
  ["Home", ["/tasks", "/tasks/task", "/knowledge/new"], <PersonalHome key="home" workspaceId="ws" documents={[]} drafts={[]} tasks={[task]} />],
  ["Agents, tasks", ["/tasks", "/tasks/task"], <RecentTaskResults key="recent" workspaceId="ws" items={[task]} />],
  ["Agents, documents", ["/sources/src"], <RecentAgentDocuments key="agent" workspaceId="ws" view={{ sourceId: "src", documents: [{ documentId: "doc", title: "Doc", revisionNo: 1, updatedAt: at }] }} />],
  ["Sources", ["/sources/src", "/sources/src/update", "/sources/imports/preview"], <SourceListRow key="source" workspaceId="ws" item={folder} />],
  ["Updates", ["/sources/src/runs/run"], <UpdatesList key="sync" workspaceId="ws" page={updates} />],
  ["a source's syncs", ["/sources/src/runs/run"], <ImportHistory key="history" workspaceId="ws" runs={[run]} />],
];

it.each(views)("%s asks in advance only for pages that have a loading screen", (_name, addresses, element) => {
  const links = linksTo("/w/ws/", element, true);
  expect(links.map(({ href }) => href)).toEqual(expect.arrayContaining(addresses.map((address) => `/w/ws${address}`)));
  expect(links.map(({ href, prefetch }) => [href, prefetch])).toEqual(links.map(({ href }) => [href, pagePrefetch(href) === false ? "false" : "in view"]));
});
