# Link index repair on deploy

Status: approved 2026-12-09.

Review record: the branch review found three Medium issues: no time limit, a spawn error or timeout
that failed the build, and one failing document that stopped the rest. The re-review then found
that SIGKILL on `npm` would not end the script. §2 holds what resolved all of them.

Amends
[`2026-10-24-vercel-layerbase-deployment-design.md`](2026-10-24-vercel-layerbase-deployment-design.md)
§3 (migrations during production builds) and the rollout runbook
[`docs/operations/document-link-index-rollout.md`](../../operations/document-link-index-rollout.md).

## Intent

PR #429 raised `LINK_EXTRACTOR_VERSION` from 1 to 2. Every document indexed by the old rules then
counted as stale. Backlinks and the graph said "Link index is updating (N documents). Backlinks
may be incomplete." until someone ran `npm run db:reindex-document-links` against production by
hand. Nobody did, because nothing in the deploy asked for it.

The repair script is already idempotent, resumable and safe while traffic is served. The
production build already reaches the database to run migrations. This change makes the build run
the repair too, so a release that changes the extraction rules repairs the index itself.

## Goals

- A production deploy leaves no document stale because of an older `LINK_EXTRACTOR_VERSION` or a
  missing index row (for example, documents written before migration 012).
- A deploy with nothing stale costs one query and prints `0 document(s) indexed`.
- A deployer can turn it off without a code change, as migrations can be turned off.

## Non-goals

- Changing what the index holds, how links are extracted, or how saves index themselves.
- A runtime or background repair inside the application.
- Repairing preview or development deployments. They have no database credentials
  (`vercel-ignore.mjs` skips their builds).

## Anti-goals

- A failed repair must not block a release. The index is derived data and decides no access
  (CLAUDE.md, "The link index is derived, and never decides access"). A release that cannot repair
  the index still serves correct pages; the note says the index is behind, which is true.
- It must not run before the migrations, or when they did not run. The tables it writes may not
  exist yet.

## Approaches considered

1. **A step in `scripts/vercel-build.mjs`, after a successful migration** (chosen). The build
   already holds the direct database URL and runs `db:migrate` at that point. One more `npm run`
   needs no new credentials, service or schedule.
2. **Repair inside the application** (when a page sees stale rows, or on a timer). This puts
   bulk writes on the request path of a serverless function with a 4.5 MB / time-limited budget.
   It also needs a lock so that concurrent requests do not repeat the work. Rejected: more moving
   parts for a once-per-rules-change job.
3. **A post-deploy job** (GitHub Action on `deployment_status`, or a Vercel cron). It would run
   after promotion, so it would also catch the window in "Known limits" below. But it needs
   production database credentials outside Vercel, or a new authenticated endpoint. Rejected for
   now; it is the upgrade path if that window ever matters.

## Design

### 1. When it runs

In `scripts/vercel-build.mjs`, after `npm run db:migrate` exits 0:

- it runs only when the migration ran: `VERCEL_ENV === "production"` and
  `KM_MIGRATE_ON_BUILD !== "0"`;
- `KM_REINDEX_ON_BUILD=0` skips it, and the build logs
  `vercel-build: link index repair skipped (KM_REINDEX_ON_BUILD=0).`;
- otherwise the build logs `vercel-build: repairing the link index.` and runs
  `npm run db:reindex-document-links` with the same URL the migration used (`KM_DB_MIGRATE_URL`,
  else `KM_DB_URL`) exported as `KM_DB_URL`.

The order becomes: build → migrate → repair. A failed build or a failed migration still stops
everything before the repair.

### 2. Failure policy

The repair **never fails the deployment**. That holds when it exits non-zero, when it cannot be
started, and when it runs out of time. The build logs a warning naming the manual command
(`KM_DB_URL="<direct URL>" npm run db:reindex-document-links`) and the runbook, then exits 0.

