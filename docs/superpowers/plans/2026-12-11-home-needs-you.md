# Home "Needs you" Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Personal Home around a single badge-equal "Needs you" queue (proposals decidable in place, unread discussions, source reminders), real agent-result previews, honest caps everywhere, and a Favorites pointer line — direction C from the 2026-12-11 critique (20/40).

**Architecture:** Server page (`home/page.tsx`) computes queue slice + total, task preview, and favorites count. `unreadHomeNotices` returns all unread kinds including proposals plus a badge-equal total from `countUnreadForOwner`. Client `PersonalHome` becomes a single column: queue → Drafts → Recent → Agent results → Favorites pointer. Expansion fetches the existing `/api/review-notifications/unread` endpoint once.

**Tech Stack:** Next.js (app router, RSC page + client components), TypeScript, Tailwind kh tokens, Vitest unit tests (`npm run test:unit`), `npm run typecheck`.

**Spec:** `docs/superpowers/specs/2026-12-11-home-needs-you-design.md` (includes owner decisions 2026-12-12 and builder calls)

## Global Constraints

- PRODUCT.md: density serves scanning; say it once; next action obvious; honest about access. Quiet workbench, no marketing chrome.
- kh tokens only; light/dark both work; WCAG 2.2 AA. Section action links min-h-8 (shared control contract).
- Row tiers: 32px/min-h-8 one-line rows; 44px/min-h-11 two-line rows (notice/proposal/reminder).
- Queue count must equal rail badge (`countUnreadForOwner`); "Show more" carries no number; strictly unread membership.
- No new API endpoints; reuse `/api/review-notifications/unread` and the Inbox proposal-decide endpoint.
- DOM order = visual order; sections use `aria-labelledby` → `<h2 id>` (no duplicate accessible names).
- Sections that render no items render nothing, except Recent's empty guidance line and the Favorites pointer line.
- Never block Home on ancillary reads (notices/tasks failures degrade to absent sections).

## Review Focus

- Unread volume >100: header total (count query, unbounded) exceeds fetched rows (endpoint cap 100) — button must not imply a reachable number.
- Proposal decide failure: row stays undecided, error text shown, `kh:notification-changed` NOT dispatched, badge unchanged.
- Empty workspace: queue and Agent results absent entirely; no sentence-only phantom sections.
- Device recents/favorites referencing documents: favorites pointer uses server count first, live count after shortcuts `ready`; no crash when a key resolves to nothing.
- Archived favorite: pointer count uses `profile.counts.favorites` (active-only predicate, same as rail default menu) — archived favorites silently excluded, matching the rail.

---

### Task 1: Server queue data — proposals included, badge-equal total

**Files:**
- Modify: `src/server/home-notices.ts` (whole file, 16 lines)
- Modify: `src/app/w/[workspaceId]/home/page.tsx:37-38`
- Modify: `src/components/knowledge/personal-home.tsx:281` (temp: count from new total, proposals filtered client-side until Task 2)
- Test: `tests/unit/home-notices.test.ts`

**Interfaces:**
- Produces: `unreadHomeNotices(reviews: Pick<DocumentReviewService, "listUnreadForOwner" | "countUnreadForOwner">, caller): Promise<{ notices: HomeNotice[]; total: number }>` — notices serialized as today but NO proposal filter; `total` from `countUnreadForOwner(caller)`; list failure → `{ notices: [], total: 0 }`; count failure → `total = notices.length`.
- Produces: `PersonalHome` gains optional prop `noticesTotal?: number` (Task 2 makes it required-path).

- [ ] **Step 1: Update failing tests** in `home-notices.test.ts`: (a) proposal entry now included in `notices`; (b) `total` equals stubbed `countUnreadForOwner` value (e.g. 42) even when list has 2; (c) list throws → `{notices:[],total:0}`; (d) count throws → `total === notices.length`. Stubs must add `countUnreadForOwner: async () => 42` to the existing service doubles.
  Run: `npx vitest run --config vitest.config.ts tests/unit/home-notices.test.ts` — Expected: FAIL (return shape/proposal filter).
- [ ] **Step 2: Implement** new `unreadHomeNotices` per Interfaces; update the doc comment (proposals included; Home renders decision controls). Update `home/page.tsx` line 37-38: `const queue = await unreadHomeNotices(s.reviews, caller);` pass `notices={queue.notices} noticesTotal={queue.total}`. In `personal-home.tsx`, Discussions count becomes `noticesTotal ?? notices.length` and rows filter `!isProposalEntry` temporarily (import from `./notification-href`).
- [ ] **Step 3: Run** home-notices test + `npm run typecheck` — Expected: PASS (typecheck may flag test doubles; fix stubs).
- [ ] **Step 4: Commit** spec + this plan + Task 1 files: `git add docs/superpowers/specs/2026-12-11-home-needs-you-design.md docs/superpowers/plans/2026-12-11-home-needs-you.md src/server/home-notices.ts src/app/w/[workspaceId]/home/page.tsx src/components/knowledge/personal-home.tsx tests/unit/home-notices.test.ts && git commit -m "feat(home): queue data includes proposals with badge-equal total"`

