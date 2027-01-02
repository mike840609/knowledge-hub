import type { Pool } from "mariadb";
import { AuthRequiredError } from "@/modules/identity/domain/identity-session-errors";
import { HISTORY_ACTOR_ID } from "@/modules/identity/domain/user-identity";
import type { AccountDeletionStore, AccountDeletionTarget, DeletedAccount } from "@/modules/identity/ports/account-deletion-store";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuid";
import { affectedRows, asJsonObject, mapDatabaseError, type QueryConnection } from "./shared";

function changed(): never {
  throw new DomainError("IDENTITY_STATE_CHANGED", "The account or its workspace changed. Verify the account before continuing.");
}

async function lockTarget(db: QueryConnection, { userId, empId, workspaceId, authority }: AccountDeletionTarget) {
  // The user lock also fences new grants and writes with a foreign key to this account.
  if (!isUuid(userId)) throw new AuthRequiredError();
  const schema = await db.query<unknown[]>("SELECT 1 FROM schema_migrations WHERE version=43 AND state='APPLIED'");
  if (!schema.length) throw new Error("Account deletion requires migration 043.");
  const [user] = await db.query<{ emp_id: string }[]>("SELECT emp_id FROM users WHERE id=? FOR UPDATE", [userId]);
  if (!user || user.emp_id !== empId) throw new AuthRequiredError();
  const links = await db.query<{ provider: string }[]>("SELECT provider FROM external_identity_links WHERE hub_user_id=? FOR UPDATE", [userId]);
  if (authority === "google") {
    if (!workspaceId || !links.some(link => link.provider === "google")) throw new AuthRequiredError();
    if (links.length !== 1) throw new DomainError("ACCOUNT_REQUIRES_OPERATOR", "Ask your operator to verify the account's additional sign-in methods.");
  }

  // No workspace name, membership, organisation or creator field is an ownership proof.
  const [personal] = await db.query<{ id: string }[]>(
    "SELECT id FROM workspaces WHERE workspace_type='PERSONAL' AND personal_owner_user_id=? FOR UPDATE", [userId]);
  if ((personal?.id ?? null) !== workspaceId) changed();

  const teams = await db.query<{ id: string }[]>(
    `SELECT w.id FROM workspace_memberships m JOIN workspaces w ON w.id=m.workspace_id
     WHERE m.user_id=? AND m.role='OWNER' AND w.workspace_type='TEAM' ORDER BY w.id FOR UPDATE`, [userId]);
  for (const team of teams) {
    const others = await db.query<unknown[]>(
      `SELECT user_id FROM workspace_memberships WHERE workspace_id=? AND user_id<>?
       AND role='OWNER' AND membership_source='DIRECT' LIMIT 1 FOR UPDATE`, [team.id, userId]);
    if (!others.length) throw new DomainError("LAST_TEAM_OWNER", "Ask your operator to assign another owner for each Team you own first.");
  }

  // A binding's owner has no user FK. A mismatch is an integrity problem, never authority to delete a different space.
  const bindings = await db.query<{ workspace_id: string; owner_user_id: string }[]>(
    "SELECT workspace_id, owner_user_id FROM task_export_bindings WHERE owner_user_id=? OR workspace_id=? FOR UPDATE", [userId, workspaceId]);
  if (bindings.some(row => row.workspace_id !== workspaceId || row.owner_user_id !== userId)) changed();
}

async function eraseTasks(db: QueryConnection, workspaceId: string) {
  for (const child of ["task_result_references", "task_result_revisions", "task_result_search"]) {
    await db.query(`DELETE c FROM ${child} c JOIN task_results t ON t.id=c.task_result_id
      JOIN task_export_bindings b ON b.id=t.binding_id WHERE b.workspace_id=?`, [workspaceId]);
  }
  for (const child of ["task_results", "task_export_credentials"]) {
    await db.query(`DELETE c FROM ${child} c JOIN task_export_bindings b ON b.id=c.binding_id WHERE b.workspace_id=?`, [workspaceId]);
  }
  await db.query("DELETE FROM task_export_bindings WHERE workspace_id=?", [workspaceId]);
}

