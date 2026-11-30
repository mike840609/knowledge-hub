import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceUnitOfWork } from "../ports/unit-of-work";

export const AGENT_SPECS_SOURCE_NAME = "Agent Specs";

type RoleSource = { id: string; status: "ACTIVE" | "ARCHIVED"; sourceRole?: string | null };

/** The Source is found by its role, never its name: a rename must not lose it (spec §3.1). */
function pickAgentSpecs(sources: readonly RoleSource[]): { id: string; status: "ACTIVE" | "ARCHIVED" } | null {
  const found = sources.find((source) => source.sourceRole === "AGENT_SPECS");
  return found ? { id: found.id, status: found.status } : null;
}

export function findAgentSpecsSource(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
): Promise<{ id: string; status: "ACTIVE" | "ARCHIVED" } | null> {
  return unitOfWork.read(async (r) => {
    await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
    return pickAgentSpecs(await r.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));
  });
}

/**
 * Same two-transaction shape as `ensureDefaultHubSource`: look under the shared lock,
 * and only when the Source is missing take the Workspace exclusively, re-check and
 * insert. An archived Source is returned as is; the caller decides what that means.
 */
export async function ensureAgentSpecsSource(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
): Promise<string> {
  const existing = await unitOfWork.run(async (repositories) => {
    await syncCallerIdentity(repositories.users, caller);
    await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write");
    return pickAgentSpecs(await repositories.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));
  });
  if (existing) return existing.id;

  return unitOfWork.run(async (repositories) => {
    await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write", { exclusive: true });
    const created = pickAgentSpecs(await repositories.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));
    if (created) return created.id;
    const now = new Date();
    const id = uuidv7();
    await repositories.sources.insert({
      id, name: AGENT_SPECS_SOURCE_NAME, workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "AGENT_SPECS",
      status: "ACTIVE", syncVersion: 0, createdBy: caller.identity.id, updatedBy: caller.identity.id,
      archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    });
    return id;
  });
}
