# Home "Needs you" queue — design

Status: approved direction (2026-12-11 critique, user picked C + all priority issues)
Critique snapshot: `.impeccable/critique/2026-12-11T09-06-34Z__src-components-knowledge-personal-home-tsx.md` (20/40)

## Intent and why

Home's jobs (PRODUCT.md): find a note, read/edit it, answer a discussion, check what
the agent did. Today the page leads with history (Recent) and hides the agent/review
loop: Tasks is a caption + link, proposals are filtered out while the rail badge
counts them, and Discussions silently truncates 5-of-N under an N count. Two P1
honesty failures and no stable hierarchy (critique above).

## Goals

1. One "Needs you" queue leads the page: pending proposals, unread discussions/
   shares/mentions, and source reminders, in one counted block whose count equals
   the rail Inbox badge (same total, from `countUnreadForOwner`).
2. Every count on the page reconciles with the rows shown: show-first-N + explicit
   "Show N more" (fetch or expand) + destination link. No silent truncation.
3. Agent results become real preview rows (title, agent, verification status,
   relative time) linking to the task; the section is absent when there are none.
4. Favorites leaves the grid: one pointer line with the starred count, pointing at
   the rail star menu (say-it-once; the rail already lists favorites with loading/
   error states).
5. Drafts and Recent get honest ceilings with exits (inline expand; Recent exit to
   Knowledge after its 16).
6. One section contract and one row-height system across the page; sections that
   cannot render items do not render at all (except Favorites pointer and the
   Recent empty-state guidance line, which carry information).
7. Server computes what it can (notices slice + total, task preview, favorites
   count, freshness reminders already server-side); device-local recents still
   resolve client-side against the existing slim documents prop.

## Non-goals

- No Inbox redesign, no rail changes, no new API endpoints (reuse
  `/api/review-notifications/unread` for queue expansion).
- No inline task actions (preview rows link to the task page only).
- First-use guidance content/position unchanged (stays after the search row).
- No shortcuts-storage migration (device recents stay in localStorage).

## Constraints

- PRODUCT.md principles: density serves scanning, say it once, next action obvious,
  honest about access. Anti-references: no marketing chrome, no hero metrics.
- Shared kh tokens only; light and dark both work; WCAG 2.2 AA (min touch target
  for section links raised to the shared control contract).
- DOM order must equal visual order; keyboard focus order must not regress.
- Existing unit tests updated to the new contracts, not deleted to pass.

## Approaches considered

- **A. Attention-first single column** (queue → Recent → Favorites lists kept):
  simple hierarchy, but Favorites list duplicates the rail and queue/Recent both
  unbounded feel.
- **B. Two-column reshuffle** (queue left, Recent/Favorites/Tasks right rail):
  smallest layout change, but keeps the duplicate Favorites and the window-width
  breakpoint problem.
- **C. Unified "Needs you" queue, Recent below, Favorites as pointer** — chosen.
  Only direction making "next action obvious" true for all four jobs; deletes the
  two sections that lie (Tasks-as-caption, Discussions-as-complete-queue).

## Decided parts (user-approved)

- Direction C, full scope (all P1–P3 from the critique).
- Queue count = total unread notifications including proposals (badge-equal).
- Proposal rows that the owner can decide (`canDecideProposal`) carry Approve/
  Decline using the same endpoint/flow as Inbox (`inbox-activity-view.tsx` decide);
  other proposal rows are informational lines with an Inbox link.
- Failed-import reminder row pins to the top of the queue; other reminders
  (`pending`/`never`/`old`) follow the notice rows. Reminder stays one summarized
  row (existing `SourceReminder` href/message logic).

## Builder calls (mine, flagged in plan)

- Queue shows first 5 notice rows; "Show N more" fetches
  `/api/review-notifications/unread` once and reveals the rest inline; header
  action "Open Inbox" always present when queue non-empty.
- Agent results: max 3 rows, label "Agent results", header link "Open Tasks", no
  total count claimed (cursor API exposes none).
- Drafts: cap 5 visible + inline "Show N more" (no drafts index page exists).
- Recent: 8 + expand to 16 (unchanged), then "Browse all documents" link to
  `/w/{id}/knowledge`.
- Section landmarks: `<section aria-labelledby>` pointing at the `<h2 id>` (no
  duplicated accessible name; existing e2e selectors by section name survive).
- Section action links use shared button sizing (min-h-8) instead of hand-rolled
  min-h-6.
- Failed reminders render as their own row above the notices; other reminders as
  a row below (existing `SourceReminder` logic per group). "View all updates"
  stays as the queue footer whenever reminders exist.
- Single column throughout; order: queue → Drafts → Recent → Agent results →
  Favorites pointer. The `xl:` two-column grid is removed.
- After a decide/mark-read in the queue, mirror the Inbox: entry stays with its
  new status, total decrements, `kh:notification-changed` dispatched; no
  `router.refresh`.
- Expand is one-way (button disappears after fetch); the fetched list replaces
  the initial slice.
- Favorites pointer count: server `profile.counts.favorites` first, then the
  live client favorites length once shortcuts report ready.
- Task preview query failure → empty → section absent (same never-block-Home
  principle as notices). Verification shown as caption text, not a pill.
- Queue header count hides at zero (reminder-only queue shows no number).

## Owner decisions (2026-12-12)

1. **Count source:** header number from `countUnreadForOwner` (always badge-equal).
   "Show more" carries no number (unread endpoint caps at 100; past that the list
   may be shorter than the count, but the count itself stays honest).
2. **Read-but-undecided proposals:** strictly unread. A proposal read without a
   decision leaves the queue (Inbox still lists it); the number stays badge-equal.
3. **Favorites pointer:** plain muted text line, no link — "N favorites · star
   menu in the Knowledge sidebar" (0 favorites keeps the "Star a document…"
   guidance line).
4. **Row heights:** two documented tiers — 32px (`min-h-8`) one-line rows
   (document/draft/task), 44px (`min-h-11`) two-line rows (notice/proposal/
   reminder).

## What's left to the builder

Exact query wiring for task preview on the server page, proposal decide wiring
reuse, expand-fetch state handling, and screenshot verification at 1440/390 in
empty and populated states.

## Addendum (2026-12-12, after PR screenshot review)

Owner feedback: the single-column after layout underused the screen. Superseded:
goal 4 (Favorites pointer line) and the single-column layout decision. New
topology: queue full-width on top; below it the original two-column arrangement
(Drafts/Recent in a 2fr column, Favorites list capped at 5 plus Agent results in
a 1fr rail), switched by a container query on the page's own width (`.kh-home`,
mirroring `.kh-agents`), single column below 50rem. The Favorites header count
keeps its server-first-then-live precedence; `manySources` still excludes
Favorites rows (the folder path alone carries provenance there).