async function erasePrivateShares(db: QueryConnection, workspaceId: string) {
  // Each link has exactly one target. Follow it to its actual source even if the link is expired or revoked.
  const scope = `LEFT JOIN knowledge_documents doc ON doc.id=l.document_id
    LEFT JOIN knowledge_tree_nodes folder ON folder.id=l.folder_node_id
    JOIN knowledge_sources source ON source.id=COALESCE(l.source_id, doc.source_id, folder.source_id)
    WHERE source.workspace_id=?`;
  for (const table of ["document_share_link_views", "saved_document_shares", "review_thread_follows",
    "review_comment_mentions", "document_share_link_proposals", "document_share_link_recipients"]) {
    await db.query(`DELETE child FROM ${table} child JOIN document_share_links l ON child.share_link_id=l.id ${scope}`, [workspaceId]);
  }
  await db.query("DELETE FROM share_comment_events WHERE workspace_id=?", [workspaceId]);
  const ownedDocuments = `JOIN knowledge_documents d ON d.id=t.document_id
    JOIN knowledge_sources s ON s.id=d.source_id WHERE s.workspace_id=?`;
  await db.query(`DELETE c FROM document_review_comments c JOIN document_review_threads t ON t.id=c.thread_id ${ownedDocuments}`, [workspaceId]);
  for (const table of ["document_review_threads", "document_review_write_events"]) {
    await db.query(`DELETE t FROM ${table} t ${ownedDocuments}`, [workspaceId]);
  }
  await db.query(`DELETE l FROM document_share_links l ${scope}`, [workspaceId]);
}

async function eraseWorkspace(db: QueryConnection, workspaceId: string, userId: string) {
  await eraseTasks(db, workspaceId);
  await erasePrivateShares(db, workspaceId);
  for (const table of ["workspace_audit_events", "workspace_group_mappings", "workspace_memberships", "sync_run_changes"]) {
    await db.query(`DELETE FROM ${table} WHERE workspace_id=?`, [workspaceId]);
  }
  const sourceScope = "JOIN knowledge_sources s ON s.id=t.source_id WHERE s.workspace_id=?";
  const documentScope = `JOIN knowledge_documents t ON t.id=c.document_id ${sourceScope}`;
  for (const table of ["knowledge_document_links", "knowledge_link_index"]) {
    await db.query(`DELETE c FROM ${table} c ${documentScope}`, [workspaceId]);
  }
  for (const table of ["sync_runs", "source_entries"]) {
    await db.query(`DELETE t FROM ${table} t ${sourceScope}`, [workspaceId]);
  }
  // Break only this workspace's parent and current-revision cycles. Never disable FK checks.
  await db.query(`UPDATE knowledge_tree_nodes t JOIN knowledge_sources s ON s.id=t.source_id
    SET t.parent_id=NULL WHERE s.workspace_id=?`, [workspaceId]);
  await db.query(`DELETE t FROM knowledge_tree_nodes t ${sourceScope}`, [workspaceId]);
  await db.query(`UPDATE knowledge_documents t JOIN knowledge_sources s ON s.id=t.source_id
    SET t.current_revision_id=NULL WHERE s.workspace_id=?`, [workspaceId]);
  // Migration 042 cascades revision → image references and asset → bytes. An unexpected
  // reference from a surviving revision blocks deletion and rolls back the entire operation.
  await db.query(`DELETE c FROM knowledge_revisions c ${documentScope}`, [workspaceId]);
  for (const table of ["knowledge_documents", "knowledge_assets"]) {
    await db.query(`DELETE t FROM ${table} t ${sourceScope}`, [workspaceId]);
  }
  await db.query("DELETE FROM knowledge_sources WHERE workspace_id=?", [workspaceId]);
  const result = await db.query("DELETE FROM workspaces WHERE id=? AND workspace_type='PERSONAL' AND personal_owner_user_id=?", [workspaceId, userId]);
  if (affectedRows(result) !== 1) changed();
}

