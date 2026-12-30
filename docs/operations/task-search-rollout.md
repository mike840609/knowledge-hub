# Task Search rollout and recovery

**English** · [繁體中文](task-search-rollout.zh-TW.md)

For the initial search rollout, complete the checks below before enabling reads.
For an existing installation adding Codex, back up the database and apply
migration 041 before accepting Codex exports. The migration widens the agent
constraint on `task_result_search`. It preserves existing projections and
bindings. No additional backfill or read flag change is needed for Codex.
Upgrade every reader and writer before the first Codex export. After that,
keep readers that understand Codex even if you turn search off. Older versions
can reject a saved task when parsing its agent field.

## First deployment and cutover

1. Keep `TASK_SEARCH_READ_ENABLED=false` in **all** application instances.
   The task results list in Agents reads directly from immutable task
   revisions and remains available while the search projection is incomplete.
2. Apply the MariaDB migrations, including 034 (creates `task_result_search`)
   and 041 (adds Codex), before routing export writes to the new code.
   Upgrade **every** writer before backfilling. An old writer can commit unindexed
   new revisions. Check rollouts, serverless aliases, workers and any old
   deployment still receiving requests. Do not enable the read flag yet.
3. Run `npx tsx scripts/db/backfill-task-search.ts --target dev --check`
   to see missing/stale projection rows. Use the correct target's database
   configuration. With `--target dev`, `KM_DB_URL` **takes precedence**
   when set and may point to a remote staging or production database. Verify
   the host and database name from the environment *before* executing
   `--check` or any `--run` backfill. The `test` and `e2e` targets
   ignore `KM_DB_URL` and use their separate test database settings.
4. Run `npx tsx scripts/db/backfill-task-search.ts --target dev --run --batch-size 100`.
   You may use `--max-batches 5` to bound one operation. It is safe to
   interrupt and rerun. Each result is processed transactionally under the
   existing Task row lock, from the latest committed artifact. A stale batch
   cannot overwrite a larger revision number. Repeated runs are idempotent.
5. Repeat `--check` **after** all the batches finish. Verify that the JSON output
   reports `missing:0, mismatched:0, complete:true`. This checks consistency
   in one database statement. Confirm all writers are upgraded separately.
   Repeat the check immediately before read cutover.
6. Only after all checks pass, coordinate `TASK_SEARCH_READ_ENABLED=true`
   for **all reader instances**, with a complete deployment/redeploy as
   appropriate to the platform. Test owner/foreign Workspace behavior and
   compare legacy and indexed reads before considering this complete.

## If a stage fails

- If **backfill stops**, leave `TASK_SEARCH_READ_ENABLED=false`.
  Inspect the error and rerun bounded batches. Do **not** delete or rewrite
  task artifacts. An interrupted backfill does not hide Tasks on the legacy
  reader.
- If **search fails after cutover**, roll back the feature flag to
  `false` on **all readers** (for Vercel, promote a validated deployment
  with the flag off, or redeploy with the previous setting). This returns
  to the original Tasks listing without removing projections or history.
  Validate the rollback path. The flag is read server-side only.
- If **writer versions differ**, keep the flag off, upgrade every writer, rerun
  backfill/consistency and only then retry cutover.
- If **search is slow**, check for the five-second MariaDB statement timeout.
  The error response omits the query text. Run the opt-in benchmark
  `KM_TASK_SEARCH_PERF=1 npm run test:integration -- --reporter=default tests/integration/task-search-performance.test.ts`.
  It seeds one owner with synthetic 100 / 1,000 / 10,000 Task projections,
  records five-sample p95 plus scoped EXPLAIN for unfiltered, keyword,
  combined and relevance-ranked agent queries at each size, and cleans up
  its fixture. The usual PR checks skip this opt-in benchmark. Run it on an
  isolated test database and look for `TASK_SEARCH_PERF_100_1000_10000`.
  **Record the revision, measurements and query plans before read cutover.**
  Check p95 and timeout rates against real tenant data after rollout. Use
  the query plan to evaluate any proposed index.

## Scope

The search projection is derived from the **latest** immutable artifact.
Search reads require a verified caller, an ACTIVE owned PERSONAL Workspace and
SQL predicates on both Workspace and owner. A revoked export binding's task
history remains visible to its owner. An active export credential can read
through the agent API only in the binding’s own My Space. Revocation stops
that credential from reading or exporting. The Tasks page uses completion
order and a cursor. Agent search ranks titles before selecting up to 20 hits
and one extra row for `hasMore`.
