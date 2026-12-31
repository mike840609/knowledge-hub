import { documentPath } from "@/lib/hub-paths";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { SourceUnitOfWork } from "../ports/unit-of-work";
import type { SyncRun } from "../domain/sync-run";
import type { SyncRunChange } from "../domain/sync-run-change";
import type { KnowledgeSource } from "../domain/source";
import {
  buildImportContentDiff,
  type ImportContentDiff,
} from "../domain/import-content-diff";
import { DomainError } from "@/shared/domain/errors";
export type SyncRunDetail = {
  run: SyncRun;
  source: KnowledgeSource;
  hasRecordedChanges: boolean;
  changes: (SyncRunChange & {
    href: string | null;
    diff: ImportContentDiff | null;
    revisionUnavailable: boolean;
  })[];
  nextOrdinal: number | null;
  /** Whether `changes` are the unchanged files that have warnings, rather than what the run changed. */
  unchanged: boolean;
  unchangedWithWarnings: number;
};
export class GetSyncRunDetailService {
  constructor(private readonly uow: SourceUnitOfWork) {}
  async get(
    caller: CallerContext,
    workspaceId: string,
    sourceId: string,
    runId: string,
    afterOrdinal = 0,
    unchanged = false,
  ): Promise<SyncRunDetail> {
    return this.uow.read(async (r) => {
      await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      const workspace = await r.workspaces.findById(workspaceId),
        source = await r.sources.findById(sourceId);
      const run = await r.syncRuns.findById(runId);
      if (
        !workspace ||
        !source ||
        source.workspaceId !== workspaceId ||
        !run ||
        run.sourceId !== sourceId
      )
        throw new DomainError("SOURCE_NOT_FOUND", "Sync history unavailable.");
      const rows = await r.syncRunChanges.listByRun(
        runId,
        Math.max(0, Math.floor(afterOrdinal)),
        51,
        unchanged,
      );
      const unchangedWithWarnings = await r.syncRunChanges.countUnchanged(runId);
      const hasRecordedChanges =
        rows.length > 0 ||
        unchangedWithWarnings > 0 ||
        (await r.syncRunChanges.listByRun(runId, 0, 1)).length > 0;
      const page = rows.slice(0, 50);
      const revisionIds = [
        ...new Set(
          page
            .flatMap((c) => [c.beforeRevisionId, c.afterRevisionId])
            .filter((id): id is string => id !== null),
        ),
      ];
      const revisionById = new Map(
        (await r.revisions.findByIds(revisionIds)).map((revision) => [
          revision.id,
          revision,
        ]),
      );
      const changes = page.map((c) => {
        const before = c.beforeRevisionId
          ? revisionById.get(c.beforeRevisionId) ?? null
          : null;
        const after = c.afterRevisionId
          ? revisionById.get(c.afterRevisionId) ?? null
          : null;
        const selected = after ?? (!c.afterRevisionId ? before : null);
        const revisionUnavailable = Boolean(
          (c.beforeRevisionId && !before) ||
            (c.afterRevisionId && !after) ||
            (selected && selected.documentId !== c.documentId),
        );
        return {
          ...c,
          revisionUnavailable,
          href:
            selected && c.documentId && !revisionUnavailable
              ? `${documentPath(workspaceId, sourceId, c.documentId)}?revision=${selected.revisionNo}&includeArchived=true`
              : null,
          diff:
            !unchanged && !revisionUnavailable && c.kind === "DOCUMENT" && (before || after)
              ? buildImportContentDiff(before, after)
              : null,
        };
      });
      return {
        run,
        source,
        hasRecordedChanges,
        changes,
        unchanged,
        unchangedWithWarnings,
        nextOrdinal:
          rows.length > 50 ? changes[changes.length - 1].ordinal : null,
      };
    });
  }
}
