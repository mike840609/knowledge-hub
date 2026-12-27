# Page lock

**Status:** Implemented. Adds a document attribute and one Hub command; amends no canonical spec. Deviations from
Notion are listed at the end.

## Problem

A page that is finished — a policy, a meeting record, a reference table — is one stray keystroke away from being
changed. The editor is the page (inline editing), so reading it and editing it are the same surface, and an
accidental edit autosaves. Notion answers this with **Lock page**: the page stays readable and commentable, and it
cannot be edited, by its owner or anyone else, until someone unlocks it.

A lock is a guard against accidents, not an access control. It never grants read or write access that policy does
not, and it never takes away the right to unlock from anyone who may edit.

## Decision

### What a lock is

- A lock is an **attribute of the document**, like its page icon: it is not content, so locking and unlocking
  write **no revision**, never move `current_revision_id`, and do not change the link index (identity vs position
  vs content). The document's lifecycle stays `ACTIVE` / `ARCHIVED`; a lock is not a third state.
- Storage: migration 039 adds `knowledge_documents.locked_by UUID NULL` (FK `users`) and
  `locked_at DATETIME(6) NULL`, with `CHECK ((locked_by IS NULL) = (locked_at IS NULL))`. Additive and nullable:
  every existing document is unlocked. A small side table was considered and rejected: the lock is read on every
  write path under the document row lock that path already takes, and one row read is the cheapest place for it.
- **Ruling: locking does not touch `updated_at` / `updated_by`.** — Why: those drive "Updated …" and the recent
  lists, which describe edits; a lock is not one. — Cost if wrong: a reader cannot tell from the meta line that
  something happened; the lock badge (who, when) and the audit trail say it instead.
- **Ruling: a lock is audited, not versioned.** Each lock and unlock appends a workspace audit event
  (`DOCUMENT_LOCKED` / `DOCUMENT_UNLOCKED`, target `KNOWLEDGE_DOCUMENT`) in the same transaction. It does not
  appear in the document's revision history, which lists content. — Cost if wrong: history would need a second
  kind of row later; the audit events hold everything it would show.

### Who may lock and unlock

- **Anyone who may edit the document**: the `document.write` capability on its Workspace (the same
  `content-write` preamble every Hub write takes), on an `ACTIVE` `HUB_MANAGED` Source, for an `ACTIVE` document.
  The same rule for both directions, so a lock can never strand a page that its editors cannot open again.
- Locking is idempotent: locking a locked page keeps the first locker and time; unlocking an unlocked page is a
  no-op. Neither writes an audit event when nothing changed.
- `SOURCE_MANAGED` content is already read-only in the Hub (it changes by re-syncing). **Ruling: a lock is not
  offered there and the service refuses it** with the existing `SOURCE_MANAGED_READ_ONLY`. — Why: a lock on folder
  sync content would either be ignored by sync (misleading) or block sync (a Hub attribute overriding source
  ownership, which the invariant forbids). — Cost if wrong: none today; a later "freeze sync" feature is its own
  design.
- An archived document cannot be locked or unlocked (`DOCUMENT_ARCHIVED`), and since archive is refused while
  locked (below), an archived document is never locked through these paths.

### What a lock blocks

The rule: **a lock refuses every write to the page's content and to its place, and nothing else.** Reads,
discussions, sharing, and per-reader state stay open, and unlocking is always open to an editor.

The check is one domain rule, `assertDocumentUnlocked` (`src/modules/knowledge/domain/document-lock.ts`), called
by each application path **after** it has taken the document row lock (`documents.lockById`, `FOR UPDATE`).
Lock and unlock take the same row lock, so a save racing a lock is serialized: whichever commits first wins, and
the other sees its result. `tests/unit/page-lock-write-points.test.ts` fails if a Knowledge application function
takes the document row lock (or updates the document row after reading it) without calling the rule or being listed there as allowed, so a new write
path cannot forget it.

Every write path found, and its decision:

