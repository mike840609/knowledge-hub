import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { readWorkspaceAccess } from "@/modules/workspaces/application/workspace-authorization";
import { WorkspaceAccessDeniedError, WorkspaceArchivedError, WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";
import type { ImageOwner } from "../ports/own-image-repository";
import type { SourceRepositories } from "../ports/unit-of-work";

/** Earlier uploads are shown to, reused by and deleted for the person who owns this active My Space, and no one else. */
export async function requireImageOwner(r: SourceRepositories, caller: CallerContext, workspaceId: string): Promise<ImageOwner> {
  const { workspace, capabilities } = await readWorkspaceAccess(r.workspaces, caller, { workspaceId });
  if (!workspace || !capabilities.has("workspace.discover")) throw new WorkspaceNotFoundError();
  if (!capabilities.has("document.write")) throw new WorkspaceAccessDeniedError();
  if (workspace.lifecycleState === "ARCHIVED") throw new WorkspaceArchivedError();
  return { workspaceId, userId: caller.identity.id };
}
