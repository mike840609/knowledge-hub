# Lists read in a fixed number of statements

December 30, 2026

## Baseline

One warm request per route at `aec0739`, production build, MariaDB 10.11 on the same machine, synthetic data. "Busy" is a reader
with 50 followed discussions, 30 mentions, 20 saved shares and a document with 30 discussions of four comments; "few" has 10, 6, 4
and 3 of them; "none" has documents but no discussions, mentions or named shares.

| Statements | Busy | Few | None |
| --- | ---: | ---: | ---: |
| Home | 1727 | 456 | 102 |
| Unread list | 1635 | 364 | 10 |
| Inbox | 1027 | 234 | 10 |
| Unread count (the badge) | 998 | 222 | 9 |
| Shares → Shared with me | 698 | 162 | 19 |
| Shares → My shares, Discussions | 554 | 130 | 15 |
| Discussion of one document | 163 | 28 | 12 |
| Favourites, recent and unread of one Workspace | 79 | 79 | 79 |
| Updates | 56 | 56 | 56 |

The badge is asked again on every navigation, so opening any page costs its 998 statements as well. Every statement is one round
trip: `pipelining` is off on purpose (`pool.ts`). At 1 ms to the database the badge alone waits a second.

The cause is the same in every list. Each entry is judged, titled and signed by its own reads. The 2026-10-24 batching design named
"Review/discussion and notification N+1" as a separate design; this is it.

Looking at the other requests the same way showed six more costs, which this document covers too:

- One render asks for the same Source headers, Workspace list and access more than once ("One render").
- A change to one folder reads the whole tree of its Source, and a save parses its text twice ("Writes").
- A folder sync holds its Source and Workspace for about a dozen statements for every note it changes ("Folder sync").
- An import, the Graph page and the export of a space compute for seconds without a pause, and nobody else gets an answer from that
  server meanwhile ("One thread for everybody").
- With company sign-in every request writes to the user's row, whether or not anything about them changed ("Company sign-in").
- A page opened after a pause makes new connections first, and each sets its time zone twice ("A new connection").

## What stays

- **One judgement.** `linkOpensFor`, `openShareLinkTarget`, `reachableChain`, `judgeNamedTarget` and `targetScope` decide whether a
  link opens, for a list as for a page. No rule moves into SQL and none is written twice.
- **Judged per request.** Nothing read is kept after the unit of work that read it: no content, no grant, no record.
- **Same answers.** Bodies, order, visibility and what a dead entry withholds do not change, and neither does which rows a poll marks
  read (2026-11-26 design §3.2). When it marks them does: see "Discussions and notices".
- **Writes read their own rows** under their own locks.

## Approaches

1. **Read the rows a list needs, then judge from them.** Chosen. The judgement keeps its code and order; the repositories it reads
   through answer from rows read just before.
2. A loader that gathers the reads of one tick (DataLoader). Rejected: the batches depend on when promises settle, and one judgement's
   reads follow one another, so entries that differ in kind split into many small batches.
3. Judge in SQL, as `listForWorkspace` does for My shares. Rejected: a second copy of the rules, for the most sensitive decision here.
4. Keep the count between requests. Rejected: a revoked link would still be counted.

## Design

### List reads

`application/internal/list-reads.ts` holds `ListReads`, made inside one unit of work for one reader.

- `load(questions)` takes the links about to be judged, each with the document it is asked about, and reads in one statement each:
  which of the NAMED links name the reader, the documents, the folder nodes, the Sources, the Workspaces, the creators' memberships and
  the documents' chains. It asks only for rows it has not read, so the follows, mentions, named shares and proposals of one answer
  share them.
- `r` is `KnowledgeRepositories` whose single-row reads used by a judgement answer from those rows. A row nobody loaded is still read
  from the database: a missing `load` costs a statement, never an answer.
