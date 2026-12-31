# Document link index — rollout

Applies to migration `012-document-link-index` and the features that read it
(backlinks, the link graph). Design:
[`personal-workspace-knowledge-graph-design`](../superpowers/specs/2026-09-29-personal-workspace-knowledge-graph-design.md) §7.

## What this changes

Migration 012 adds two tables, `knowledge_link_index` and
`knowledge_document_links`. They are **derived data**: rebuildable from
revisions at any time, and nothing reads them to decide who may see what.
Emptying them changes which relationships are shown, never which documents are
reachable.

New revisions index themselves: all four writers (Hub create and revise,
folder-sync project document and revision) replace the document's edges in the
same transaction that writes the revision. **Documents that existed before the
migration have no index row**, and migrations cannot write data, so they need
one pass of the repair script.

## Order

```text
1. npm run db:migrate                      # adds the tables (empty); prints a hint if documents are unindexed
2. npm run db:reindex-document-links       # or: make db-reindex-links
3. deploy / enable the release that reads the index
```

On Vercel the production build runs steps 1 and 2 itself, in that order, after a green build
(`scripts/vercel-build.mjs`; `KM_REINDEX_ON_BUILD=0` turns step 2 off). A failed step 2 warns and
does not block the release; run it by hand then
([deploy link reindex spec](../superpowers/specs/2026-12-09-deploy-link-reindex-design.md)).
In the production build log, verify the repair ran by seeing `vercel-build: repairing the link index.`
followed by `Link index up to date: N document(s) indexed, 0 skipped.`. A run that ends with
`link index repair did not finish` or `failed and still stale` is not a successful repair; run
`KM_DB_URL="<direct URL>" npm run db:reindex-document-links` by hand and confirm it exits 0 and
reports `Link index up to date: ...`; rerun it after fixing any error.

For a self-hosted Compose installation, `make upgrade` runs the bundled repair CLI inside the app
container after the new app is healthy. If you upgrade directly with `bash scripts/self-host.sh up`
instead of `make upgrade`, run `make reindex-links` manually once the new app is healthy. Do not use
the development `make db-reindex-links` target against self-hosted Compose; see
[Back up, recover and upgrade a single-operator installation](self-hosting.md#repair-the-link-index).
A manual repair succeeded only when it exits 0 and prints `Link index up to date: ...` with no
`failed and still stale` count; rerun it after fixing any reported error.

On the first rollout, before any release reads the index, steps 1 and 2 can
run before the new release is deployed; a release that predates the tables
neither reads nor writes them, so documents saved by it in that window are
simply found stale by the next pass. For a later `LINK_EXTRACTOR_VERSION` bump
the old release does read and write the tables under the old version; see
[When the extraction rules change](#when-the-extraction-rules-change).

## The repair script

`npm run db:reindex-document-links [-- --target dev|test|e2e] [-- --batch-size N]`

- **Idempotent and resumable.** It indexes only documents whose index row is
  missing, was extracted from an older revision, or was extracted by an older
  version of the rules (`LINK_EXTRACTOR_VERSION`). A second run prints
  `0 document(s) indexed`.
- **Safe with traffic.** Each document is done in its own transaction: lock the
  document, read its current revision under the lock, replace its edges. A save
  that lands mid-run waits for the lock and then indexes itself; the script
  never writes an older revision's links over a newer one.
- **One failing document does not stop the rest.** It is logged and counted as failed, the run
  goes on, and the script exits non-zero at the end; the document stays stale until a later run
  succeeds.
- **An optional time limit.** With `KM_REINDEX_TIMEOUT_MS` set, the script stops itself at that
  many milliseconds, keeps what it indexed, and exits non-zero. The production build always sets
  it (15 minutes unless configured).
- **Every document, archived included**, so restoring a document needs no
  index write.
- Cost is one Markdown parse and three statements per document; a vault of a
  few thousand notes takes seconds to a minute.

## What users see before it has run

Backlinks and the graph read only *valid* index rows. Until the script has run,
documents without one are counted as stale and the UI says
"Link index is updating (N documents)" instead of showing an empty list that
looks like a fact. Outgoing links and the table of contents do not depend on
the index and work immediately.

## When the extraction rules change

Bump `LINK_EXTRACTOR_VERSION` in
`src/modules/knowledge/domain/document-links.ts` in the same change. Every
existing row then reads as stale, and the same script brings them up to date.
Run the repair script in the same release window as the deploy, not as a later
cleanup; on Vercel the production build does this, and on self-hosted Compose
`make upgrade` does it after the new app is healthy (direct `self-host.sh up`
installs must run `make reindex-links` manually).

During the overlap between the old and new runtimes:

- Old readers only accept rows at the old version. Rows the prepromotion repair
  has already rewritten with the new version are temporarily excluded by those
  old readers (shown as stale/updating), until the new release is active.
- Old writers stamp saved documents with the old version and old extraction
  rules. A save by an old writer after the prepromotion repair can therefore
  make a row stale again between that repair and activation.

After promotion, wait for old writers to drain, then verify with the new
runtime's CLI from the same release (`make reindex-links`, or
`node /app/reindex.mjs` inside the self-hosted app container; on Vercel run the
release's `npm run db:reindex-document-links` with `KM_DB_URL`). A successful
check prints `Link index up to date: ...` and no `failed and still stale`
count. If it indexes documents, the earlier repair was incomplete or old writers
made rows stale again; repeat the check after draining them until it reports
`0 document(s) indexed` with nothing stale. The Vercel build-time repair keeps
its existing nonblocking policy: a failed build repair warns and does not block
the release, so use the post-promotion check to find and repair anything left
stale.

Version 2 (a toggle list's title link) is the first bump that makes every
document stale, not only those with a title link; until it has run, the UI
says "Link index is updating (N documents)" rather than showing an empty list as
a fact (`docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md`,
decision 5).

## Adding a code path that writes a revision

It must call `repositories.links.replaceForDocument(...)` in the same
transaction. `tests/unit/link-index-write-points.test.ts` fails if a source file
inserts revisions without doing so. A path that forgets is not silently wrong —
its document shows as stale — but it is still a defect.

## Rollback

Drop nothing. Releases before migration 012 ignore the tables. Releases that
read the index exclude rows at a different extractor version; if rolling back
to a compatible application, use that release’s repair script. Follow database
migration recovery instructions and never point an incompatible old binary
at a migrated schema. If the tables must go, they hold no data that
cannot be regenerated: `DROP TABLE knowledge_document_links; DROP TABLE
knowledge_link_index;` (in that order) and remove version 12 from
`schema_migrations`.