async function erasePersonalRecords(db: QueryConnection, userId: string, workspaceId: string | null) {
  for (const table of ["personal_items", "document_read_progress", "document_read_activity"]) {
    await db.query(`DELETE FROM ${table} WHERE user_id=? OR workspace_id=?`, [userId, workspaceId]);
  }
  // The staged files belong to the import snapshot and cascade with it.
  await db.query("DELETE FROM source_import_snapshots WHERE created_by=? OR workspace_id=?", [userId, workspaceId]);
  for (const table of ["workspace_memberships", "feedback_reports", "document_review_write_events",
    "saved_document_shares", "review_thread_follows", "document_share_link_recipients"]) {
    await db.query(`DELETE FROM ${table} WHERE user_id=?`, [userId]);
  }
  await db.query("DELETE FROM document_share_link_proposals WHERE user_id=? OR proposed_by=?", [userId, userId]);
  await db.query("DELETE FROM share_comment_events WHERE created_by_user_id=? OR mentioned_user_id=?", [userId, userId]);
  await db.query(`DELETE m FROM review_comment_mentions m JOIN document_review_comments c ON c.id=m.comment_id
    WHERE m.mentioned_user_id=? OR c.author_user_id=?`, [userId, userId]);
}

/** Audit events duplicate user IDs outside foreign keys. Leave unrelated labels and targets untouched. */
async function redactAuditReferences(db: QueryConnection, userId: string) {
  await db.query("UPDATE workspace_audit_events SET target_id=NULL WHERE target_type='USER' AND target_id=?", [userId]);
  const matches = (value: unknown) => typeof value === "string" && value.toLowerCase() === userId;
  const marker = JSON.stringify(userId);
  let cursor: string | undefined;
  for (;;) {
    const rows: { id: string; payload: unknown }[] = await db.query(
      `SELECT id, payload FROM workspace_audit_events WHERE ${cursor ? "id>? AND " : ""}
       LOCATE(?, LOWER(payload))>0 ORDER BY id LIMIT 200 FOR UPDATE`, cursor ? [cursor, marker] : [marker]);
    for (const { id, payload: raw } of rows) {
      const payload = asJsonObject(raw, "audit payload");
      const paths = ["userId", "proposedBy"].filter(key => matches(payload[key])).map(key => `$.${key}`);
      if (Array.isArray(payload.recipientIds)) {
        payload.recipientIds.forEach((value, i) => { if (matches(value)) paths.push(`$.recipientIds[${i}]`); });
      }
      if (!paths.length) continue;
      await db.query(`UPDATE workspace_audit_events SET payload=JSON_SET(payload, ${paths.map(() => "?, ?").join(", ")}) WHERE id=?`,
        [...paths.flatMap(path => [path, HISTORY_ACTOR_ID]), id]);
    }
    if (rows.length < 200) return;
    cursor = rows[rows.length - 1].id;
  }
}