- `titles(caller, ids)` gives many documents' current titles and Sources without their bodies, and `names(ids)` people's names.
  Discussions, their comments, the discussion a comment is in (`threadsOf`) and links are read once each the same way.

It is never handed to a write. New port methods, each one statement per 500 ids: `workspaces.findByIds`, `sourcePolicy.findByIds`,
`tree.findByIds`, `shareLinks.listNaming`, `shareLinks.listByFolders`, `shareLinks.countRecipientsOf` and
`revisions.listCurrentTitles`. `workspaceMemberships.findMany` takes pairs, 200 to a statement. An empty list asks nothing.

`reachableChain` and `reachableChainForSource` read a document's chain with `tree.listDocumentChains`, which is one statement where the
node and then its chain were two. A document has one node (`uq_tree_one_document`) and a parent is in its child's Source
(`fk_tree_parent_same_source`), so the chain is the same.

### Discussions and notices

- `views` asks for the comments of all shown threads at once, and for authors and mentioned people in one read of the users.
- Notices, follows, mentions, named shares and proposals judge first, then read the titles and names of the entries that open.
- `unreadMentions` returns what it judged, so the list and the badge do not judge the same mentions again.
- `treeLinkDocuments` goes: judging each followed document through `linkValid` applies the same rules. `linkValid` also asks that the
  Workspace is PERSONAL, which `ck_workspaces_personal_shape` already ties to having the owner both require.
- A read through a link does not repeat the checks a write makes before and after it takes its locks.
- A list only reads, so it runs without `BEGIN` and `COMMIT` (`uow.read`). The rows it found permanently dead are marked read after it,
  in one transaction, opened only when there are any. **This changes the 2026-11-26 design §3.2 in one point:** it marked while it
  scanned, and took the marked rows off the next offset. Marking after the scan leaves the table still, so the offset grows by whole
  pages. The rows marked are the same.
- Nothing is lost with the transaction: sessions are READ COMMITTED, so its statements never shared a snapshot. What is new is that a
  discussion is read once for the whole answer. A mention written after that finds no comment there; it keeps its unread mark, and the
  next poll lists it.
- A page opened through a share link keeps a transaction. The [note images design](2026-12-30-note-images-design.md) reads the link, what
  it covers and what the page shows in one read-only snapshot, so that a link revoked meanwhile shows nothing newer.
- The badges on a document page need which discussions have unread comments, and nothing else. They took it from the whole unread list,
  with every excerpt and share link in it. `GET /api/review-notifications/unread-threads` answers with the ids alone, for the signed-in
  owner, in one statement. `GET /api/review-notifications/unread` stays as it is; no page asks for it over HTTP any more.

### Other lists

- `locateDocuments` (favourites, recent, reading progress) checks its documents together: the documents, their Sources, one membership
  check per Workspace. The rules are `requireVisibleDocument`'s.
- Updates reads the totals of all shown runs in one grouped statement, and their changes in another: a `UNION ALL` of one `SELECT` per
  run, each with its own `LIMIT`, 50 runs to a statement. One window over all changes (`ROW_NUMBER`) is one statement fewer. It has to
  number every change of every run first, though, and was slower where the page is opened, on all changes: 167 against 136 ms for 20 runs
  of 3,000 changes.
- Recipient counts of a share list come in one statement.
- Reads that never write use `uow.read`: the import scope, preview and diff, Source health, a sync run's detail, and who may see a
  document. Task knowledge keeps its transactions: its reads hold a shared lock on the Workspace row by design.
- `resolveEdges` works each written name out once per Source instead of once per link, and `buildDocumentGraph` counts pairs in nested
  maps instead of under joined ids. Nothing else in it changes: 3,000 generated libraries give the same graph from both.

### One render

`React.cache` keeps an answer for one server render and no longer. The layout and the page of a document each asked for the Source, the
Source headers, the Workspace list and the access to it, partly under keys that never matched. The loaders in `server/knowledge-read.ts`
take the caller first, so what they share is keyed by whose answer it is, and take single values, never an options object.

