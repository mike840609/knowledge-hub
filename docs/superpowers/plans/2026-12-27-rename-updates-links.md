# Renaming a Page Updates the Links to It: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** After a rename, one press rewrites every `[[old title]]` link that opened the page, one new version per linking page.

**Architecture:** Pure functions in the `knowledge` domain choose the links (the existing resolver, asked twice: with the old title and with the new) and rewrite one page's Markdown. An application service plans over the link index and writes each page through `HubKnowledgeCommandService.createRevision`, in its own transaction, a bounded number per request. A client module drives those requests for three callers: the box in the open page, the toast after leaving it, and the toast after restoring a version.

**Tech Stack:** TypeScript, Next.js 15 route handlers, React, MariaDB, Vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-rename-updates-links-design.md`

## Global Constraints

- No migration, no new dependency, no new permission. Every write goes through `createRevision`; every entry takes a `CallerContext`.
- `src/modules/knowledge/**` imports nothing from `next`, `react`, `mariadb`, `infrastructure/` or `@/modules/sources/**`.
- One request stops after **20 pages** written or **5 seconds**, whichever is first.
- A link is updated only when it opened this page under the old title and does not under the new one.
- UI says **documents**. Copy, exactly: `Update links in N documents`, `Leave as they are`, `Review documents`, `Updated links in N documents.`, `N documents still link to “Old”.`, `Update links`, `This document`, `Locked`, `Synced from a folder`, `Changed while updating`, `Give this page a title to update the links.` Singular forms for one.
- The version is named `Links updated`; its `history_reason` is `LINKS`.
- Design tokens only (`frontend-design-language.md`); the toast layer stays the page's one `role="status"`.

**Changed from the spec while planning, and to be written into it (Task 6):** the page's own links to itself are updated by the server like any other page's, and the open editor takes the new version over. The spec had the editor do it, as an edit ⌘Z takes back. After leaving the page, or restoring a version, no editor is open, so the server has to be able to do it anyway; one way is less to go wrong.

## Review Focus

1. A linking page saved by somebody between the read and the write: both changes are kept, or the page is reported as `Changed while updating` (Task 2).
2. The page is renamed again while an update runs: the next request is refused and the box asks about the newer title (Tasks 2, 5).
3. A new title Markdown reads as something (`A | B`, `*new*`, `a/b`, `[x]`): no link is lost (Task 1).
4. The answer is lost halfway: pressing again goes on with what is left and changes nothing twice (Tasks 2, 4).
5. `Runbook` and `runbook` are two pages in one Source: only the links that opened the renamed one change (Task 1).

---

### Task 1: Choose and rewrite, as pure functions

**Files:**
- Modify: `src/modules/knowledge/domain/link-edits.ts`
- Create: `src/modules/knowledge/domain/title-links.ts`
- Test: `tests/unit/link-edits.test.ts`, `tests/unit/title-links.test.ts`

**Interfaces:**
- `link-edits.ts`: `BrokenLink` is exported and gains `target: string` (as the extractor reads it) and `inTable: boolean`. `scanLinkEdits` also finds wikilinks with a backslash escape in the alias or target.
- Produces, in `title-links.ts`:

```ts
/** Per linking document (the page itself included): the targets, as written, that a rename from `from` broke, and how many links use them. */
export type TitleLinks = Map<string, { targets: Set<string>; count: number }>;
export function titleLinksOf(catalog: readonly CatalogDocument[], indexed: readonly IndexedDocumentLinks[], documentId: string, from: string): TitleLinks;
/** Whether `[[title]]` alone is sure to open the document: nobody else has the title and it can be written in brackets. */
export function opensByTitle(catalog: readonly CatalogDocument[], documentId: string): boolean;
export type RetitledPage = { markdown: string; changed: number; left: number };
/** `left`: matching links that could not be rewritten. Nothing is returned that the indexer reads differently. */
export function retitleLinks(markdown: string, targets: ReadonlySet<string>, to: { documentId: string; title: string; byTitle: boolean }): RetitledPage;
```

- [x] **Step 1: Failing tests for `scanLinkEdits`**: `[[Old plan|a\*b]]`, `[[Old\_plan]]` and, outside a table, `[[Old plan\|x]]` are each found with `target` as the extractor gives it; `[[Old plan\]]` and `\[\[Old plan]]` are not.
- [x] **Step 2:** Run `npx vitest run --config vitest.config.ts tests/unit/link-edits.test.ts`. Expected: the new cases FAIL.
- [x] **Step 3:** Extend `scanLinkEdits`. A match is skipped only when a bracket is escaped, not when any backslash is in it.
- [x] **Step 4: Failing tests for `title-links.ts`**
  - Choosing: every row of the spec's table in part 2; two pages of one title in one Source and in two; `Runbook`/`runbook` (focus 5); a path link and a bound link are never chosen; the page's own link is.
  - Rewriting: the 23 ways of writing a link from the spec, each `left: 0`; bound form in a table writes `\|`; bound form with a heading and no alias reads `New plan › Step 1`.
  - Titles (focus 3): for each of `A | B`, `*new*`, `a/b`, `x#y`, `[x]`, `` `c` ``, `plan.md`, `<b>`, the result holds one link and it resolves to the document.
  - Property: over generated catalogs and pages, after rewriting, each chosen link resolves to the document and every other link resolves to what it did before the rename.