| Path | Entry | Decision |
|---|---|---|
| Save / autosave / title rename | `PATCH /api/documents/:id` → `createRevision` | **Blocked** |
| Keep a named version (checkpoint) | `POST /api/documents/:id/checkpoint` → `createRevision` | **Blocked** (ruling below) |
| Restore an older revision | `POST /api/documents/:id/restore-revision` → `createRevision` | **Blocked** |
| Agent Documents update | `PATCH /api/agent/agent-documents` → `createRevisionInTransaction` | **Blocked**, 409 `DOCUMENT_LOCKED`; the CLI says how to unlock |
| Page icon | `PUT /api/documents/:id/icon` | **Blocked** |
| Move the document | `PATCH /api/tree-nodes/:nodeId` (move) | **Blocked** |
| Reorder the document among siblings | `PATCH /api/tree-nodes/:nodeId` (reorder) | **Blocked** |
| Archive the document | `POST /api/documents/:id/archive` | **Blocked** |
| Restore an archived document | `POST /api/documents/:id/restore` | Not checked: an archived document is never locked |
| Duplicate | `POST /api/documents/:id/duplicate` | **Allowed**: reads the original; the copy starts unlocked |
| Share links (create, revoke, recipients, proposals) | `/api/documents/:id/share-links`, `/api/share-links/*` | **Allowed**: sharing is reading |
| Discussions (threads, replies, resolve, visibility, edits, deletes, follows) | `/api/documents/:id/review-threads/*`, `/api/share-review/*` | **Allowed**: comments are not content |
| Reading marks, favorites, saved shares, personal drafts | `/api/workspaces/:ws/documents/:id/read`, `/personal`, `/sidebar-shortcuts`, `/api/saved-shares/*` | **Allowed**: per-reader state |
| Siblings renumbered by another node's move | tree renumbering | **Allowed**: that is the other node's write |
| Move / rename / archive of a folder above the page | `PATCH /api/tree-nodes/:folder`, folder archive | **Allowed** (ruling below); a folder with an active page in it cannot be archived anyway |
| Source archive / restore, Workspace archive / restore | governance routes | **Allowed**: governance, not editing; the lock survives and applies again after restore |
| Folder sync, upload import, source projection, source entry mapping | `/api/source-imports/*`, `sources` module | Not reachable: `SOURCE_MANAGED` only, where no lock can exist |
| Task result ingest | `POST /api/task-results/ingest` | Not reachable: task results are not Knowledge documents |
| Create document (web, Agent Documents create, bulk) | `POST /api/workspaces/:ws/documents`, agent POST | Not reachable: a new document is unlocked |
| MCP | — | None exists yet; it will call the same application services, which enforce the lock |
| Wikilinks pointing at the page | — | No write: links resolve at read time |
| Lock / unlock | `PUT /api/documents/:id/lock` | **Allowed** to any editor |

- **Ruling: checkpoint is blocked.** — Why: every `createRevision` call refuses, one rule with no mode exceptions;
  naming a version of a frozen page has no purpose the lock does not already serve. — Cost if wrong: a reader
  unlocks, names the version, and locks again.
- **Ruling: move, reorder and archive are blocked; the folders above are not.** — Why: the task asks that a lock
  guard structure as well as content, and the accidental drag or archive of the page itself is the case it
  guards. A lock is on one page, not a subtree; blocking a folder's move because of one page inside would make a
  lock reach things nobody locked. — Cost if wrong: a locked page can still change location when its folder
  moves; its own node never does.

### The refusal

- Code `DOCUMENT_LOCKED`, class `DocumentLockedError extends KnowledgeError` (as `DOCUMENT_ARCHIVED`), message
  "This page is locked. Unlock it to make changes."
- HTTP **409** with the repo's error body `{ "error": { "code": "DOCUMENT_LOCKED", "message": "…" } }`, in
  `toWorkspaceErrorResponse` and in the agent routes' conflict set. A 409 with this code is a content state, not an
  access change, so `requestWorkspaceAccessCheck` does not re-check access for it (it is not in
  `WORKSPACE_CONFLICTS_REQUIRING_REFRESH`), and `transientSaveFailure` does not retry it.

### Lock and unlock API

`PUT /api/documents/:documentId/lock` with `{ "locked": true | false }`. Answers
`{ "locked": boolean, "lockedAt": string | null, "lockedBy": string | null }`. Anything else in the body is
`INVALID_REQUEST`. The route ID grants nothing; the service re-checks caller, Source ownership and state,
Workspace capability and the document's lifecycle under the locks.

