import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { WorkspaceAccessDeniedError, WorkspaceArchivedError, WorkspaceNotFoundError } from "../domain/errors";
import { evaluatePersonalCapabilities } from "./workspace-authorization";
import type { Workspace } from "../domain/workspace";
import type { WorkspaceMembershipRepository } from "../ports/workspace-membership-repository";
import type { WorkspaceRepository } from "../ports/workspace-repository";

export type WorkspaceMutationRepositories = {
  workspaces: WorkspaceRepository;
  workspaceMemberships: WorkspaceMembershipRepository;
};

/** Lock after Snapshot and Source. Exclusive mode protects check-then-insert
 * operations that have no unique constraint. Revalidate ownership under the lock. */
export async function lockWorkspaceForMutation(
  repositories: WorkspaceMutationRepositories,
  caller: CallerContext,
  workspaceId: string,
  operation: "content-write" | "source-import",
  options: { exclusive?: boolean } = {},
): Promise<Workspace> {
  const locked = !options.exclusive
    ? await repositories.workspaces.lockSharedById(workspaceId)
    : await repositories.workspaces.lockById(workspaceId);
  if (!locked) throw new WorkspaceNotFoundError();
  const capabilities = await evaluatePersonalCapabilities(repositories.workspaceMemberships, caller, locked);
  const required = operation === "source-import" ? "source.manage" : "document.write";
  if (!capabilities.has(required)) throw new WorkspaceAccessDeniedError();
  if (locked.lifecycleState === "ARCHIVED") throw new WorkspaceArchivedError();
  return locked;
}