- [x] **Step 5:** Run both files. Expected: FAIL, `title-links` does not exist.
- [x] **Step 6:** Implement. The bound form tries the title as alias, then the words the link showed, and takes the first the extractor reads back unchanged. `applyLinkEdits` stays the final check; when it refuses, `changed: 0`.
- [x] **Step 7:** Run both files. Expected: PASS. Commit.

### Task 2: The service

**Files:**
- Modify: `src/modules/knowledge/domain/revision-history.ts`, `src/shared/markdown/heading-aliases.ts`, `src/app/api/documents/[documentId]/route.ts` (uses the shared alias step), `src/server/composition.ts`
- Create: `src/modules/knowledge/application/title-link-service.ts`
- Test: `tests/unit/revision-history.test.ts` (or where `planRevisionHistory` is tested), `tests/integration/title-link-service.test.ts`

**Interfaces:**
- `RevisionSaveMode` gains `'LINKS'`: a checkpoint, reason `LINKS`, name `Links updated`, keeping a working version before it.
- `carryHeadingAliases(metadata, before, after, update?): { metadata: Record<string, unknown>; aliases: HeadingAlias[] | undefined; had: boolean }` in `heading-aliases.ts`, moved out of the PATCH route.
- Produces:

```ts
export type TitleLinkBlock = "LOCKED" | "SYNCED";
export type TitleLinkPage = { documentId: string; sourceId: string; sourceName: string; title: string; count: number; blocked: TitleLinkBlock | null };
export type TitleLinksView = { workspaceId: string; documentId: string; title: string; total: number; updatable: number; pages: TitleLinkPage[]; index: LinkIndexState };
export type TitleLinkSkip = { documentId: string; sourceId: string; title: string; reason: TitleLinkBlock | "CHANGED" | "NOT_WRITTEN" };
export type TitleLinksUpdate = { updated: { documentId: string; previousRevisionId: string; revisionId: string }[]; skipped: TitleLinkSkip[]; next: string | null };
export class TitleLinkService {
  constructor(unitOfWork: KnowledgeUnitOfWork, hub: Pick<HubKnowledgeCommandService, "createRevision">, options?: { pages?: number; milliseconds?: number });
  look(caller: CallerContext, documentId: string, from: string): Promise<TitleLinksView>;
  update(caller: CallerContext, documentId: string, input: { from: string; to: string; after?: string }): Promise<TitleLinksUpdate>;
}
```

- `applicationServices()` gains `titleLinks`.
- `pages` holds at most `BACKLINK_LIMIT` (200); `total` and `updatable` count all. Pages are ordered by title for `look`, by document id for `update`.

- [x] **Step 1: Failing integration tests** (fixtures `tests/fixtures/link-graph.ts`)
  - `look` after a rename: counts, own page included, locked → `LOCKED`, folder sync → `SYNCED`, archived pages absent; a stranger gets `DocumentNotFoundError` or the membership refusal `getDocumentLinks` gives.
  - `update`: Markdown, title, metadata and index of each page right after; the version is a checkpoint named `Links updated` and the working version before it is kept; blocked pages are skipped with their reason and untouched.
  - A linking page titled by `# About [[Old]]` is stored under the new H1; heading aliases carry `about-old` to its new slug.
  - `to` is not the current title → `RevisionConflictError`, nothing written (focus 2).
  - `pages: 2` over five pages: `next` goes on, the third request ends with `null`; running again updates nothing (focus 4).
  - A page saved between read and write, injected through the `hub` argument: once → both changes kept; every time → `CHANGED` (focus 1).
- [x] **Step 2:** Run `npm run test:integration -- tests/integration/title-link-service.test.ts`. Expected: FAIL, no such module.
- [x] **Step 3:** Implement. A stored title follows the H1 only where the H1 owned it (`titleFieldValue` / `resolveAuthoredTitle`). Locks from `documents.findByIds`, ownership from `sourcePolicy.listByWorkspaceId`. A page the update no longer finds a matching link in is passed over silently.
- [x] **Step 4:** Run it with `tests/integration/knowledge-link-service.test.ts`, `autosave-history.test.ts` and the unit tests of the PATCH route. Expected: PASS. Commit.

### Task 3: The two calls

**Files:**
- Create: `src/app/api/documents/[documentId]/title-links/route.ts`
- Modify: `src/server/authoring-input.ts`
- Test: `tests/unit/title-links-route.test.ts`

