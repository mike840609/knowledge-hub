import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import mariadb, { type Pool } from "mariadb";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool, SESSION_ISOLATION_SQL } from "@/infrastructure/database/mariadb/pool";
import { MariaDbAccountDeletionStore } from "@/infrastructure/database/mariadb/repositories/account-deletion";
import { MariaDbTaskKnowledgeUnitOfWork } from "@/infrastructure/database/mariadb/task-knowledge-transaction";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { REVIEW_LIMITS } from "@/modules/knowledge/domain/document-review";
import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { IngestTaskResultService } from "@/modules/task-knowledge/application/ingest-task-result";
import { AgentReadAccessService } from "@/modules/task-knowledge/application/agent-read-access";
import { buildApplicationServices } from "@/server/composition";
import { hasGoogleLink, resolveGoogleIdentity } from "@/server/google-identity";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture } from "../fixtures/knowledge";

let pool: Pool;
let unit: MariaDbUnitOfWork;
let app: ReturnType<typeof buildApplicationServices>;

beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  unit = new MariaDbUnitOfWork(pool);
  vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
  vi.stubEnv("AUTH_SECRET", randomUUID());
  vi.stubEnv("AUTH_GOOGLE_ID", "fixture");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "fixture");
  vi.stubEnv("KM_REVIEW_WRITES_ENABLED", "true");
  app = buildApplicationServices(pool);
});
afterAll(async () => { vi.unstubAllEnvs(); await pool.end(); });

async function account(name = "Robin") {
  const profile = { subject: randomUUID(), name, email: "fixture@example.test" };
  const identity = await resolveGoogleIdentity(profile, unit);
  const { workspace } = await app.personalWorkspaces.ensurePersonalWorkspace(identity.id);
  const caller = { ...callerFromIdentity(identity), identitySynced: true as const, personalWorkspaceOnly: workspace.id };
  return { identity, profile, workspaceId: workspace.id, caller };
}

type Account = Awaited<ReturnType<typeof account>>;
const erase = async ({ caller, identity }: Account, confirmation = "DELETE", expectedId = identity.id) =>
  app.accountDeletion.eraseOwn(caller, { confirmation, expectedId });

async function note(a: Account) {
  const { folderId, source } = await createSourceFixture(pool, { owner: a.identity });
  const image = await app.images.upload(a.caller, { workspaceId: a.workspaceId, parentId: folderId },
    async () => ({ bytes: Buffer.from("synthetic WebP bytes"), width: 8, height: 8 }));
  const document = await app.hub.createDocument(a.caller, {
    sourceId: source.id, parentId: folderId, title: "A project",
    markdown: `Read this note.\n\n[[Project]]\n\n![Image](${image.url})`, metadata: {},
  });
  const link = await app.shares.create(a.caller, { documentId: document.documentId });
  return { ...document, ...a, folderId, sourceId: source.id, imageId: image.id, link, token: link.path.slice(3) };
}

const sharedKey = randomUUID();

async function discussion(reader: Account, owner: Awaited<ReturnType<typeof note>>, key = sharedKey) {
  const block = projectReviewBlocks("Read this note.")[0];
  const thread = await app.reviews.createForLink(reader.caller, {
    token: owner.token, expectedRevisionId: owner.revisionId, body: "Private review", idempotencyKey: key,
    anchor: { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 5, endUtf16: 9, exact: "this", prefix: "Read ", suffix: " note." },
  });
  await app.reviews.replyForOwner(owner.caller, {
    documentId: owner.documentId, threadId: thread.id, body: "Keep this reply", idempotencyKey: randomUUID(),
  });
  return thread;
}

