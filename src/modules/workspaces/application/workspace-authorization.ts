import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { WorkspaceMembershipRepository } from "../ports/workspace-membership-repository";
import type { Workspace } from "../domain/workspace";
import type { WorkspaceRepository } from "../ports/workspace-repository";
import type { WorkspaceCapability } from "../domain/workspace-capability";
import { PERSONAL_CAPABILITIES } from "../domain/workspace-capability";
import { WorkspaceAccessDeniedError, WorkspaceNotFoundError } from "../domain/errors";

export function requireWorkspaceDiscover(capabilities: ReadonlySet<WorkspaceCapability>): void {
  if (!capabilities.has("workspace.discover")) {
    throw new WorkspaceNotFoundError();
  }
}

export function requireWorkspaceRead(capabilities: ReadonlySet<WorkspaceCapability>): void {
  requireWorkspaceDiscover(capabilities);
  if (!capabilities.has("document.read")) {
    throw new WorkspaceAccessDeniedError();
  }
}

/** A legacy grant alone never identifies a person's private space. */
export async function evaluateWorkspaceCapabilities(
  repositories: {
    workspaces: Pick<WorkspaceRepository, "findById">;
    workspaceMemberships: Pick<WorkspaceMembershipRepository, "find">;
  },
  caller: CallerContext,
  workspaceId: string,
): Promise<Set<WorkspaceCapability>> {
  if (caller.personalWorkspaceOnly && caller.personalWorkspaceOnly !== workspaceId) return new Set();
  const workspace = await repositories.workspaces.findById(workspaceId);
  return evaluatePersonalCapabilities(repositories.workspaceMemberships, caller, workspace);
}

/** Reuse the transaction's row, including the locked row for mutations. */
export async function evaluatePersonalCapabilities(
  memberships: Pick<WorkspaceMembershipRepository, "find">,
  caller: CallerContext,
  workspace: Workspace | null,
): Promise<Set<WorkspaceCapability>> {
  if (workspace?.workspaceType !== "PERSONAL" || workspace.personalOwnerUserId !== caller.identity.id) return new Set();
  if (caller.personalWorkspaceOnly && caller.personalWorkspaceOnly !== workspace.id) return new Set();
  const membership = await memberships.find(workspace.id, caller.identity.id);
  if (membership?.membershipSource !== "SYSTEM_PERSONAL" || membership.role !== "OWNER") return new Set();
  return new Set(PERSONAL_CAPABILITIES);
}
