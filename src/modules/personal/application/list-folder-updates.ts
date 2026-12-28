import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { SourceUnitOfWork } from "@/modules/sources/ports/unit-of-work";
import type {
  RunCursor,
  SyncRunChange,
} from "@/modules/sources/domain/sync-run-change";
import type { SyncRun } from "@/modules/sources/domain/sync-run";
import type { PersonalStore } from "@/modules/personal/ports/personal-store";
import { UPDATES_READ_KEY, updatesReadThrough } from "@/modules/personal/domain/updates-read";
import { DomainError } from "@/shared/domain/errors";
export type FolderUpdatesPage = {
  runs: {
    run: SyncRun;
    sourceName: string;
    changes: (SyncRunChange & { unread: boolean })[];
    totalChanges: number;
    added: number;
    updated: number;
    /** The run that created the folder here: its documents are not news. */
    firstImport: boolean;
  }[];
  nextCursor: RunCursor | null;
};
export class ListFolderUpdatesService {
  constructor(private readonly uow: SourceUnitOfWork, private readonly store: Pick<PersonalStore, "get">) {}
  async list(
    caller: CallerContext,
    workspaceId: string,
    input: {
      sourceId?: string;
      unreadOnly?: boolean;
      cursor?: RunCursor;
      limit: number;
      documentsPerRun?: number;
    },
  ): Promise<FolderUpdatesPage> {
    // The caller's own item, read before the transaction so that a request never holds two connections.
    const cleared = updatesReadThrough((await this.store.get(caller.identity.id, workspaceId, UPDATES_READ_KEY))?.value);
    const isFirstImport = (run: SyncRun) => run.basedOnVersion === 0;
    const isNews = (run: SyncRun) => !isFirstImport(run) && (!cleared || !run.completedAt || run.completedAt > cleared);
    return this.uow.run(async (r) => {
      await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      const workspace = await r.workspaces.findById(workspaceId);
      if (
        workspace?.workspaceType !== "PERSONAL" ||
        workspace.personalOwnerUserId !== caller.identity.id ||
        workspace.lifecycleState !== "ACTIVE"
      )
        throw new DomainError("WORKSPACE_NOT_FOUND", "My Space unavailable.");
      const limit = Math.max(1, Math.min(20, Math.floor(input.limit) || 20));
      const runs = await r.syncRunChanges.listAppliedRuns(workspaceId, {
        sourceId: input.sourceId,
        cursor: input.cursor,
        limit: limit + 1,
      });
      const selected = runs.slice(0, limit);
      const sources = new Map(
        (await r.sourcePolicy.listByWorkspaceId(workspaceId, {})).map(
          (source) => [source.id, source],
        ),
      );
      const readable = selected.filter((run) => {
        const source = sources.get(run.sourceId);
        return (
          source?.workspaceId === workspaceId && source.status === "ACTIVE" &&
          (!input.unreadOnly || isNews(run))
        );
      });
      const changesPerRun = await Promise.all(
        readable.map((run) =>
          r.syncRunChanges.listReadingChanges(run.id, {
            userId: caller.identity.id,
            workspaceId,
            unreadOnly: input.unreadOnly,
            limit: Math.max(1, Math.min(50, input.documentsPerRun ?? 50)),
          }),
        ),
      );
      const progress = await r.documentReadProgress.getMany(
        caller.identity.id,
        workspaceId,
        [
          ...new Set(
            changesPerRun.flatMap((result) =>
              result.changes.map((c) => c.documentId!),
            ),
          ),
        ],
      );
      const read = new Map(progress.map((p) => [p.documentId, p.revisionNo]));
      const groups: FolderUpdatesPage["runs"] = [];
      readable.forEach((run, index) => {
        const result = changesPerRun[index];
        const marked = result.changes.map((c) => ({
          ...c,
          unread: isNews(run) && c.afterRevisionNo! > (read.get(c.documentId!) ?? 0),
        }));
        if (marked.length)
          groups.push({
            run,
            sourceName: sources.get(run.sourceId)!.name,
            totalChanges: result.total,
            added: result.added,
            updated: result.updated,
            firstImport: isFirstImport(run),
            changes: marked,
          });
      });
      const last = selected[selected.length - 1];
      // Runs are in order of time: once one is cleared, so is everything older.
      const restCleared = input.unreadOnly && cleared && last?.completedAt && last.completedAt <= cleared;
      return {
        runs: groups,
        nextCursor:
          runs.length > limit && last?.completedAt && !restCleared
            ? { completedAt: last.completedAt.toISOString(), runId: last.id }
            : null,
      };
    });
  }
}