it("requires typed confirmation, the displayed account, its own workspace and a current Google link", async () => {
  const a = await account();
  const b = await account();
  for (const word of ["", "delete", "DELETE ", "DELETE\n"]) {
    await expect(erase(a, word)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  }
  await expect(erase(a, "DELETE", b.identity.id)).rejects.toMatchObject({ code: "IDENTITY_STATE_CHANGED" });
  await expect(erase({ ...a, caller: { ...a.caller, personalWorkspaceOnly: b.workspaceId } })).rejects.toMatchObject({ code: "IDENTITY_STATE_CHANGED" });
  await pool.query("DELETE FROM external_identity_links WHERE hub_user_id = ?", [a.identity.id]);
  await expect(erase(a)).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  expect(await unit.read(r => r.users.findByIds([a.identity.id, b.identity.id]))).toHaveLength(2);
});

it("deletes the whole private space and all its credentials, leaving another person's live shares and assets intact", async () => {
  const a = await note(await account());
  const b = await note(await account("Other owner"));
  const folder = await app.shares.createForFolder(a.caller, { folderNodeId: a.folderId, recipients: [b.identity.id] });
  const source = await app.shares.createForSource(a.caller, { sourceId: a.sourceId });
  await app.savedShares.save(b.caller, a.token);
  await app.savedShares.save(a.caller, b.token);
  await app.shares.readShared(a.token);
  const thread = await discussion(b, a);
  await pool.query("INSERT INTO personal_items (user_id, workspace_id, item_key, payload, version) VALUES (?, ?, 'draft:new', '{}', 1)", [a.identity.id, a.workspaceId]);
  await pool.query(`INSERT INTO feedback_reports (id, user_id, emp_id, user_name, category, description, page_path, created_at)
     VALUES (?, ?, ?, 'Robin', 'Other', 'Sensitive text', '/', NOW(6))`, [uuidv7(), a.identity.id, a.identity.emp_id]);
  await pool.query("INSERT INTO document_read_activity VALUES (?, ?, ?, CURRENT_DATE, NOW(6))", [a.identity.id, a.workspaceId, a.documentId]);
  await pool.query("INSERT INTO document_read_progress VALUES (?, ?, ?, ?, 1, NOW(6))", [a.identity.id, a.workspaceId, a.documentId, a.revisionId]);

  const bytes = new TextEncoder().encode("# Imported\n\nPrivate text\n");
  const { snapshotId } = await app.imports.create.createInitial(a.caller, {
    workspaceId: a.workspaceId, sourceName: "Reference", rootName: "Notes",
    manifest: [{ uploadKey: "note", relativePath: "one/two/secret.md", kind: "MARKDOWN", size: bytes.length }],
  });
  await app.imports.upload.upload(a.caller, { snapshotId, entries: [{ uploadKey: "note", bytes }] });
  await app.imports.finalize.finalize(a.caller, snapshotId);
  const imported = await app.imports.apply.apply(a.caller, snapshotId);
  if (imported.kind !== "APPLIED") throw new Error("Import failed");
  await pool.query("UPDATE knowledge_sources SET status='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE id=?", [a.identity.id, imported.sourceId]);

  const { token, bindingId } = await app.taskExportBindings.create(a.caller, { workspaceId: a.workspaceId, label: "Agent" });
  const tasks = new MariaDbTaskKnowledgeUnitOfWork(pool);
  const ingest = new IngestTaskResultService(tasks);
  const artifact = readFileSync("tests/fixtures/task-artifact/artifact/valid.json");
  const { taskResultId } = await ingest.ingest(token, artifact);
  expect(await hasGoogleLink(a.identity.id, unit)).toBe(true);
  expect(await new AgentReadAccessService(tasks).authorize(token)).toMatchObject({ workspaceId: a.workspaceId });
  const removed = await erase(a);
  expect(removed.sourceIds).toEqual(expect.arrayContaining([a.sourceId, imported.sourceId]));
  expect(removed.snapshotIds).toContain(snapshotId);
  for (const [table, column, key] of [
    ["users", "id", a.identity.id], ["external_identity_links", "hub_user_id", a.identity.id],
    ["workspaces", "id", a.workspaceId], ["feedback_reports", "user_id", a.identity.id], ["personal_items", "user_id", a.identity.id],
    ["knowledge_sources", "workspace_id", a.workspaceId], ["knowledge_revisions", "document_id", a.documentId],
    ["knowledge_asset_blobs", "asset_id", a.imageId], ["knowledge_revision_assets", "asset_id", a.imageId],
    ["source_import_snapshot_entries", "snapshot_id", snapshotId], ["sync_run_changes", "workspace_id", a.workspaceId],
    ["task_export_credentials", "binding_id", bindingId], ["task_results", "id", taskResultId],
    ["task_result_revisions", "task_result_id", taskResultId], ["task_result_search", "task_result_id", taskResultId],
    ["task_result_references", "task_result_id", taskResultId], ["document_review_comments", "thread_id", thread.id],
    ["saved_document_shares", "share_link_id", a.link.id], ["saved_document_shares", "user_id", a.identity.id],
  ]) {
    expect(await pool.query(`SELECT 1 FROM ${table} WHERE ${column} = ?`, [key]), table).toHaveLength(0);
  }
  expect(await hasGoogleLink(a.identity.id, unit)).toBe(false);
  await expect(new AgentReadAccessService(tasks).authorize(token)).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
  await expect(ingest.ingest(token, artifact)).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
  for (const link of [a.link, folder, source]) {
    await expect(app.shares.readShared(link.path.slice(3), { viewerId: b.identity.id })).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  }
  expect(await app.shares.readShared(b.token)).toMatchObject({ title: "A project" });
  expect(await app.shares.readSharedImage(b.token, b.imageId)).toBeTruthy();
  const fresh = await resolveGoogleIdentity(a.profile, unit);
  expect(fresh.id).not.toBe(a.identity.id);
  expect(await unit.read(r => r.workspaces.findPersonalByOwnerUserId(fresh.id))).toBeNull();
  await expect(erase(a)).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  expect(await hasGoogleLink(fresh.id, unit)).toBe(true);
});

it("erases inbound grants and review text without deleting other people's replies or grants", async () => {
  const owner = await note(await account("Keep"));
  const first = await account("First reader");
  const second = await account("Second reader");
  const other = await account("Keep reading");
  const named = await app.shares.create(owner.caller, { documentId: owner.documentId, recipients: [first.identity.id, second.identity.id, other.identity.id] });
  const firstThread = await discussion(first, owner);
  const secondThread = await discussion(second, owner);
  await erase(first);
  await erase(second);
  const { threads } = await app.reviews.queryForOwner(owner.caller, owner.documentId);
  expect(threads).toHaveLength(2);
  for (const thread of [firstThread, secondThread]) {
    expect(threads.find(t => t.id === thread.id)?.comments).toMatchObject([{ deleted: true, body: "" }, { body: "Keep this reply" }]);
    const [comment] = await pool.query("SELECT body, author_user_id, idempotency_key FROM document_review_comments WHERE id=?", [thread.comments[0].id]);
    expect(comment.body).toBe("");
    expect(comment.author_user_id).toBe("00000000-0000-0000-0000-000000000000");
    expect(comment.idempotency_key).not.toBe(sharedKey);
  }
  const audit = JSON.stringify(await pool.query("SELECT payload FROM workspace_audit_events WHERE target_id=?", [named.id]));
  expect(audit).not.toContain(first.identity.id);
  expect(audit).not.toContain(second.identity.id);
  expect(audit).toContain(other.identity.id);
  await expect(app.shares.readShared(named.path.slice(3), { viewerId: first.identity.id })).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  expect(await app.shares.readShared(named.path.slice(3), { viewerId: other.identity.id })).toMatchObject({ title: "A project" });
});

it("refuses to abandon the last Team owner, then keeps that Team and its history after transfer", async () => {
  const a = await account();
  const b = await account();
  const team = uuidv7();
  await pool.query("INSERT INTO workspaces (id, name, workspace_type, created_by) VALUES (?, 'Shared', 'TEAM', ?)", [team, a.identity.id]);
  await pool.query("INSERT INTO workspace_memberships (workspace_id, user_id, role, membership_source) VALUES (?, ?, 'OWNER', 'DIRECT')", [team, a.identity.id]);
  const source = await ensureDefaultHubSource(unit, a.caller, a.workspaceId);
  await expect(erase(a)).rejects.toMatchObject({ code: "LAST_TEAM_OWNER" });
  expect(await unit.read(r => r.sources.findById(source))).toBeTruthy();
  await pool.query("INSERT INTO workspace_memberships (workspace_id, user_id, role, membership_source, created_by) VALUES (?, ?, 'OWNER', 'DIRECT', ?)", [team, b.identity.id, a.identity.id]);
  await erase(a);
  expect(await pool.query("SELECT user_id FROM workspace_memberships WHERE workspace_id=?", [team])).toMatchObject([{ user_id: b.identity.id }]);
  expect(await pool.query("SELECT name, created_by FROM workspaces WHERE id=?", [team])).toMatchObject([{ name: "Shared", created_by: "00000000-0000-0000-0000-000000000000" }]);
});

it("rolls every deletion back when a surviving revision references a private asset", async () => {
  const a = await note(await account());
  const b = await note(await account("Keep"));
  await pool.query("INSERT INTO knowledge_revision_assets (revision_id, asset_id) VALUES (?, ?)", [b.revisionId, a.imageId]);
  await expect(erase(a)).rejects.toMatchObject({ code: "INTEGRITY_VIOLATION" });
  expect(await app.shares.readShared(a.token)).toMatchObject({ title: "A project" });
  expect(await app.shares.readSharedImage(a.token, a.imageId)).toBeTruthy();
  expect(await hasGoogleLink(a.identity.id, unit)).toBe(true);
  expect(await pool.query("SELECT 1 FROM knowledge_revision_assets WHERE revision_id=? AND asset_id=?", [b.revisionId, a.imageId])).toHaveLength(1);
});

it("serializes duplicate requests and can erase a fresh account even after history exists", async () => {
  const a = await account();
  const results = await Promise.allSettled([erase(a), erase(a)]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter(result => result.status === "rejected")).toMatchObject([{ reason: { code: "AUTH_REQUIRED" } }]);
});

it("keeps saved images in surviving documents, while forgetting the uploader and removing private uploads", async () => {
  const a = await account();
  const b = await note(await account("Retained"));
  // Legacy shared source. The saved image and a still-private upload both carry the original uploader in their path.
  const draft = await app.images.upload(b.caller, { workspaceId: b.workspaceId, parentId: b.folderId },
    async () => ({ bytes: Buffer.from("private draft"), width: 8, height: 8 }));
  for (const id of [b.imageId, draft.id]) {
    const path = `uploads/${a.identity.id}/${id}.webp`;
    await pool.query("UPDATE knowledge_assets SET uploaded_by=?, source_path=?, source_path_hash=SHA2(?,256) WHERE id=?", [a.identity.id, path, path, id]);
  }
  await erase(a);
  expect(await app.shares.readSharedImage(b.token, b.imageId)).toBeTruthy();
  expect(await pool.query("SELECT 1 FROM knowledge_asset_blobs WHERE asset_id=?", [draft.id])).toHaveLength(0);
  const [asset] = await pool.query("SELECT uploaded_by, source_path, BINARY source_path_hash=BINARY SHA2(source_path,256) AS consistent FROM knowledge_assets WHERE id=?", [b.imageId]);
  expect(asset.uploaded_by).toBe("00000000-0000-0000-0000-000000000000");
  expect(asset.source_path).not.toContain(a.identity.id);
  expect(asset.consistent).toBe(1);
});

it("revokes a legacy link issued outside My Space, clears the cached sharer and keeps the original document", async () => {
  const issuer = await account("Former issuer");
  const owner = await note(await account("Owner"));
  const reader = await account("Reader");
  await app.savedShares.save(reader.caller, owner.token);
  const thread = await discussion(reader, owner);
  // Modern links require the personal owner. Simulate an older link whose workspace changed.
  await pool.query("UPDATE document_share_links SET created_by=?, label='Personal label' WHERE id=?", [issuer.identity.id, owner.link.id]);
  await pool.query("UPDATE saved_document_shares SET saved_shared_by_name='Former issuer' WHERE share_link_id=?", [owner.link.id]);
  await erase(issuer);
  await expect(app.shares.readShared(owner.token)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  const [cached] = await pool.query("SELECT saved_shared_by_name FROM saved_document_shares WHERE share_link_id=?", [owner.link.id]);
  expect(cached.saved_shared_by_name).toBe("Deleted account");
  const [old] = await pool.query("SELECT created_by, label, revoked_at FROM document_share_links WHERE id=?", [owner.link.id]);
  expect(old).toMatchObject({ created_by: "00000000-0000-0000-0000-000000000000", label: null });
  expect(old.revoked_at).not.toBeNull();
  expect(await pool.query("SELECT body FROM document_review_comments WHERE thread_id=?", [thread.id])).toHaveLength(2);
  const fresh = await app.shares.create(owner.caller, { documentId: owner.documentId });
  expect(await app.shares.readShared(fresh.path.slice(3))).toMatchObject({ title: "A project" });
});

it.each([true, false])("redacts structured audit references while preserving other fields (autoJsonMap=%s)", async autoJsonMap => {
  const departing = await account();
  const other = await account();
  const id = uuidv7();
  const label = departing.identity.id;
  await pool.query(`INSERT INTO workspace_audit_events (id, workspace_id, actor_user_id, actor_kind, event_type, target_type, target_id, payload)
    VALUES (?, ?, ?, 'USER', 'SHARE_RECIPIENT_ADDED', 'USER', ?, ?)`,
  [id, other.workspaceId, other.identity.id, departing.identity.id, JSON.stringify({
    label, userId: departing.identity.id.toUpperCase(), proposedBy: departing.identity.id, recipientIds: [departing.identity.id, other.identity.id],
  })]);
  const driver = mariadb.createPool({ ...databaseConfig("test"), autoJsonMap, initSql: SESSION_ISOLATION_SQL, connectionLimit: 1 });
  try {
    const [raw] = await driver.query("SELECT payload FROM workspace_audit_events WHERE id=?", [id]);
    expect(typeof raw.payload).toBe(autoJsonMap ? "object" : "string");
    await new MariaDbAccountDeletionStore(driver).erase({
      userId: departing.identity.id, empId: departing.identity.emp_id, workspaceId: departing.workspaceId, authority: "google",
    });
  } finally {
    await driver.end();
  }
  const [audit] = await pool.query("SELECT target_id, payload FROM workspace_audit_events WHERE id=?", [id]);
  const nil = "00000000-0000-0000-0000-000000000000";
  expect(audit.target_id).toBeNull();
  expect(audit.payload).toEqual({ label, userId: nil, proposedBy: nil, recipientIds: [nil, other.identity.id] });
});

it("keeps surviving replies maintainable when several deleted reviewers collectively exceed one creator's limit", async () => {
  const owner = await note(await account("Owner"));
  const first = await account("First");
  const other = await account("Second");
  for (let n = 0; n < REVIEW_LIMITS.visibleOpenPerCreator; n++) await discussion(first, owner, randomUUID());
  await expect(discussion(first, owner, randomUUID())).rejects.toMatchObject({ code: "CAPACITY_EXCEEDED" });
  const thread = await discussion(other, owner);
  await erase(first);
  await erase(other);
  const target = { documentId: owner.documentId, threadId: thread.id };
  await app.reviews.setResolution(owner.caller, { ...target, status: "RESOLVED" });
  await app.reviews.setResolution(owner.caller, { ...target, status: "OPEN" });
  await app.reviews.setVisibility(owner.caller, { ...target, visibility: "HIDDEN" });
  await app.reviews.setVisibility(owner.caller, { ...target, visibility: "VISIBLE" });
  const { threads } = await app.reviews.queryForLink(null, owner.token);
  expect(threads).toHaveLength(REVIEW_LIMITS.visibleOpenPerCreator + 1);
  expect(threads.find(row => row.id === thread.id)?.status).toBe("OPEN");
});