### Task 2: NeedsYouQueue component + direction-C layout in PersonalHome

**Files:**
- Modify: `src/components/knowledge/home-attention.tsx` (rewrite: replace `UnreadDiscussions`/`AttentionList` with `NeedsYouQueue`; keep `HomeNotice` type and `SourceReminder` logic generalized to a filtered group)
- Modify: `src/components/knowledge/personal-home.tsx` (single-column layout, Section contract, caps, Agent results, Favorites pointer)
- Test: `tests/unit/home-attention.test.tsx`, `tests/unit/personal-home-folder-sync.test.tsx`

**Interfaces:**
- Consumes: Task 1 `HomeNotice[]` (all kinds) + `noticesTotal`; endpoint `GET /api/review-notifications/unread` → `{ notifications: [...] }` ISO dates; decide endpoint `POST /api/share-links/{shareLinkId}/proposals/{proposalId}/{approve|decline}` via the same `governanceRequest`/`governanceFailure` helpers `inbox-activity-view.tsx` imports (find its import source in Task 2 Step 1); `canDecideProposal`, `notificationLine`, `notificationLabel`, `notificationHref`, `isProposalEntry` from `./notification-href`.
- Produces: `NeedsYouQueue({ workspaceId, notices, noticesTotal, reminders })` — renders nothing when `noticesTotal===0 && reminders empty`. Header: h2 "Needs you" + count `noticesTotal` (hidden at 0) + "Open Inbox" link (when total>0). Rows in order: failed-import reminder group (if any) → first 5 notices (proposals: decidable → Approve/Decline buttons + line, status label after decision; others → line + label) → other reminders group → "Show more" (when `!expanded && noticesTotal > notices.length`; fetches unread endpoint, replaces list, dispatches nothing) → footer "View all updates" when reminders exist. Decide success: entry `proposalStatus`+`readAt` updated locally, total-1 (floor 0), dispatch `kh:notification-changed`; failure: error line via `governanceFailure`, no dispatch. Link rows keep `navigateListRows`; notice/proposal/reminder rows `min-h-11`.
- Produces: `PersonalHome` props add `tasks?: TaskPreviewItem[]`, `favoritesCount?: number`; exports `type TaskPreviewItem = { taskResultId: string; title: string; agent: string; verificationStatus: string; completedAt: string }`.
- Produces layout (single column, `space-y-6`): header/search row (unchanged) → guidance slot → `<NeedsYouQueue/>` → Drafts (max 5 shown, count = total, inline "Show N more" toggle revealing all; hidden when 0) → Recent (existing 8→16 toggle; when expanded and `hiddenRecent>0` remains impossible—instead when `lists.recent.length===RECENT_LIMIT` show "Browse all documents" link to `/w/{id}/knowledge`) → Agent results (only when `tasks?.length`; max 3 rows built with existing `Row`: title, provenance = `${agentName(agent)} · ${verificationLabel(...)}` caption text not pill, timestamp `completedAt`; header action "Open Tasks") → Favorites pointer (plain line, no link: `${count} favorites · Starred documents open from the star menu in the Knowledge sidebar.`; count = live `favorites.length` once shortcuts `ready`, else `favoritesCount ?? 0`; at 0 keep existing "Star a document to keep it here.").
- Produces: `Section({id,title,count,action,children})` renders `<section aria-labelledby={id}><h2 id={id}>`; ids: `home-needs-you` handled inside queue, `home-drafts`, `home-recent`, `home-agent-results`, `home-favorites`. `SECTION_LINK` min-h-8. Remove `xl:grid` wrapper and both column divs. DraftRow: drop the three invisible spacer buttons, keep time right-aligned.

- [ ] **Step 1: Read** `inbox-activity-view.tsx` imports for `governanceRequest`/`governanceFailure` sources and lines 352-389 decide flow; `task-verification.ts` `verificationLabel` + `agent-name.ts` `agentName` signatures.
- [ ] **Step 2: Write failing tests.** `home-attention.test.tsx`: NeedsYouQueue with a decidable proposal renders Approve/Decline buttons with aria-labels; with total 42 and 5 rows shows "42" and "Show more" and no "Show N more" number; failed reminder renders before notice row (markup order); empty (total 0, no reminders) renders "". Remove/replace old UnreadDiscussions/AttentionList describes. `personal-home-folder-sync.test.tsx`: no "Browse results from coding agents." text; Favorites pointer line shows count; Agent results rows render when `tasks` passed, absent when empty; Drafts cap shows 5 of 7 with expand label. (Static-markup tests: interaction-only behavior — fetch/decide success paths — is covered by typecheck + manual screenshot pass in Task 4, noted here because vitest static rendering cannot click.)
  Run both files — Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces. Delete `AttentionList`/`UnreadDiscussions` exports; update `personal-home.tsx` imports and JSX accordingly.
