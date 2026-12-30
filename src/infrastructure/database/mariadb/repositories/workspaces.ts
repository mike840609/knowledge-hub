import { IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import type { Workspace, WorkspaceInsert, WorkspaceLifecycleState, WorkspaceType } from "@/modules/workspaces/domain/workspace";
import { PersonalProvisioningUnavailableError } from "@/modules/workspaces/domain/errors";
import type { WorkspaceAccessRow, WorkspaceLookup, WorkspaceRepository } from "@/modules/workspaces/ports/workspace-repository";
import type { QueryConnection, DbRow } from "./shared";
import { asDate, asNullableDate, readByIds } from "./shared";
import { asMembershipSource, asRole } from "./workspace-memberships";

function asWorkspaceType(value: unknown): WorkspaceType | null {
  if (value === null || typeof value === "undefined") return null;
  if (value === "PERSONAL" || value === "TEAM") return value;
  throw new IntegrityViolationError("Database returned an invalid workspace_type.");
}

function asLifecycleState(value: unknown): WorkspaceLifecycleState | null {
  if (value === null || typeof value === "undefined") return null;
  if (value === "ACTIVE" || value === "ARCHIVED") return value;
  throw new IntegrityViolationError("Database returned an invalid lifecycle_state.");
}

function asNullableId(value: unknown): string | null {
  if (value === null || typeof value === "undefined") return null;
  return String(value);
}

function isUnknownColumnError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && String((error as { code: unknown }).code) === "ER_BAD_FIELD_ERROR") return true;
  return "errno" in error && Number((error as { errno: unknown }).errno) === 1054;
}

function mapWorkspace(row: DbRow): Workspace {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
    workspaceType: asWorkspaceType(row.workspace_type),
    personalOwnerUserId: asNullableId(row.personal_owner_user_id),
    lifecycleState: asLifecycleState(row.lifecycle_state),
    createdBy: asNullableId(row.created_by),
    archivedBy: asNullableId(row.archived_by),
    archivedAt: asNullableDate(row.archived_at),
  };
}

export const EXCLUSIVE_LOCK_WAIT_SECONDS = 5;

export class MariaDbWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly connection: QueryConnection) {}

  async findForAccess(userId: string, lookup: WorkspaceLookup): Promise<WorkspaceAccessRow | null> {
    // Each lookup uses a unique workspace key and the membership primary
    // key. Preserve the workspace even when the caller has no grant.
    const personal = "personal" in lookup;
    let rows: DbRow[];
    try {
      rows = await this.connection.query<DbRow[]>(
        `SELECT w.*, m.role AS member_role, m.membership_source AS member_source
         FROM workspaces w
         LEFT JOIN workspace_memberships m ON m.workspace_id = w.id AND m.user_id = ?
         WHERE ${personal ? "w.personal_owner_user_id" : "w.id"} = ?`,
        [userId, personal ? userId : lookup.workspaceId],
      );
    } catch (error) {
      if (isUnknownColumnError(error)) throw new PersonalProvisioningUnavailableError();
      throw error;
    }
    const row = rows[0];
    if (!row) return null;
    const workspace = mapWorkspace(row);
    if (personal && workspace.workspaceType !== "PERSONAL") {
      throw new IntegrityViolationError("Database returned a non-PERSONAL workspace for a personal owner lookup.");
    }
    return { workspace, role: asRole(row.member_role), membershipSource: asMembershipSource(row.member_source) };
  }

  async findById(workspaceId: string): Promise<Workspace | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM workspaces WHERE id = ?", [workspaceId]);
    return rows[0] ? mapWorkspace(rows[0]) : null;
  }

  async findByIds(workspaceIds: readonly string[]): Promise<Workspace[]> {
    return (await readByIds(workspaceIds, (placeholders, batch) => this.connection.query<DbRow[]>(`SELECT * FROM workspaces WHERE id IN (${placeholders})`, batch))).map(mapWorkspace);
  }

  async lockById(workspaceId: string): Promise<Workspace | null> {
    // A pending FOR UPDATE queues every later shared request behind it, so behind a long
    // Apply it would stall all writers for the full 50 s lock wait. Give up after 5 s as
    // WORKSPACE_BUSY instead (2026-10-07 shared write lock design).
    const rows = await this.connection.query<DbRow[]>(`SELECT * FROM workspaces WHERE id = ? FOR UPDATE WAIT ${EXCLUSIVE_LOCK_WAIT_SECONDS}`, [workspaceId]);
    return rows[0] ? mapWorkspace(rows[0]) : null;
  }

  async lockSharedById(workspaceId: string): Promise<Workspace | null> {
    // MariaDB 10.11 rejects MySQL's FOR SHARE as a parse error.
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM workspaces WHERE id = ? LOCK IN SHARE MODE", [workspaceId]);
    return rows[0] ? mapWorkspace(rows[0]) : null;
  }

  async findPersonalByOwnerUserId(ownerUserId: string): Promise<Workspace | null> {
    let rows: DbRow[];
    try {
      rows = await this.connection.query<DbRow[]>("SELECT * FROM workspaces WHERE personal_owner_user_id = ? LIMIT 1", [ownerUserId]);
    } catch (error) {
      if (isUnknownColumnError(error)) {
        throw new PersonalProvisioningUnavailableError();
      }
      throw error;
    }
    const row = rows[0];
    if (!row) return null;
    const workspace = mapWorkspace(row);
    if (workspace.workspaceType !== "PERSONAL") {
      throw new IntegrityViolationError("Database returned a non-PERSONAL workspace for a personal owner lookup.");
    }
    return workspace;
  }

  async insert(workspace: WorkspaceInsert): Promise<void> {
    if (workspace.workspaceType !== "PERSONAL" || !workspace.personalOwnerUserId) {
      throw new IntegrityViolationError("Workspace insert requires a personal owner.");
    }
    if (workspace.lifecycleState !== "ACTIVE" && workspace.lifecycleState !== "ARCHIVED") {
      throw new IntegrityViolationError("Workspace insert requires an explicit lifecycleState.");
    }
    await this.connection.query(
      `INSERT INTO workspaces (id, name, workspace_type, personal_owner_user_id, lifecycle_state, created_by, archived_by, archived_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        workspace.id, workspace.name, workspace.workspaceType, workspace.personalOwnerUserId,
        workspace.lifecycleState, workspace.createdBy, workspace.archivedBy, workspace.archivedAt,
        workspace.createdAt, workspace.updatedAt,
      ],
    );
  }
}