- `getSourceScope` settles who may see the Source at an address, for the layout; the page under it reads as much of the tree as it shows.
- A route handler has no render, so `cache` keeps nothing there. One that needs several of these passes the caller it established.

Nothing is shared between two requests, and each application service still checks the caller on every read.

### Writes

- Every change to a Source's tree holds that Source's row `FOR UPDATE`, so what it reads of the tree after that cannot change under it.
  It needs the siblings of the place it writes to, the chain above it and one document's node. `tree.listChildren`, `tree.listChain` and
  `tree.findByDocumentId` read those in place of the whole tree. A folder sync has a draft of its own ("Folder sync").
- A save reads the new text for its headings (their old addresses go on working), its links and the images it shows. `parseOnce` gives
  them all the same tree for the length of one save. A reader of it that changes the tree works on a copy, as the one for links does.
- Marking a document read takes one transaction instead of two, and reads neither the body of the document nor that of the revision.

### Folder sync

Apply runs in one transaction that holds the Source and its Workspace (Phase 2 design §16.1). Since 2026-10-08 it creates notes in bulk.
Everything else took a round trip per row: revising a note 14 statements, moving one 13, and the siblings of each were numbered again
every time.

- **One draft of the tree.** `SourceTreeDraft` is the Source's tree, read once under the Source lock, which every writer of its tree and
  documents takes first. Commands check and place nodes there one after another, as `placeNodeAtIndex` does in the database.
  `changes()` names the nodes that ended up elsewhere, and those are written once.
- **One command for one and for many.** Each command of `bindSourceProjection` takes many items, and the form for one calls it with one.
  There is no second version of the rules to keep in step.
- **How much a statement carries.** Inserts are cut by `insertBudget`, and so are updates that carry texts or paths. An `UPDATE` that
  gives each row its own value has a `CASE` that MariaDB searches from the top, so it takes 200 rows: that cost less than 50, 100 or 500.
- **How much is in memory.** 200 notes are revised at a time, or 16 Mi characters of new text. The text each one has now is read to
  compare, and a Source can hold 256 MiB.
- **Three statements name their index.** MariaDB reads a small table whole rather than look up many keys. A locking read or a `DELETE`
  then waits for every row it passes, those of other Sources too.
- **Less is read.** What a sync changed is told from an outline without texts. Images are not read before they are written: the hash of a
  path is always its SHA-256 (migration 007), and the upsert keeps the id and creation time of a row that is there.
- **Upload.** The files of one request are looked up in one statement and stored in one, where each took two.

The order of the steps, the locks, the one advance of `sync_version`, the plan and its format, the error codes and the checks made on the
database after the last write stay as they were. These small differences are accepted:

- A node that ends up where it was is not written, so its `updated_by` no longer names the person who synced.
- Revisions of one batch, and the images and paths of one sync, carry the same time.
- A plan with more than one fault may be refused for another of them, and somebody without access is told so before being told that a
  document is not there.
- An upload key has to match exactly. One that differed by spaces at its end used to be found.

### One thread for everybody

A server process runs everybody's requests on one thread. Whatever computes for seconds holds up people who have nothing to do with it.

- **Importing a folder.** Reading a note for its links takes three to four milliseconds. A first import of 1,000 notes held the thread for
  three to four seconds, and one of 5,000 for eighteen. Finalize now lets others go first after each note it has prepared, and Apply after
  each note whose links it extracts before its transaction. It reads the notes first and holds no connection while it extracts. Nothing is
  parsed under its locks, as before.
- **The Graph page.** Laying out its 1,000 nodes took 1.4 to 1.8 seconds in one piece. `sharedLayout` runs the same ticks and lets others
  go first after each, so every node stands where it stood. Whoever asks for the same graph meanwhile waits for that layout instead of
  starting another.
