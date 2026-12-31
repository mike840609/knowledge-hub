import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const mocks = vi.hoisted(() => ({ model: vi.fn(), explorer: vi.fn(), shell: vi.fn(), route: vi.fn(), path: "" }));
vi.mock("@/server/knowledge-read", () => ({ getKnowledgeDocumentModel: mocks.model, getKnowledgeExplorerModel: mocks.explorer, getWorkspaceShellModel: mocks.shell, findRouteDocument: mocks.route }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-hub-path": mocks.path }) }));
vi.mock("next/navigation", async (original) => ({ ...await original<typeof import("next/navigation")>(), redirect: (href: string) => { throw new Error("redirect:" + href); } }));
vi.mock("@/server/link-graph-read", () => ({ getDocumentLinkModel: async () => null }));
vi.mock("@/server/review-arrival", () => ({ getReviewArrival: async () => null }));
vi.mock("@/server/document-location", () => ({ documentLocation: () => [] }));
vi.mock("@/server/document-inspector-data", () => ({ documentInspectorData: () => ({}) }));
vi.mock("@/components/knowledge/editable-document", () => ({ EditableDocument: () => null }));
vi.mock("@/components/knowledge/document-inspector", () => ({ DocumentDetailClient: () => null }));
vi.mock("@/components/knowledge/document-viewer", () => ({ DocumentViewer: () => null }));
vi.mock("@/components/knowledge/owner-review-panel", () => ({ OwnerReviewPanel: () => null }));
vi.mock("@/components/knowledge/read-revision-marker", () => ({ ReadRevisionMarker: () => null }));
vi.mock("@/components/knowledge/revision-restore", () => ({ RevisionRestore: () => null }));
import Page from "@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page";
import { NotFoundMessage } from "@/components/shell/not-found-message";
import { PageArrival } from "@/components/shell/page-arrival";
import { DocumentSkeleton } from "@/components/knowledge/knowledge-skeletons";
import { EditableDocument } from "@/components/knowledge/editable-document";
import { DocumentDetailClient } from "@/components/knowledge/document-inspector";
const revision = { id: "r1", title: "Title", markdown: "Text", metadata: {}, revisionNo: 1, createdAt: new Date() };
let source: { ownership: string; status: string; name: string };
let shell: { access: { actions: { canWrite: boolean }; workspace: { lifecycleState: string } }; workspace: { type: string }; identityId: string };
let view: { status: string; currentRevision: typeof revision; lock?: { lockedBy: string; lockedByName: string; lockedAt: Date } | null };
beforeEach(() => {
  source = { ownership: "HUB_MANAGED", status: "ACTIVE", name: "Notes" };
  shell = { access: { actions: { canWrite: true }, workspace: { lifecycleState: "ACTIVE" } }, workspace: { type: "PERSONAL" }, identityId: "user" };
  view = { status: "ACTIVE", currentRevision: revision };
  mocks.model.mockImplementation(async () => ({ view, selectedRevision: revision, revisions: [revision] }));
  mocks.explorer.mockImplementation(async () => ({ source, tree: [] }));
  mocks.shell.mockImplementation(async () => shell);
});
/** The document behind the page's loading screen. */
const read = (props: Parameters<typeof Page>[0]): Promise<ReactElement<Record<string, never>>> => {
  const document = Page(props).props.children;
  return document.type(document.props);
};
const open = (revision?: string) => read({ params: Promise.resolve({ workspaceId: "ws", sourceId: "src", documentId: "doc" }), searchParams: Promise.resolve({ revision }) });

it("hands its loading screen over before it has read anything, so the document is shown the moment it is here", () => {
  mocks.model.mockClear();
  const unanswered = new Promise<never>(() => {});
  const page = Page({ params: unanswered, searchParams: unanswered });
  expect(page.type).toBe(PageArrival);
  expect(page.props.loading.type).toBe(DocumentSkeleton);
  expect(mocks.model).not.toHaveBeenCalled();
});

it("offers direct editing only on the current writable Hub document", async () => {
  expect((await open()).type).toBe(EditableDocument);
  // A locked page reads only until it is unlocked (page lock design), and the reader is told who locked it.
  view.lock = { lockedBy: "u2", lockedByName: "Someone", lockedAt: new Date() };
  const locked = await open();
  expect(locked.type).toBe(DocumentDetailClient);
  expect(locked.props.lock).toEqual(view.lock);
});
it.each(["source", "document", "workspace", "permission", "ownership", "revision"])("keeps %s restrictions read-only", async restriction => {
  if (restriction === "source") source.status = "ARCHIVED";
  if (restriction === "document") view.status = "ARCHIVED";
  if (restriction === "workspace") shell.access.workspace.lifecycleState = "ARCHIVED";
  if (restriction === "permission") shell.access.actions.canWrite = false;
  if (restriction === "ownership") source.ownership = "SOURCE_MANAGED";
  expect((await open(restriction === "revision" ? "1" : undefined)).type).toBe(DocumentDetailClient);
});

it("reads the document's own path for its breadcrumb, not the whole tree of its source", async () => {
  await open();
  expect(mocks.explorer).toHaveBeenCalledWith("ws", "src", { includeArchived: true, pathToDocumentId: "doc" });
});

describe("a document this address does not find", () => {
  const params = Promise.resolve({ workspaceId: "ws", sourceId: "src", documentId: "doc" });
  beforeEach(() => {
    mocks.model.mockResolvedValue(null);
    mocks.route.mockReset();
    mocks.path = "/w/ws/knowledge/src/doc?graph=2&_rsc=1a2b";
  });

  it("is opened among archived ones when that is where it is, the rest of the address kept", async () => {
    mocks.route.mockImplementation(async (_id: string, includeArchived: boolean) => includeArchived ? { workspaceId: "ws", sourceId: "src", documentId: "doc" } : null);
    await expect(read({ params, searchParams: Promise.resolve({ graph: "2" }) })).rejects.toThrow(/^redirect:\/w\/ws\/knowledge\/src\/doc\?graph=2&includeArchived=true$/);
  });

  it("is not sent on when it is there and only lacks the revision that was asked for", async () => {
    mocks.route.mockResolvedValue({ workspaceId: "ws", sourceId: "src", documentId: "doc" });
    expect((await read({ params, searchParams: Promise.resolve({ revision: "99" }) })).type).toBe(NotFoundMessage);
  });

  it.each([
    ["another source", () => mocks.route.mockImplementation(async (_id: string, includeArchived: boolean) => includeArchived ? { workspaceId: "ws", sourceId: "elsewhere", documentId: "doc" } : null)],
    ["another workspace", () => mocks.route.mockImplementation(async (_id: string, includeArchived: boolean) => includeArchived ? { workspaceId: "elsewhere", sourceId: "src", documentId: "doc" } : null)],
    ["nowhere this reader may look", () => mocks.route.mockResolvedValue(null)],
  ])("is not found when it is in %s", async (_where, arrange) => {
    arrange();
    expect((await read({ params, searchParams: Promise.resolve({}) })).type).toBe(NotFoundMessage);
  });

  it("is not looked for again among archived ones by an address that already did", async () => {
    expect((await read({ params, searchParams: Promise.resolve({ includeArchived: "true" }) })).type).toBe(NotFoundMessage);
    expect(mocks.route).not.toHaveBeenCalled();
  });
});

describe("an archived document's page", () => {
  const props = async (revision?: string) => (await open(revision)).props;
  it("says so above the title, not again as a reason it cannot be edited", async () => {
    view.status = "ARCHIVED";
    expect(await props()).toMatchObject({ status: "ARCHIVED", sourceStatus: "ACTIVE" });
    expect((await props()).readOnlyReason).toBeUndefined();
    view.status = "ACTIVE"; source.status = "ARCHIVED";
    expect((await props()).readOnlyReason).toBeUndefined();
  });
  it("still gives the reasons that are not the document's own archiving", async () => {
    expect(renderToStaticMarkup((await props("1")).readOnlyReason)).toContain("revision snapshot");
    view.status = "ARCHIVED";
    expect(renderToStaticMarkup((await props("1")).readOnlyReason)).toContain("revision snapshot");
    view.status = "ACTIVE"; shell.access.workspace.lifecycleState = "ARCHIVED";
    expect(renderToStaticMarkup((await props()).readOnlyReason)).toContain("archived");
  });
});
