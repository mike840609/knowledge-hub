import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { AgentDocumentService } from "@/modules/knowledge/application/agent-document-service";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { restoreRevision } from "@/modules/knowledge/application/restore-revision";
import { createDirectMembership } from "@/modules/workspaces/domain/workspace-membership";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { hubDocument, linkOutsider, linkOwner, managedDocument, setupLinkScope, type LinkScope } from "../fixtures/link-graph";
import { seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const hub = () => new HubKnowledgeCommandServiceImpl(uow());
const queries = () => new KnowledgeQueryServiceImpl(uow());
const owner = callerFromIdentity(linkOwner);
const outsider = callerFromIdentity(linkOutsider);
const LOCKED = { code: "DOCUMENT_LOCKED" };

const row = async (documentId: string) =>
  (await pool.query<Record<string, unknown>[]>("SELECT locked_by, locked_at, updated_at, updated_by, current_revision_id FROM knowledge_documents WHERE id = ?", [documentId]))[0];
const revisionCount = async (documentId: string) =>
  Number((await pool.query<{ n: unknown }[]>("SELECT COUNT(*) AS n FROM knowledge_revisions WHERE document_id = ?", [documentId]))[0].n);
const auditTypes = async (documentId: string) =>
  (await pool.query<{ event_type: string }[]>("SELECT event_type FROM workspace_audit_events WHERE target_id = ? ORDER BY created_at, id", [documentId])).map((r) => r.event_type);

async function member(scope: LinkScope, role: "VIEWER" | "EDITOR"): Promise<ReturnType<typeof callerFromIdentity>> {
  const identity: UserIdentity = { id: uuidv7(), emp_id: `LOCK-${randomUUID().slice(0, 8)}`, name: `Lock ${role}`, org_code: "HRSD" };
  await uow().run(async (r) => {
    await r.users.upsertIdentity(identity);
    await r.workspaceMemberships.insert(createDirectMembership({ workspaceId: scope.workspaceId, userId: identity.id, role, now: new Date() }));
  });
  return callerFromIdentity(identity);
}

async function nodeOf(documentId: string): Promise<string> {
  return String((await pool.query<{ id: unknown }[]>("SELECT id FROM knowledge_tree_nodes WHERE document_id = ?", [documentId]))[0].id);
}

describe("migration 039", () => {
  it("adds who and when, set and cleared together", async () => {
    expect(migrations.find((m) => m.version === 39)?.name).toBe("document-page-lock");
    const columns = await pool.query<{ COLUMN_NAME: string; IS_NULLABLE: string }[]>(
      "SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'knowledge_documents' AND COLUMN_NAME IN ('locked_by', 'locked_at') ORDER BY COLUMN_NAME",
    );
    expect(columns.map((c) => [c.COLUMN_NAME, c.IS_NULLABLE])).toEqual([["locked_at", "YES"], ["locked_by", "YES"]]);
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Half lock", "Body.");
    await expect(pool.query("UPDATE knowledge_documents SET locked_at = CURRENT_TIMESTAMP(6) WHERE id = ?", [documentId])).rejects.toThrow();
    await expect(pool.query("UPDATE knowledge_documents SET locked_by = ? WHERE id = ?", [linkOwner.id, documentId])).rejects.toThrow();
  });
});

describe("the document repository", () => {
  it("reads back the lock it wrote and clears it", async () => {
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Repo lock", "Body.");
    const at = new Date("2026-12-05T10:00:00.123Z");
    await uow().run((r) => r.documents.updateLock(documentId, { lockedBy: linkOwner.id, lockedAt: at }));
    const locked = await uow().read((r) => r.documents.findById(documentId));
    expect(locked).toMatchObject({ lockedBy: linkOwner.id });
    expect(locked?.lockedAt?.getTime()).toBe(at.getTime());
    await uow().run((r) => r.documents.updateLock(documentId, null));
    expect(await uow().read((r) => r.documents.findById(documentId))).toMatchObject({ lockedBy: null, lockedAt: null });
  });
});

describe("locking and unlocking", () => {
  it("writes no revision, keeps updated_at, is idempotent, audits each change and is read back with the locker's name", async () => {
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Policy", "Body.");
    const before = await row(documentId);

    const locked = await hub().setDocumentLock(owner, documentId, true);
    expect(locked).toMatchObject({ locked: true, lockedBy: linkOwner.id });
    const again = await hub().setDocumentLock(owner, documentId, true);
    expect(again.lockedAt?.getTime()).toBe(locked.lockedAt?.getTime());

    const after = await row(documentId);
    expect(await revisionCount(documentId)).toBe(1);
    expect(after.current_revision_id).toEqual(before.current_revision_id);
    expect(after.updated_at).toEqual(before.updated_at);
    expect((await queries().getDocument(owner, documentId)).lock).toMatchObject({ lockedBy: linkOwner.id, lockedByName: linkOwner.name });

    expect(await hub().setDocumentLock(owner, documentId, false)).toEqual({ locked: false, lockedAt: null, lockedBy: null });
    await hub().setDocumentLock(owner, documentId, false);
    expect((await queries().getDocument(owner, documentId)).lock).toBeNull();
    expect(await auditTypes(documentId)).toEqual(["DOCUMENT_LOCKED", "DOCUMENT_UNLOCKED"]);
  });

  it("is for editors only: a viewer and an outsider are refused either way, an editor may unlock the owner's lock", async () => {
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Guarded", "Body.");
    const viewer = await member(scope, "VIEWER");
    const editor = await member(scope, "EDITOR");
    await expect(hub().setDocumentLock(viewer, documentId, true)).rejects.toThrow();
    await expect(hub().setDocumentLock(outsider, documentId, true)).rejects.toThrow();
    await hub().setDocumentLock(owner, documentId, true);
    await expect(hub().setDocumentLock(viewer, documentId, false)).rejects.toThrow();
    await expect(hub().setDocumentLock(outsider, documentId, false)).rejects.toThrow();
    // Reading is not touched by a lock.
    expect((await queries().getCurrentRevision(viewer, documentId)).markdown).toBe("Body.");
    await expect(hub().setDocumentLock(editor, documentId, false)).resolves.toMatchObject({ locked: false });
  });

  it("is refused on source-managed content and on an archived page", async () => {
    const scope = await setupLinkScope(pool);
    const managed = await managedDocument(pool, scope, "notes/locked.md", "Managed", "Body.");
    await expect(hub().setDocumentLock(owner, managed.documentId, true)).rejects.toMatchObject({ code: "SOURCE_MANAGED_READ_ONLY" });
    const { documentId } = await hubDocument(pool, scope, "Gone", "Body.");
    await hub().archiveDocument(owner, documentId);
    await expect(hub().setDocumentLock(owner, documentId, true)).rejects.toMatchObject({ code: "DOCUMENT_ARCHIVED" });
  });
});

describe("a locked page", () => {
  it("refuses every content and structure write, and each works again once unlocked", async () => {
    const scope = await setupLinkScope(pool);
    const folder = await hub().createFolder(owner, { sourceId: scope.hubSourceId, parentId: scope.hubFolderId, name: "Elsewhere" });
    const { documentId, revisionId } = await hubDocument(pool, scope, "Frozen", "Body.");
    await hubDocument(pool, scope, "Neighbour", "Body.");
    const nodeId = await nodeOf(documentId);
    await hub().setDocumentLock(owner, documentId, true);

    const save = (saveMode?: "AUTOSAVE") => hub().createRevision(owner, { documentId, expectedCurrentRevisionId: revisionId, title: "Frozen", markdown: "Changed.", metadata: {}, ...(saveMode ? { saveMode } : {}) });
    await expect(save()).rejects.toMatchObject(LOCKED);
    await expect(save("AUTOSAVE")).rejects.toMatchObject(LOCKED);
    await expect(hub().createRevision(owner, { documentId, expectedCurrentRevisionId: revisionId, title: "Renamed", markdown: "Body.", metadata: {} })).rejects.toMatchObject(LOCKED);
    await expect(hub().createRevision(owner, { documentId, expectedCurrentRevisionId: revisionId, title: "Frozen", markdown: "Body.", metadata: {}, saveMode: "CHECKPOINT", versionName: "v1" })).rejects.toMatchObject(LOCKED);
    await expect(restoreRevision(queries(), hub(), owner, { documentId, revisionNo: 1, expectedCurrentRevisionId: revisionId })).rejects.toMatchObject(LOCKED);
    await expect(hub().setDocumentIcon(owner, documentId, "📌")).rejects.toMatchObject(LOCKED);
    await expect(hub().moveTreeNode(owner, { nodeId, newParentId: folder.treeNodeId, newPosition: 0 })).rejects.toMatchObject(LOCKED);
    await expect(hub().reorderTreeNode(owner, { nodeId, newPosition: 1 })).rejects.toMatchObject(LOCKED);
    await expect(hub().archiveDocument(owner, documentId)).rejects.toMatchObject(LOCKED);
    expect(await revisionCount(documentId)).toBe(1);

    // A folder above it is not locked by it: it moves, and the page goes with it.
    await expect(hub().moveTreeNode(owner, { nodeId: folder.treeNodeId, newParentId: null, newPosition: 0 })).resolves.toBeUndefined();
    // Duplicating reads the page; the copy starts unlocked.
    const copy = await hub().duplicateDocument(owner, documentId);
    expect((await queries().getDocument(owner, copy.documentId)).lock).toBeNull();

    await hub().setDocumentLock(owner, documentId, false);
    await expect(save()).resolves.toMatchObject({ changed: true });
    await expect(hub().setDocumentIcon(owner, documentId, "📌")).resolves.toEqual({ icon: "📌" });
    await expect(hub().moveTreeNode(owner, { nodeId, newParentId: folder.treeNodeId, newPosition: 0 })).resolves.toBeUndefined();
    await expect(hub().archiveDocument(owner, documentId)).resolves.toBeUndefined();
  });
});

describe("a locked page in My Space", () => {
  async function mySpacePage() {
    const { owner: identity, workspaceId } = await seedMySpace(pool, "Lock Owner");
    const caller = { ...callerFromIdentity(identity) };
    const sourceId = uuidv7();
    const now = new Date();
    await uow().run((r) => r.sources.insert({
      id: sourceId, name: "Agent Documents", workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "AGENT_DOCUMENTS",
      status: "ACTIVE", syncVersion: 0, createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    }));
    const agentCaller = { ...caller, personalWorkspaceOnly: workspaceId };
    const agent = new AgentDocumentService(uow());
    const created = await agent.create(agentCaller, sourceId, { title: "Spec", markdown: "# Spec\n\nMVP search content.", metadata: {}, newDocument: true }, { bindingId: uuidv7() });
    return { caller, agentCaller, agent, ...created };
  }

  it("refuses an agent's update and still takes share links and comments", async () => {
    const page = await mySpacePage();
    await hub().setDocumentLock(page.caller, page.documentId, true);
    await expect(page.agent.update(page.agentCaller, { documentId: page.documentId, expectedCurrentRevisionId: page.revisionId, markdown: "# Spec\n\nChanged.", metadata: {} }, { bindingId: uuidv7() }))
      .rejects.toMatchObject(LOCKED);

    const link = await new DocumentShareService(uow(), new RandomShareTokenIssuer()).create(page.caller, { documentId: page.documentId });
    expect(link.path).toMatch(/^\/s\//);
    await expect(new DocumentReviewService(uow(), () => new Date(), () => true).createForOwner(page.caller, {
      documentId: page.documentId, expectedRevisionId: page.revisionId, body: "Still discussable", idempotencyKey: randomUUID(),
      anchor: { schemaVersion: 1, blockPath: [1], blockKind: "paragraph", startUtf16: 0, endUtf16: 3, exact: "MVP", prefix: "", suffix: " search content." },
    })).resolves.toBeDefined();
    expect(await revisionCount(page.documentId)).toBe(1);

    await hub().setDocumentLock(page.caller, page.documentId, false);
    await expect(page.agent.update(page.agentCaller, { documentId: page.documentId, expectedCurrentRevisionId: page.revisionId, markdown: "# Spec\n\nChanged.", metadata: {} }, { bindingId: uuidv7() }))
      .resolves.toMatchObject({ changed: true });
  });
});
