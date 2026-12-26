import type { WorkspaceInsert } from "@/modules/workspaces/domain/workspace";
import type { WorkspaceMembershipInsert, WorkspaceRole } from "@/modules/workspaces/domain/workspace-membership";

// Legacy database records for migration and denial tests only.
/** TEAM workspaces are never personally owned and start ACTIVE. */
export function createTeamWorkspaceInsert(options: { id: string; name: string; createdBy: string | null; now: Date }): WorkspaceInsert {
  return {
    id: options.id,
    name: options.name,
    workspaceType: "TEAM",
    personalOwnerUserId: null,
    lifecycleState: "ACTIVE",
    createdBy: options.createdBy,
    archivedBy: null,
    archivedAt: null,
    createdAt: options.now,
    updatedAt: options.now,
  };
}

/** Ordinary governance grant onto a workspace (human or group-provisioned). */
export function createDirectMembership(options: { workspaceId: string; userId: string; role: WorkspaceRole; createdBy?: string | null; now: Date }): WorkspaceMembershipInsert {
  return {
    workspaceId: options.workspaceId,
    userId: options.userId,
    role: options.role,
    membershipSource: "DIRECT",
    createdAt: options.now,
    createdBy: options.createdBy ?? null,
    updatedAt: options.now,
  };
}
