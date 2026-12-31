import type { SyncRunChange, RunCursor } from "../domain/sync-run-change";
import type { SyncRun } from "../domain/sync-run";
/** What one run gives to read: its first documents in order, up to the limit, and the counts of all of them. */
export type ReadingChanges = {
  changes: SyncRunChange[];
  total: number;
  added: number;
  updated: number;
};
export interface SyncRunChangeRepository {
  /** The documents each run added or changed, with `limit` holding for each run by itself. A run with nothing to read is absent. */
  listReadingChanges(
    runIds: readonly string[],
    input: {
      userId: string;
      workspaceId: string;
      unreadOnly?: boolean;
      limit: number;
    },
  ): Promise<Map<string, ReadingChanges>>;
  listDiagnosticChanges(
    runId: string,
    afterOrdinal: number,
    limit: number,
  ): Promise<SyncRunChange[]>;
  insertMany(changes: SyncRunChange[]): Promise<void>;
  /** `unchanged` keeps only the files the run left as they were, or only the others; without it, every row. */
  listByRun(
    runId: string,
    afterOrdinal: number,
    limit: number,
    unchanged?: boolean,
  ): Promise<SyncRunChange[]>;
  /** An unchanged file is recorded only for its warnings, so this counts unchanged files with warnings. */
  countUnchanged(runId: string): Promise<number>;
  listAppliedRuns(
    workspaceId: string,
    options: { sourceId?: string; cursor?: RunCursor; limit: number },
  ): Promise<SyncRun[]>;
}