### Read projection

`KnowledgeQueryService.getDocument` returns `lock: { lockedBy, lockedByName, lockedAt } | null` to any caller who
may read the document. The document page renders a locked page through the existing read-only path
(`DocumentDetailClient` with the viewer), exactly as it renders a page the caller cannot edit.
**Ruling: share-link pages (`/s/:token`, shared folders and Sources) are not told about the lock.** — Why: they
are read-only already, and the locker's name is Workspace information a link does not grant. — Cost if wrong:
none; a shared reader could not act on it.

### The web

- **Actions.** The registry gains `document.lock` ("Lock page") and `document.unlock` ("Unlock page"), section
  `edit`, surfaces `palette` and `row`, on the same three axes as Move (capability, `HUB_MANAGED`, an `ACTIVE`
  document in an `ACTIVE` Source, current revision), and only when the target says whether it is locked
  (`ActionTarget.locked`). The document header's `⋯` menu and the palette pass it; tree rows do not know it and
  so do not offer either (a tree row's Move and Archive are still offered there and refused by the server, which
  the toast reports).
- **Locked state.** A locked page shows a **Locked** chip (lock glyph and word, `Badge` geometry) first in the
  meta line, in place of the "Read only · …" reason. It is a button: its popover says who locked it and when, and,
  for a caller who may unlock, holds an **Unlock page** button. So unlocking is one Tab and Enter away without
  the `⋯` menu.
- **Read-only editor.** The server renders a locked page through the read-only path; the page icon picker and
  revision restore are not offered; comments stay available.
- **Announced.** Lock and unlock answer with a toast ("Locked “Title”. Editing is off until it is unlocked." /
  "Unlocked “Title”."), which is the page's one `role="status"` region; the chip's accessible name is
  "Locked by <name>" so a screen reader reaching the meta line hears the state.
- **Locking your own open editor.** Before the lock request, the action asks the open editor to send what is
  unsaved (`kh:document-flush`) and waits for it, so a lock taken mid-sentence does not strand the last
  keystrokes.

### A stale editor

An editor opened before someone else locked the page keeps autosaving until its next save meets the lock:

- The save fails with 409 `DOCUMENT_LOCKED`. It is not retried automatically. The writer keeps the text: the
  browser draft (and, in My Space, the account draft) is written on every change and on the error, exactly as for
  a revision conflict.
- The editor turns read-only at once (no more typing into text that cannot be saved) and says, where the save
  error is shown: "This page was locked while you were editing. Your text is still here and has not been saved.
  Unlock the page to save it, or download your changes." **Unlock and save** does both in one press
  (`2026-12-27-operation-gaps-design.md`, part 2). **Retry save** and **Download my changes** stay; **Load latest
  version** discards, behind the existing confirmation.
- If the page is reloaded while locked, it opens read-only and the draft waits in storage. When the page is
  unlocked, the editor opens with the draft over the same base revision and resumes saving it (the existing
  draft-recovery path); over a newer base it is offered as recovered text, as today.

## Testing

- Unit: the domain rule; the registry (offered on the three axes, never without `locked`, never on a historical
  revision, a `SOURCE_MANAGED` or archived target); the error mapping (409, no access re-check, not transient);
  the write-point guard; the lock route's body parsing; the CLI's `DOCUMENT_LOCKED` message.
- Integration (MariaDB): migration 039's columns and constraint; repository round trip; every blocked path refuses
  while locked and works after unlock; allowed paths (duplicate, share link, comment) work while locked; who may
  lock (a viewer and an outsider may not; `SOURCE_MANAGED` and archived refused); lock writes no revision and no
  `updated_at`; audit events.
- E2E: lock from the header menu, the page turns read-only with the chip, unlock from the chip, editing works and
  saves; a stale editor whose autosave meets a lock keeps its text and says so.

## Deviations from Notion

- Notion lets a locked page be moved and deleted; here move, reorder and archive are refused (structure is
  guarded, per the task).
- Notion shows "Locked" with no attribution; here the chip names who locked it and when, because a Workspace has
  many editors and the next one needs to know whom to ask.
