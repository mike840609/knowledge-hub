# Tasks page: completion order with task search off

**Status:** Implemented. Amends the [task search design](2026-11-06-task-search-filters-list-ux-design.md)
(flag-off list order) and the [Agents destination](2026-11-27-agents-destination-design.md)
("Recent task results").

## Problem

PR #401 ordered the Agents page's recent task results by `completedAt`, the time the agent finished. That is
the artifact's `completedAt`, not the time the result was ingested. With `TASK_SEARCH_READ_ENABLED` off, the
service still returned results newest-created first (`ORDER BY t.id DESC`, UUIDv7). So the Agents page
reordered only the 50 newest-created results, which was a recorded limitation, and its "View all" opened a
Tasks page in a different order.

## Decision

With task search off, the Tasks list orders by completion time **in the query**:
`completedAt DESC, taskResultId DESC`. That is the order and keyset task search already uses.

- **Where the sort key comes from.** It cannot come from the search projection (`task_result_search`). The task
  search design requires no projection-dependent reads while the flag is off, because the projection may not be
  backfilled. It cannot be sorted from `JSON_VALUE` text either, because offsets make text order different from
  instant order. So migration 038 adds `task_result_revisions.completed_at_epoch_ms`, a `PERSISTENT` generated
  column that MariaDB derives from the revision's own `artifact_json`.
  - Revisions are immutable, so the column cannot drift.
  - The application never writes it.
  - The `ALTER` computes it for every existing row, so there is no backfill.
- **Same milliseconds as search.** The column uses integer days-from-civil arithmetic, the same normalization the
  projection gets from `Date.parse`.
  - Fractions past the millisecond are truncated toward the earlier millisecond.
  - Years 0000–9999 and offsets up to ±23:59 are covered.
  - `DATETIME` and `TO_DAYS` cannot represent that range, so neither is used.
  - An integration test compares the column with `Date.parse` and with the projection on edge values. 3,000
    random values were also checked against MariaDB 10.11 during development.
- **Cursor.** It is task search's opaque v1 cursor `(completedAtEpochMs, taskResultId)`, bound to the criteria
  digest of an unfiltered query for that lifecycle and Workspace. So a flag-off "Older tasks" link stays valid
  if search is turned on.
  - Malformed cursors, cursors from the other lifecycle or Workspace, and old UUID-only cursors open the first
    page. Before this change, an unusable cursor also showed the first page.
  - Ties are broken by Task ID, so the order is total. On an unchanged dataset, no page boundary repeats or skips
    a task, even one that falls inside a tie. This is not snapshot isolation, as in the search design.
- **Results without a completion time.** Artifact V1 requires `completedAt`, and ingest validates it.
  - The column carries `CHECK (completed_at_epoch_ms IS NOT NULL)`, so the keyset never meets a NULL.
  - Migration 038's `beforeApply` gate counts stored revisions whose `completedAt` is missing or misshapen. If
    there are any, it refuses before a ledger row is written, instead of guessing where such a row belongs.
- **Index.** None is added. The filter (`task_results.lifecycle`, through the binding to the Workspace) and the
  sort key (on the latest revision) are on different tables, so no single index can serve both.
  - The plan is binding → task → revision (`eq_ref` on the unique `(task_result_id, revision_no)`) plus a sort
    over one owner's tasks. That is the same bounded per-owner corpus the search design accepts.
  - The sort reads the BIGINT, not the JSON.

## What changes

- `TaskExportStore.listTasks` takes a `TaskSearchCursor` instead of `beforeId`. It returns
  `completedAtEpochMs` on each row and orders by completion time.
- `TaskResultReadService.list` with the flag off issues and accepts the v1 cursor.
- **The Agents page limitation is removed.** `list` now returns completion order with the flag on or off, so the
  page takes the first five results, and `newestCompleted` is deleted. This is safe because the page only takes a
  prefix of the order it is given.

## What stays

- With task search on, the projection, relevance/filters, cursor and redirects are unchanged.
- The Tasks page UI, tabs, empty states and page size (50) are unchanged.
- The search projection, its backfill and the rollout runbook are unchanged.
