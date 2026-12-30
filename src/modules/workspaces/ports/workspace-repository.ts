import type { Workspace, WorkspaceInsert } from "../domain/workspace";
import type { WorkspaceMembershipSource, WorkspaceRole } from "../domain/workspace-membership";

export type WorkspaceLookup = { workspaceId: string } | { personal: true };
export type WorkspaceAccessRow = {
  workspace: Workspace;
  role: WorkspaceRole | null;
  membershipSource: WorkspaceMembershipSource | null;
};

export interface WorkspaceRepository {
  /** A fresh workspace and this user's grant in the same read. */
  findForAccess(userId: string, lookup: WorkspaceLookup): Promise<WorkspaceAccessRow | null>;
  findById(workspaceId: string): Promise<Workspace | null>;
  /** Many Workspaces in few statements; missing ids are simply absent. */
  findByIds(workspaceIds: readonly string[]): Promise<Workspace[]>;
  /** Exclusive lock for create-if-missing operations. */
  lockById(workspaceId: string): Promise<Workspace | null>;
  /**
   * The same row LOCK IN SHARE MODE (workspace shared write lock design).
   * Content and import writers hold it so they do not queue behind one
   * another.
   */
  lockSharedById(workspaceId: string): Promise<Workspace | null>;
  insert(workspace: WorkspaceInsert): Promise<void>;
  /**
   * The caller's My Space by owner (spec §4.1). Requires migration 008;
   * implementations fail with a migration error when the governance
   * columns do not exist yet. Authorization never matches on the name.
   */
  findPersonalByOwnerUserId(ownerUserId: string): Promise<Workspace | null>;
}
