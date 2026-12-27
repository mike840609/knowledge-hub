import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceUnitOfWork } from "../ports/unit-of-work";

export const DEFAULT_HUB_SOURCE_NAME = "Notes";

/**
 * Spec §5: every Workspace gets one lazily-created Hub Source so that authoring
 * has somewhere to put a first document.
 *
 * Runs in its own transaction on purpose (spec §5.2). The global lock order is
 * Source → Workspace, but there is no Source to lock yet, so this path takes the
 * Workspace lock alone and never holds both — no deadlock cycle with the four
 * existing Hub writers. Concurrent first writes serialize on that Workspace row
 * (taken exclusively only to create): the loser re-reads and reuses the winner's Source.
 *
 * Authorized as "content-write" (document.write), not "source-import": the user
 * action is authoring, and Source creation is only incidental (spec §5.4).
 */
type Candidate = { id: string; sourceType: string; status: string; name: string; sourceRole?: string | null };

/** By its mark, never its name: a rename must not lose it (new document titles and places design §2). */
function findDefaultHub(sources: readonly Candidate[]): string | null {
  return sources.find((source) => source.sourceRole === "NOTES" && source.status === "ACTIVE")?.id ?? null;
}

/** One named Notes that nothing has marked: a seed, or a Notes restored after a newer one took the mark and went. */
function findUnmarked(sources: readonly Candidate[]): string | null {
  return sources.find((source) => source.sourceType === "HUB" && source.status === "ACTIVE" && source.name === DEFAULT_HUB_SOURCE_NAME && (source.sourceRole ?? null) === null)?.id ?? null;
}

/**
 * Runs on every "New document" and on "New folder" without a Source, so its common
 * case — the Hub Source already exists — must not take the Workspace exclusively:
 * behind a long import Apply that would wait out the lock timeout, and while queued
 * it would also hold back every other writer in the Workspace (a pending FOR UPDATE
 * blocks new LOCK IN SHARE MODE requests). So it first looks under the shared lock,
 * like any writer, and only when the Source is missing takes the Workspace FOR UPDATE
 * in a second transaction, re-checks and marks or inserts (workspace shared write lock design).
 */
export async function ensureDefaultHubSource(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
): Promise<string> {
  const existing = await unitOfWork.run(async (repositories) => {
    await syncCallerIdentity(repositories.users, caller);
    await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write");
    return findDefaultHub(await repositories.sourcePolicy.listByWorkspaceId(workspaceId));
  });
  if (existing) return existing;

  return unitOfWork.run(async (repositories) => {
    await lockWorkspaceForMutation(repositories, caller, workspaceId, "content-write", { exclusive: true });
    const sources = await repositories.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true });
    const created = findDefaultHub(sources);
    if (created) return created;
    // An archived one gives the mark up: one Source of a Workspace holds it.
    const archived = sources.find((source) => source.sourceRole === "NOTES");
    if (archived) await repositories.sources.updateRole(archived.id, null, caller.identity.id);
    const unmarked = findUnmarked(sources);
    if (unmarked) {
      await repositories.sources.updateRole(unmarked, "NOTES", caller.identity.id);
      return unmarked;
    }
    const now = new Date();
    const id = uuidv7();
    await repositories.sources.insert({
      id, name: DEFAULT_HUB_SOURCE_NAME, workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "NOTES",
      status: "ACTIVE", syncVersion: 0, createdBy: caller.identity.id, updatedBy: caller.identity.id,
      archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    });
    return id;
  });
}

/**
 * Where a new document goes: into the Source of the folder it names, else into the default one. A folder of
 * another Workspace, or one that is not there, chooses nothing: the create is then refused as it always was.
 * Choosing reads two rows and grants nothing; `createDocument` locks the Source and checks the policy.
 */
export async function sourceForNewDocument(
  unitOfWork: SourceUnitOfWork,
  caller: CallerContext,
  workspaceId: string,
  parentId: string | null,
): Promise<string> {
  if (parentId !== null) {
    const chosen = await unitOfWork.read(async (repositories) => {
      const node = await repositories.tree.findById(parentId);
      const source = node && await repositories.sources.findById(node.sourceId);
      return source?.workspaceId === workspaceId ? source.id : null;
    });
    if (chosen) return chosen;
  }
  return ensureDefaultHubSource(unitOfWork, caller, workspaceId);
}
