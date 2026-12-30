import { describe, expect, it, vi } from "vitest";
import { ListReads } from "@/modules/knowledge/application/internal/list-reads";
import { judgeNamedShares, judgeUnreadNamedShares, namedShareTitles, openNamedTarget } from "@/modules/knowledge/application/internal/named-share-judgement";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { DocumentShareLink, ShareLinkTarget } from "@/modules/knowledge/domain/document-share-link";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";
import { rowsById } from "../fixtures/rows-by-id";

const OWNER = "00000000-0000-4000-8000-000000000099";
const USER = "00000000-0000-4000-8000-000000000001";

/** A My Space world for one recipient: documents, a Source and Workspace, and unread named shares. */
function world() {
  const now = new Date("2026-11-26T00:00:00.000Z");
  const source = { id: "source", workspaceId: "workspace", name: "Source", sourceType: "HUB" as const, ownership: "HUB_MANAGED" as const, status: "ACTIVE" as "ACTIVE" | "ARCHIVED", syncVersion: 1 };
  const workspace = { id: "workspace", workspaceType: "PERSONAL", lifecycleState: "ACTIVE", personalOwnerUserId: OWNER };
  const documents = new Map([["doc", { id: "doc", sourceId: "source", status: "ACTIVE" as "ACTIVE" | "ARCHIVED" }]]);
  const unread: Array<{ link: DocumentShareLink; addedAt: Date; readAt: Date | null }> = [];
  const listUnreadForRecipient = vi.fn(async (_userId: string, limit: number, offset = 0) => unread.slice(offset, offset + limit));
  const r = {
    documents: rowsById(id => documents.get(id)),
    sourcePolicy: rowsById(id => id === source.id ? source : null),
    workspaces: rowsById(id => id === workspace.id ? workspace : null),
    workspaceMemberships: { findMany: async (pairs: readonly object[]) => pairs.map(pair => ({ ...pair, membershipSource: "SYSTEM_PERSONAL", role: "OWNER" })) },
    tree: rowsById(() => null),
    shareLinks: { listForRecipient: async () => unread, listUnreadForRecipient, listNaming: async (_userId: string, linkIds: readonly string[]) => [...linkIds] },
  } as unknown as KnowledgeRepositories;
  const add = (id: string, target: ShareLinkTarget, addedAt: Date, extra: Partial<DocumentShareLink> = {}) => {
    const link = { id, target, token: "token", label: null, audience: "NAMED", createdBy: OWNER, createdAt: new Date(0), expiresAt: null, revokedBy: null, revokedAt: null, ...extra } as DocumentShareLink;
    unread.push({ link, addedAt, readAt: null });
    return link;
  };
  const judgeUnread = (limit = 100) => judgeUnreadNamedShares(new ListReads(r, USER), USER, limit, now);
  return { now, r, documents, source, add, judgeUnread, listUnreadForRecipient };
}

/** Two named shares, one already read; neither document exists. */
function repositories() {
  const addedAt = new Date(0);
  const rows = [
    { link: { id: "read-link", target: { kind: "DOCUMENT", documentId: "read-doc" }, revokedAt: null, expiresAt: null }, addedAt, readAt: new Date(1) },
    { link: { id: "unread-link", target: { kind: "DOCUMENT", documentId: "unread-doc" }, revokedAt: null, expiresAt: null }, addedAt, readAt: null },
  ];
  const nothing = rowsById(() => null);
  const documents = rowsById(() => null);
  const shareLinks = { listForRecipient: async () => rows, listUnreadForRecipient: async () => rows.filter(row => row.readAt === null) };
  const r = { shareLinks, documents, sourcePolicy: nothing, workspaces: nothing, workspaceMemberships: { find: async () => null }, tree: nothing } as unknown as KnowledgeRepositories;
  return { r, documents };
}

describe("judging the shares that name a reader", () => {
  it("is titled by a document's current title, a folder's or a Source's name, or nothing for a document without one", async () => {
    const listCurrentTitles = vi.fn(async () => [{ documentId: "doc", sourceId: "source", title: "Handbook" }]);
    const nothing = rowsById(() => null);
    const r = { documents: nothing, sourcePolicy: nothing, workspaces: nothing, workspaceMemberships: {}, tree: nothing, shareLinks: {}, revisions: { listCurrentTitles } } as unknown as KnowledgeRepositories;
    const targets = [{ documentId: "doc" }, { folderName: "Team" }, null, { sourceName: "Notes" }, { documentId: "untitled" }];
    const titleOf = await namedShareTitles(new ListReads(r, USER), {} as CallerContext, targets);
    expect(targets.map(target => target && titleOf(target))).toEqual(["Handbook", "Team", null, "Notes", ""]);
    // One read for all of them, and only documents are asked for.
    expect(listCurrentTitles.mock.calls).toEqual([[["doc", "untitled"]]]);
  });

  it("refuses a missing Source", async () => {
    const findById = vi.fn(async () => null);
    const r = { shareLinks: { isRecipient: async () => true }, sourcePolicy: { findById } } as unknown as KnowledgeRepositories;
    const link = { id: "link", audience: "NAMED", target: { kind: "SOURCE", sourceId: "missing" }, revokedAt: null, expiresAt: null } as DocumentShareLink;
    expect(await openNamedTarget(r, link, "00000000-0000-4000-8000-000000000001", new Date())).toBeNull();
    expect(findById).toHaveBeenCalledWith("missing");
  });
  it("the unread list and badge judge only the shares not yet read, and give up a dead one", async () => {
    const { r, documents } = repositories();
    expect(await judgeUnreadNamedShares(new ListReads(r, "u"), "u", 100, new Date())).toEqual({ live: [], dead: ["unread-link"] });
    expect(documents.findByIds.mock.calls).toEqual([[["unread-doc"]]]);
  });

  it("the activity view and Shares page still judge every share, read together", async () => {
    const { r, documents } = repositories();
    expect(await judgeNamedShares(new ListReads(r, "u"), "u", 100, new Date())).toHaveLength(2);
    expect(documents.findByIds.mock.calls).toEqual([[["read-doc", "unread-doc"]]]);
    expect(documents.findById).not.toHaveBeenCalled();
  });
});