- [ ] **Step 4: Run** both test files + `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/components/knowledge/home-attention.tsx src/components/knowledge/personal-home.tsx tests/unit/home-attention.test.tsx tests/unit/personal-home-folder-sync.test.tsx && git commit -m "feat(home): needs-you queue and single-column layout"`

### Task 3: Server page wiring — slice, task preview, favorites count

**Files:**
- Modify: `src/app/w/[workspaceId]/home/page.tsx:36-38` (already touched in Task 1)
- Test: `tests/unit/personal-home-folder-sync.test.tsx` only if page wiring needs a seam — prefer no new test here; verification is typecheck + Task 4 screenshots. (If `taskResults.list` call shape differs from Tasks page, align to `tasks/page.tsx:45-49` exactly.)

**Interfaces:**
- Consumes: Task 1 queue data; `s.taskResults.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor: null })` returning `{ items, nextCursor, hasTasksInLifecycle }` with `TaskListItem` (`completedAt` already ISO string, `read-task-results.ts:20-31`); `profile.counts.favorites` (`home/page.tsx:18` already fetched).
- Produces: props `notices={queue.notices.slice(0,5)}`, `noticesTotal={queue.total}`, `tasks={preview}` where preview = first 3 items mapped to `TaskPreviewItem`, wrapped in try/catch → `[]` on any failure (including `TASK_SEARCH_UNAVAILABLE` — Home never blocks), `favoritesCount={profile.counts.favorites}`.

- [ ] **Step 1: Implement** wiring above. Keep the existing `unreadHomeNotices` never-throws contract; task read failures degrade silently.
- [ ] **Step 2: Run** `npm run typecheck` + personal-home unit test — Expected: PASS.
- [ ] **Step 3: Commit** `git add src/app/w/[workspaceId]/home/page.tsx && git commit -m "feat(home): wire queue slice, task preview, favorites count from server"`

### Task 4: Harden leftovers + visual verification

**Files:**
- Modify (as needed after screenshot): `src/components/knowledge/personal-home.tsx` (EventTime visible label), `tests/e2e/*.spec.ts` selectors only if a run proves them broken by the landmark change.
- Test: existing unit files + `npm run test:unit` full suite.

**Interfaces:**
- Consumes: Tasks 1-3. Produces: verified page at 1440px and 390px.

- [ ] **Step 1: EventTime** — check rendered Recent rows: if "Edited"/"Opened" is invisible to sighted keyboard users, render the label as visible caption text before the time on `sm:` and up (keep `sr-only` for AT). One reasonable implementation; keep row height tier 32px.
- [ ] **Step 2: Run full unit suite** `npm run test:unit` + `npm run typecheck` — Expected: PASS. Fix only failures caused by this change.
- [ ] **Step 3: Detector** `/Users/chuntsai/.config/opencode/skills/impeccable/scripts/impeccable detect --json src/components/knowledge/personal-home.tsx src/components/knowledge/home-attention.tsx src/server/home-notices.ts "src/app/w/[workspaceId]/home/page.tsx"` — Expected: no new findings (regex-scope only; URL scan limit known).
- [ ] **Step 4: Screenshots** — start dev server the way Assessment B did (MariaDB container + local identity env), capture Home at 1440 and 390 with populated queue and with an empty workspace if a seed state allows. Check: squint-test order (queue leads), row tiers, no horizontal overflow, counts reconcile. Fix what one look shows, then re-shoot once. Stop the dev server.
- [ ] **Step 5: Commit** verification fixes + any test updates: `git commit -m "feat(home): harden queue a11y and verify responsive rendering"` (stage only files actually changed).

## Self-review notes

- Spec coverage: queue w/ proposals+total (T1/T2), badge-equal count (T1), show-more honesty (T2), task preview (T2/T3), favorites pointer+count (T2/T3), caps+exits (T2), single column/container issue resolved by removal (T2), section contract+landmarks+tiers (T2), a11y leftovers (T4). Payload: notices sliced server-side (T3); documents prop unchanged by design (device recents) — spec goal 7 scoped accordingly.
- Review Focus items map: >100 unread → T1 total from count + T2 numberless button; decide failure → T2; empty workspace → T2 tests; favorites count source → T3; archived favorite predicate → T3 (`profile.counts.favorites`).
