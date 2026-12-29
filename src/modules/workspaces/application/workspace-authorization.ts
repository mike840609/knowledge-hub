import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { WorkspaceMembershipRepository } from "../ports/workspace-membership-repository";
import type { WorkspaceMembership } from "../domain/workspace-membership";
import type { Workspace } from "../domain/workspace";
import type { WorkspaceLookup, WorkspaceRepository } from "../ports/workspace-repository";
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

function isPersonalOwner(caller: CallerContext, workspace: Workspace | null): workspace is Workspace {
  return workspace?.workspaceType === "PERSONAL" && workspace.personalOwnerUserId === caller.identity.id &&
    (!caller.personalWorkspaceOnly || caller.personalWorkspaceOnly === workspace.id);
}

/** A legacy grant alone never identifies a person's private space. */
function ownerCapabilities(grant: Pick<WorkspaceMembership, "role" | "membershipSource"> | null): Set<WorkspaceCapability> {
  if (grant?.membershipSource !== "SYSTEM_PERSONAL" || grant.role !== "OWNER") return new Set();
  return new Set(PERSONAL_CAPABILITIES);
}

/** Read both facts together on every check. A later service, even in the
 * same request, must see a membership change. */
export async function readWorkspaceAccess(
  workspaces: Pick<WorkspaceRepository, "findForAccess">,
  caller: CallerContext,
  lookup: WorkspaceLookup,
) {
  const denied = { workspace: null, capabilities: new Set<WorkspaceCapability>() };
  if ("workspaceId" in lookup && caller.personalWorkspaceOnly && caller.personalWorkspaceOnly !== lookup.workspaceId) return denied;
  const row = await workspaces.findForAccess(caller.identity.id, lookup);
  if (!row || !isPersonalOwner(caller, row.workspace)) return denied;
  return { workspace: row.workspace, capabilities: ownerCapabilities(row) };
}

export async function evaluateWorkspaceCapabilities(
  repositories: { workspaces: Pick<WorkspaceRepository, "findForAccess"> },
  caller: CallerContext,
  workspaceId: string,
): Promise<Set<WorkspaceCapability>> {
  return (await readWorkspaceAccess(repositories.workspaces, caller, { workspaceId })).capabilities;
}

/** Reuse the transaction's row, including the locked row for mutations. */
export async function evaluatePersonalCapabilities(
  memberships: Pick<WorkspaceMembershipRepository, "find">,
  caller: CallerContext,
  workspace: Workspace | null,
): Promise<Set<WorkspaceCapability>> {
  if (!isPersonalOwner(caller, workspace)) return new Set();
  return ownerCapabilities(await memberships.find(workspace.id, caller.identity.id));
}