- **Exporting a space.** The checksums of its ZIP were computed byte by byte in JavaScript, one second for 5,000 notes of 4 KB.
  `node:zlib` takes 8 ms.

`setImmediate` is enough for this: requests and database answers that have arrived are handled before the next note or tick. An import takes
as long as before when nobody else is there, and a little longer when somebody is. A worker thread would free the thread altogether, but it
needs a second bundle of the parser and a copy of every text, for holds that are now a tenth of a second or less, and 0.2 to 0.4 s in an
import of 5,000 notes.

### Company sign-in

`HubIdentityResolver` answers every request made with a company session. It wrote the account and the time last seen on each of them. An
`UPDATE` that changes nothing still waits for the user's row, and more than forty foreign keys name `users`: any open transaction that has
written a row naming this person holds it. So while someone's folder import is being applied, every other request they make waits for its
commit. With two connections to MariaDB, the update waited 2.3 s behind such a transaction and took 9 ms without one.

- The link and its user are read in one statement. With nothing new to store, that is the whole request.
- Name, organisation, account and English name are each written only when they differ. The 2026-10-29 account design left this question
  open for the account; this is its answer.
- `last_seen_at` is written when the stored time is ten minutes old or more. It answers "about when", and nothing decides by it.
- A first sign-in, and anything that has changed, runs as before, in a transaction that reads the row again.

### A new connection

The pool closes a connection that nobody has used for a minute, so somebody who reads for longer than that waits for new ones at the next
click. For `timezone: "Z"` the driver sets the session's zone by itself, and `initSql` did it once more. That was one of five round trips.
`initSql` now holds the isolation level only. `tests/integration/pool-isolation.test.ts` counts the statements of a real connection and
reads both settings from it.

## Left as it is

Measured, and not worth the change it would take:

- **Home sends every document of the list.** With 40 of 1,186 its HTML is 209 KB instead of 587 KB (26 instead of 52 KB compressed), and
  it answers in 57 instead of 67 ms. Its other views may show any of them, so they would need a request of their own.
- **Archiving a document reads the Workspace's catalogue and links** for the number of documents that link to it: 1,193 and 10,225 rows.
- **The unread count takes 27 statements** once the Inbox has every kind of entry, however many. They are small, indexed reads.
- **A whole graph, tree or catalogue is one large read.** It is used whole.
- **Each service checks access itself**, also when the one before it has just done so. That is the rule, not an oversight.
- **Single steps of an import of 5,000 notes** still hold the thread for 0.2 to 0.4 s: reading all staged notes in one answer, hashing the
  snapshot, matching it with the Source. One very large note is parsed in one piece.
- **The first answer of a new server process** takes 0.2 to 0.6 s, about half of it for loading modules. Nearly all of them belong to
  Next.js, React and the database driver. The Markdown and YAML parsers could come later, for 13 ms of one answer.
- **The driver opens connections one after the other**, so after a pause the second of two reads waits for both. Opening them together would
  take a pool of our own, for about 10 ms with the database 2 ms away.
- **Two imports at the same moment can deadlock** in `uq_import_entries_snapshot_upload`, while one stores its manifest and the other
  replaces its staged rows. One of them is told `WORKSPACE_BUSY` and can be tried again. Neither statement is new.

## Evidence

- Integration tests count the statements a real connection carries and require the same number for two entries as for five, for every
  list above. They also require that a judgement made from loaded rows equals one made from the database for each state a link can be in.
- Tests count the parses of a save and the rows a tree write reads.
- For a folder sync they require the same statements for 18 notes as for 3 in every kind of change, and compare one sync of many changes with
  one sync for each. Random histories of syncs were run on the old and the new code and compared after every step.
- Tests count the turns others get during an import and a layout.
- The 56 benchmark routes answer with the same bodies and statuses from both builds on the same data.
- Timings are recorded with the verification evidence, with and without a delay to the database, and stay out of the test gate.
