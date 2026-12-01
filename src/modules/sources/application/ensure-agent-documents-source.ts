import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import { IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceUnitOfWork } from "../ports/unit-of-work";

export const AGENT_DOCUMENTS_SOURCE_NAME = "Agent Documents";

type RoleSource = { id: string; status: "ACTIVE" | "ARCHIVED"; sourceRole?: string | null };

/** The Source is found by its role, never its name: a rename must not lose it (spec §3.1). */
function pickAgentDocuments(sources: readonly RoleSource[]): { id: string; status: "ACTIVE" | "ARCHIVED" } | null {
  const found = sources.find((source) => source.sourceRole === "AGENT_DOCUMENTS");
  return found ? { id: found.id, status: found.status } : null;
}

export function findAgentDocumentsSource(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
): Promise<{ id: string; status: "ACTIVE" | "ARCHIVED" } | null> {
  return unitOfWork.read(async (r) => {
    await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
    return pickAgentDocuments(await r.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));
  });
}

/**
 * Only the shared `content-write` lock is taken, never the exclusive one: the unique
 * key `uq_sources_workspace_role` makes a concurrent double insert fail instead of
 * duplicating, so no Workspace-wide serialization is needed. The loser of that race
 * re-reads and returns the winner's Source. An archived Source is returned as is; the
 * caller decides what that means.
 */
export async function ensureAgentDocumentsSource(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
): Promise<string> {
  const lookup = (repositories: Parameters<Parameters<SourceUnitOfWork["run"]>[0]>[0]) =>
    repositories.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }).then(pickAgentDocuments);
  try {
    return await unitOfWork.run(async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write");
      const existing = await lookup(repositories);
      if (existing) return existing.id;
      const now = new Date();
      const id = uuidv7();
      await repositories.sources.insert({
        id, name: AGENT_DOCUMENTS_SOURCE_NAME, workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "AGENT_DOCUMENTS",
        status: "ACTIVE", syncVersion: 0, createdBy: caller.identity.id, updatedBy: caller.identity.id,
        archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      return id;
    });
  } catch (error) {
    if (!(error instanceof IntegrityViolationError)) throw error;
    const winner = await unitOfWork.run(async (repositories) => {
      await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write");
      return lookup(repositories);
    });
    if (!winner) throw error;
    return winner.id;
  }
}