- **Time limit.** The repair runs under a limit, `KM_REINDEX_TIMEOUT_MS`, 15 minutes by default.
  Anything but a positive whole number of milliseconds (at most 2^30) means the default. The build
  passes the limit to the script, and the script keeps it itself: at the limit it logs and calls
  `process.exit(1)`. That ends it even while a query hangs on a half-open connection, and with it
  every process in the chain (`npm`, `tsx`, `node`) that holds the build's output.
  - Killing `npm` from outside would not have been enough. SIGKILL ends only `npm`, and the script
    under it would keep the output open.
  - The build keeps a backstop at twice the limit in case the script does not stop. It sends
    SIGTERM, which npm passes on to the script.
  - A vault too large for one build stops at the limit and is finished by the next run.
- **One document that keeps failing.** The script counts it as failed, logs its id, and goes on to
  the documents after it. It ends with a non-zero exit, so the build warns. Without this, a
  document that failed every time would stop every run at the same place, and the documents after
  it would never be repaired.

The reason is in the anti-goals above. The script indexes each document in its own transaction,
so a failure part-way keeps everything it finished. The next deploy, or a manual run, repairs the
documents still stale.

### 3. Dry run

`--dry-run` reports the decision as a new field, `reindex: boolean`. It is true exactly when
`migrate` is true and `KM_REINDEX_ON_BUILD !== "0"`. The dry run's exit status does not change: a
repair never makes the build fail.

### 4. Cost

The script lists only stale documents (`listStaleDocumentIds`). A deploy with nothing stale is one
`SELECT` that returns nothing. When the rules change, the cost is one Markdown parse and three
statements per document. The runbook estimates seconds to a minute for a vault of a few thousand
notes; over the network from the build region it may take a few minutes. That delays promotion by
the same time, and the previous deployment keeps serving meanwhile. Vercel's build limit
(45 minutes) leaves room for very large vaults. A deployer with one can set
`KM_REINDEX_ON_BUILD=0` and run the script by hand, as today.

## Known limits

- **The window between the repair and promotion.** The old deployment keeps serving until the new
  one is promoted. A document saved by the old code in that window is indexed with the old
  `LINK_EXTRACTOR_VERSION`, so it is stale again. That is a handful of documents at most, saved
  within seconds to minutes. The note counts them truthfully. They are repaired by their next
  save, the next deploy, or a manual run. Approach 3 is the upgrade path if this ever matters.
- **Skipped repairs.** If migrations are off (`KM_MIGRATE_ON_BUILD=0`), the repair is off too, and
  the build log says both were skipped. The deployer runs both by hand, as the runbook already
  says.

## Tests

`tests/unit/vercel-scripts.test.ts`:

- The dry run reports `reindex` as true in production with migrations on. It reports false when
  `KM_REINDEX_ON_BUILD=0`, when `KM_MIGRATE_ON_BUILD=0`, and outside production.
- The ordering test (its stub `npm` records each `run` argument) sees `BUILD`, then `db:migrate`,
  then `db:reindex-document-links`, with the migration URL as `KM_DB_URL`.
- A failing repair (the stub `npm` exits non-zero for `db:reindex-document-links` only) leaves the
  build exit 0 and logs the warning. A hanging one (the stub sleeps) is stopped by the backstop
  with the same result. A limit that is not a whole number is the default. A successful one logs
  no warning.
- `tests/unit/reindex-time-limit.test.ts`: the real `npm run db:reindex-document-links`, pointed at
  a server that accepts connections and never answers, stops itself at its limit. The whole chain
  closes its output, and the exit is non-zero.
- `tests/integration/link-index-reindex.test.ts`: a document the database refuses (a test trigger)
  is counted as failed. The documents after it are still indexed, and the next run repairs it once
  the cause is gone.
- A failing migration never reaches the repair.

## Documentation

- `docs/operations/vercel-layerbase.md` and its `.zh-TW.md`:
  - add `KM_REINDEX_ON_BUILD` to the environment table;
  - in "Deploy", the build log shows the repair as a third step.
- `docs/operations/document-link-index-rollout.md` and its `.zh-TW.md`:
  - on Vercel, step 2 is run by the production build;
  - the "When the extraction rules change" section says the next production deploy repairs the
    index.
- The deployment spec's §3 gets a pointer to this amendment.

## Left to the builder

- The exact wording of the log lines and the warning.
- Whether the stub `npm` in the ordering test distinguishes the two scripts by argument or by a
  separate stub.