/** Required provenance on *other* workspaces must never cascade into someone else's documents or replies. */
async function anonymizeHistory(db: QueryConnection, userId: string) {
  const nil = HISTORY_ACTOR_ID;
  // One anonymous, non-login actor, not a pseudonym per person. Migration 043 reserves its shape.
  // INSERT IGNORE reports zero for an existing actor even with CLIENT_FOUND_ROWS.
  const created = await db.query("INSERT IGNORE INTO users (id, emp_id, name, org_code) VALUES (?, ?, 'Deleted account', '-')", [nil, nil]);
  let references = 0;
  // A legacy Team upload can survive only when saved into someone else's history.
  // Generated upload paths include the user's UUID, so replace those too.
  await db.query(`DELETE a FROM knowledge_assets a LEFT JOIN knowledge_revision_assets r ON r.asset_id=a.id
    WHERE a.uploaded_by=? AND r.asset_id IS NULL`, [userId]);
  references += affectedRows(await db.query(`UPDATE knowledge_assets SET uploaded_by=?,
      source_path=CONCAT('uploads/deleted/', id, '.webp'), source_path_hash=SHA2(CONCAT('uploads/deleted/', id, '.webp'),256)
    WHERE uploaded_by=?`, [nil, userId]));
  // Modern links are confined to the creator's own workspace. A legacy link outside
  // it must retain its thread references, but no longer grant access or name its issuer.
  await db.query(`UPDATE saved_document_shares s JOIN document_share_links l ON l.id=s.share_link_id
    SET s.saved_shared_by_name='Deleted account' WHERE l.created_by=?`, [userId]);
  references += affectedRows(await db.query(`UPDATE document_share_links SET label=NULL, created_by=?,
    revoked_at=COALESCE(revoked_at, NOW(6)), revoked_by=COALESCE(revoked_by, ?) WHERE created_by=?`, [nil, nil, userId]));
  // Re-key with the globally unique row id because two reviewers can use the same idempotency key.
  references += affectedRows(await db.query(`UPDATE document_review_comments
    SET body='', deleted_at=COALESCE(deleted_at, NOW(6)), edited_at=NULL, idempotency_key=id, request_hash=REPEAT('0',64), author_user_id=?
    WHERE author_user_id=?`, [nil, userId]));
  references += affectedRows(await db.query(`UPDATE document_review_threads
    SET creation_idempotency_key=id, creation_request_hash=REPEAT('0',64), created_by=?
    WHERE created_by=?`, [nil, userId]));
  for (const table of ["document_review_threads", "document_review_comments"]) {
    await db.query(`UPDATE ${table} SET hidden_reason=NULL WHERE hidden_by=?`, [userId]);
  }
  for (const [table, fields] of Object.entries({
    workspaces: ["created_by", "archived_by"],
    workspace_memberships: ["created_by"],
    workspace_group_mappings: ["created_by"],
    workspace_audit_events: ["actor_user_id"],
    knowledge_sources: ["created_by", "updated_by", "archived_by"],
    knowledge_documents: ["created_by", "updated_by", "archived_by", "locked_by"],
    knowledge_tree_nodes: ["updated_by", "archived_by"],
    knowledge_revisions: ["created_by"],
    source_entries: ["updated_by", "archived_by"],
    sync_runs: ["triggered_by"],
    task_results: ["archived_by"],
    document_review_threads: ["hidden_by", "resolved_by"],
    document_review_comments: ["hidden_by"],
    document_share_links: ["revoked_by"],
    document_share_link_recipients: ["added_by"],
    document_share_link_proposals: ["decided_by"],
  })) {
    for (const field of fields) {
      references += affectedRows(await db.query(`UPDATE ${table} SET ${field}=? WHERE ${field}=?`, [nil, userId]));
    }
  }
  await redactAuditReferences(db, userId);
  if (!references && affectedRows(created) === 1) await db.query("DELETE FROM users WHERE id=?", [nil]);
}

export class MariaDbAccountDeletionStore implements AccountDeletionStore {
  constructor(private readonly pool: Pool) {}

  async erase(target: AccountDeletionTarget): Promise<DeletedAccount> {
    const db = await this.pool.getConnection();
    try {
      await db.beginTransaction();
      await lockTarget(db, target);
      const { userId, workspaceId } = target;
      const sources = await db.query<{ id: string }[]>("SELECT id FROM knowledge_sources WHERE workspace_id=? FOR UPDATE", [workspaceId]);
      const snapshots = await db.query<{ id: string }[]>("SELECT id FROM source_import_snapshots WHERE created_by=? FOR UPDATE", [userId]);
      await erasePersonalRecords(db, userId, workspaceId);
      if (workspaceId) await eraseWorkspace(db, workspaceId, userId);
      await anonymizeHistory(db, userId);
      await db.query("DELETE FROM external_identity_links WHERE hub_user_id=?", [userId]);
      if (affectedRows(await db.query("DELETE FROM users WHERE id=?", [userId])) !== 1) changed();
      await db.commit();
      return { sourceIds: sources.map(row => row.id), snapshotIds: snapshots.map(row => row.id) };
    } catch (error) {
      try { await db.rollback(); } catch { /* Preserve the first error. */ }
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    } finally {
      db.release();
    }
  }
}