**Interfaces:**
- `parseTitleLinksInput(body: unknown): { from: string; to: string; after?: string }`; titles through `readStoredTitle` (compared with stored ones, so taken as they are), `after` through `readId`.
- `GET …/title-links?from=<title>` → `TitleLinksView`; `POST` → `TitleLinksUpdate`.

- [x] **Step 1: Failing tests**: a missing or over-long `from` is 400; an `after` or route id that is no UUID is 400; the trusted caller is passed on; a `RevisionConflictError` is 409 `REVISION_CONFLICT`.
- [x] **Step 2:** Run it (FAIL), implement, run it (PASS). Commit.

### Task 4: The client side of an update, and a toast that does something else than undo

**Files:**
- Modify: `src/components/ui/toast.tsx`
- Create: `src/components/knowledge/title-link-update.ts`; move `replaced`/`rememberReplacement` from `editable-document.tsx` to `src/components/knowledge/replaced-revisions.ts`
- Test: `tests/unit/toast-undo-retry.test.tsx`, `tests/unit/title-link-update.test.ts`

**Interfaces:**
- `ToastUndo.run` may resolve to a string: it is shown in place of "Undone.". `ToastUndo.busyLabel?: string` replaces "Undoing…".
- Produces:

```ts
export function lookUpTitleLinks(documentId: string, from: string): Promise<TitleLinksView>;
/** Sends requests until nothing is left. Tells open tabs, and the router cache, about each new version. */
export function updateTitleLinks(documentId: string, titles: { from: string; to: string }, progress?: (done: number) => void): Promise<{ updated: number; skipped: TitleLinkSkip[] }>;
/** For a rename whose page is no longer on screen: asks, and offers the update in a toast when at least one page can be updated. */
export function offerTitleLinks(toast: (request: ToastRequest) => void, documentId: string, from: string): Promise<void>;
export function updatedMessage(updated: number, skipped: number): string;
```

- [x] **Step 1: Failing tests**: follows `next`; broadcasts `kh:document-saved` per page and records the replaced version; a failure in the second request rejects, and what the first did is still broadcast (focus 4); `offerTitleLinks` is silent when `updatable` is 0, when the title is `Untitled`, and when the look fails; the toast shows the returned words, not "Undone.".
- [x] **Step 2:** Run (FAIL), implement, run (PASS), with `tests/unit/editable-document-*.test.tsx`. Commit.

### Task 5: The box

**Files:**
- Rewrite: `src/components/knowledge/rename-impact.tsx`
- Modify: `src/components/knowledge/editable-document.tsx`
- Test: `tests/unit/rename-impact.test.tsx`, `tests/unit/heading-renames.test.tsx` (its "rename impact" part goes), `tests/unit/editable-document-rename.test.tsx`

**Interfaces:**
- `<RenameImpact documentId previous title typing onAnswered(title) />`: `previous` is the title when the page opened or the box was last answered; `title` the saved one; `typing` while the title field has focus.

- [x] **Step 1: Failing tests**
  - Nothing while typing, when the titles are equal, or when `total` is 0. Texts and buttons as in the spec's drawing; with nothing updatable there is no Update button; `Untitled` shows its sentence instead.
  - Update saves the open page first (`saveOpenEditor`), shows progress, ends with the toast and `onAnswered`. A page refused on the way keeps the box open with its reason. A 409 asks again. A failure is said in the box, and Update works again.
  - Leave as they are closes it. An answer for an older title does not appear after a newer rename.
  - In the editor: new server props with the new title do not end the box (the 30-second refresh); unmounting with an unanswered rename calls `offerTitleLinks` after the last save, and does not when it was answered or the title is as before.
- [x] **Step 2:** Run (FAIL), implement, run (PASS). Commit.

### Task 6: Restoring, the real app, and the documents

**Files:**
- Modify: `src/components/knowledge/revision-restore.tsx`, `tests/unit/revision-restore.test.tsx`
- Create: `tests/e2e/zz-rename-updates-links.spec.ts`
- Modify: the design (Status, the change noted above), the four designs it amends, both maintainer tables, `CHANGELOG.md`, `src/components/help/user-guide-content.ts`

- [x] **Step 1: Failing unit test**: a restore that changes the title calls `offerTitleLinks` with the title it replaced; one that does not, does not.
- [x] **Step 2:** Implement; PASS.
- [x] **Step 3: End to end**: rename → Update → the link in the other page opens the page, read in the rendered editor; the box is still there after a refresh; leave → toast → Update; restore → toast; a linking page open in a second tab with unsaved text keeps both.
- [x] **Step 4:** Look at the box and the toast in light, dark and at phone width.
- [x] **Step 5:** `make verify`, the integration suite, and the e2e files that touch links, titles and restore. Then code review, fix what it finds at Critical, High and Medium, and open the pull request.