describe("permanently dead and temporarily unreachable unread shares", () => {
  it("gives up a revoked or expired unread share", async () => {
    const w = world();
    w.add("revoked", { kind: "DOCUMENT", documentId: "doc" }, new Date(0), { revokedAt: new Date(1) });
    w.add("expired", { kind: "DOCUMENT", documentId: "doc" }, new Date(1), { expiresAt: new Date(0) });
    expect(await w.judgeUnread()).toEqual({ live: [], dead: ["revoked", "expired"] });
  });

  it("gives up a share whose target row is missing", async () => {
    const w = world();
    w.add("missing-document", { kind: "DOCUMENT", documentId: "gone" }, new Date(0));
    w.add("missing-source", { kind: "SOURCE", sourceId: "gone" }, new Date(1));
    w.add("missing-folder", { kind: "FOLDER", folderNodeId: "gone" }, new Date(2));
    expect(await w.judgeUnread()).toEqual({ live: [], dead: ["missing-document", "missing-source", "missing-folder"] });
  });

  it("keeps a share on a temporarily archived document, and returns it once restored", async () => {
    const w = world();
    w.documents.get("doc")!.status = "ARCHIVED";
    w.add("archived", { kind: "DOCUMENT", documentId: "doc" }, new Date(0));
    expect(await w.judgeUnread()).toEqual({ live: [], dead: [] });
    w.documents.get("doc")!.status = "ACTIVE";
    expect((await w.judgeUnread()).live.map(row => row.target)).toEqual([{ documentId: "doc" }]);
  });

  it("keeps a share on a temporarily archived Source", async () => {
    const w = world();
    w.add("archived-source", { kind: "SOURCE", sourceId: "source" }, new Date(0));
    w.source.status = "ARCHIVED";
    expect(await w.judgeUnread()).toEqual({ live: [], dead: [] });
  });

  it("pages past a temporarily unreachable share to an older live one", async () => {
    const w = world();
    w.documents.set("other", { id: "other", sourceId: "source", status: "ACTIVE" });
    w.documents.get("doc")!.status = "ARCHIVED";
    w.add("archived", { kind: "DOCUMENT", documentId: "doc" }, new Date(2));
    w.add("live", { kind: "DOCUMENT", documentId: "other" }, new Date(1));
    const { live, dead } = await w.judgeUnread(1);
    expect([live.map(row => row.link.id), dead]).toEqual([["live"], []]);
    expect(w.listUnreadForRecipient.mock.calls).toEqual([[USER, 1, 0], [USER, 1, 1]]);
  });

  it("returns an older live share past a full page mixing dead and unreachable rows", async () => {
    const w = world();
    w.documents.get("doc")!.status = "ARCHIVED";
    w.documents.set("other", { id: "other", sourceId: "source", status: "ACTIVE" });
    // 40 permanently dead (revoked) rows, then 60 temporarily unreachable (archived) ones, then one older live share.
    for (let index = 0; index < 40; index += 1) {
      w.add(`revoked-${index}`, { kind: "DOCUMENT", documentId: "doc" }, new Date(2000 - index), { revokedAt: new Date(1) });
    }
    for (let index = 0; index < 60; index += 1) {
      w.add(`archived-${index}`, { kind: "DOCUMENT", documentId: "doc" }, new Date(1000 - index));
    }
    w.add("live", { kind: "DOCUMENT", documentId: "other" }, new Date(0));
    const { live, dead } = await w.judgeUnread();
    expect(live.map(row => row.link.id)).toEqual(["live"]);
    // Only the 40 permanently dead shares are given up; the archived ones keep their unread mark.
    expect(dead).toEqual(Array.from({ length: 40 }, (_, index) => `revoked-${index}`));
    // Nothing is marked while the scan runs, so the next page starts after the whole of the last.
    expect(w.listUnreadForRecipient.mock.calls).toEqual([[USER, 100, 0], [USER, 100, 100]]);
  });

  it("stops after five pages of temporarily unreachable shares", async () => {
    const w = world();
    w.documents.get("doc")!.status = "ARCHIVED";
    w.documents.set("other", { id: "other", sourceId: "source", status: "ACTIVE" });
    for (let index = 0; index < 5; index += 1) w.add(`archived-${index}`, { kind: "DOCUMENT", documentId: "doc" }, new Date(10 - index));
    w.add("live", { kind: "DOCUMENT", documentId: "other" }, new Date(0));
    expect(await w.judgeUnread(1)).toEqual({ live: [], dead: [] });
    expect(w.listUnreadForRecipient).toHaveBeenCalledTimes(5);
  });
});
