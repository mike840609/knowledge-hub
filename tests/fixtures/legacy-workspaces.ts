import type { Pool } from "mariadb";
import type { WorkspaceRole } from "@/modules/workspaces/domain/workspace-membership";
import { uuidv7 } from "@/shared/ids/uuidv7";

// Simulate records from older installations without exposing these writes to the application.
export async function insertLegacyGrant(pool: Pool, workspaceId: string, userId: string, role: WorkspaceRole) {
  await pool.query("INSERT INTO workspace_memberships (workspace_id, user_id, role, membership_source) VALUES (?, ?, ?, 'DIRECT')", [workspaceId, userId, role]);
}

export async function insertLegacySpace(pool: Pool, ownerId: string) {
  const id = uuidv7();
  await pool.query("INSERT INTO workspaces (id, name, workspace_type, lifecycle_state) VALUES (?, 'Legacy', 'TEAM', 'ACTIVE')", [id]);
  await insertLegacyGrant(pool, id, ownerId, "OWNER");
  return id;
}
