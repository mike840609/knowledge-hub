# Three page merges: Task results under Agents, folder sync views and source health under Sources

## Intent

The 2026-12-24 UI review counted three pages that are another page's subset under a second
address. The owner chose these three as the low-risk merges (the riskier ones, Updates into Inbox,
Shares → Discussions into Inbox and `/profile/articles` into Search, were not chosen):

1. **Task results (`/tasks`)** is half of Agents: its location already reads Agents and Agents
   lists the latest five with "View all" to it, but the two pages do not look like one place.
2. **Insights' folder sync lists (`/profile/sync?filter=…`)** are Sources rows with less on them:
   name and last sync, without the sync actions, status or the preview link Sources shows.
3. **Source health (`/sources/health`)** is a list of synced folder names, each linking to that
   folder's health page, which the folder's own page also links to.

Merging must not invent a third meaning of "failed" or "awaiting Apply". Sources already decides
"Needs attention" its own way (`source-list.tsx`), and Insights counts its sync overview from the
profile repository; a merged list that disagreed with the count that led to it would be worse than
two pages.

## Decision

### 1. Agents has two tabs; Task results keeps its address

Agents and Task results share one header, **Agents**, with its description, and under it
`NavTabs` ("Agents"): **Overview** (`/w/<ws>/agents`) and **Task results** (`/w/<ws>/tasks`).
They are links with `aria-current="page"`, as Settings' are, since each owns a URL. `/tasks` keeps
its search, filters and pagination exactly; only its header changes: title Agents and the tab
strip. Its Set up export action stays: it names an action, not the page, and the user guide's
Tasks screenshot shows it. A task result's own page
(`/tasks/<id>`) is a detail page: its location reads **Task results**, linking to `/tasks`, and
it shows no tabs. *Amended 2026-12-27:* Copy for Agent is the third tab, and Sources has the same
header with Updates ([page homes](2026-12-27-page-homes-design.md) §1, §2). The page switch already lights Agents on all three
([navigation findability](2026-12-24-navigation-findability-design.md) §2). Overview's no-binding
header action, Task results, goes: the tab is that link.

Under those tabs Task results has no second tab strip. Its Active / Archived was one, and two stacked
underline strips read as two navigations; but which tasks the list shows is a condition on the list,
not a destination. It is an **Archived** `FilterToggle` above the list (off: active tasks), in the
plain list and in the search results alike, beside the search results' count. Each state keeps its
address (`?archived=1`), so the toggle navigates, keeping the search's other parameters. *Amended
after the owner saw the first version, with both strips.*

This takes up what [the Agents destination](2026-11-27-agents-destination-design.md) deferred
("moving `/tasks` under `/agents` … wait until there is a second kind of agent output"): Agent
Documents (2026-11-30) is that second kind. The address does not move, so the CLI's messages, the
user guide's links and bookmarks are unchanged.

### 2. Insights' folder lists become a Sources filter

Sources (in a personal workspace) reads `?sync=folders|successful|failed|pending`. The rows shown
are the ones `personalProfile.syncItems` returns for that filter: the same repository predicate
that counts Insights' sync overview, so the number clicked and the rows shown agree by
construction. Above the list, the filter is a removable button (`Last sync failed · 2`, ×),
removing it goes to `/sources`; the Needs attention toggle and the Display menu are unchanged and
apply on top. With `pending`, previews for a folder that has no Source yet, which Sources cannot
show as a row, are listed first as their own rows, "New folder · Review preview", linking to the
preview; until now Insights was the only place they were listed at all.

The unit is a folder. A Source with two previews ready is one row in Sources and is counted once,
by the filter and by Insights' Awaiting Apply (`COUNT(DISTINCT COALESCE(source_id, id))`, worded
"folders"); a new folder's preview is its own folder. Applying one preview makes the others stale,
so the folder is what the reader acts on. *Amended after review:* Insights counted previews, and
two previews of one Source read "Awaiting Apply · 2" above one row. `syncItems` still lists every
preview.

Insights' links (the three sync overview counts, "N other folders" and the empty state's Review
pending previews) point at `/sources?sync=…`. `PersonalStatsSummary`, whose Synced folders count
was the other way in, has had no caller since #123 took it off Home; it is deleted rather than
repointed.
`/profile/sync?filter=X` redirects to `/sources?sync=X` (an unknown filter to `/sources`), so a
bookmark lands on the same rows. A team workspace has no Insights and no `sync` filter: the
parameter is ignored there.

### 3. Source health is reached from each folder

`/sources/health` redirects to `/sources?sync=folders`: the same folders, now with their status
and actions. Each folder's health page (`/sources/<id>/health`) is unchanged and stays one click
from the folder's page ("Check source health"); Sources' header button of that name, which led to
the overview, goes. `/link-check` redirects straight to `/sources?sync=folders`.
*Amended 2026-12-27:* each folder's health is now a section of the Source's own page, for an active Source only
([Source health section](2026-12-27-source-health-section-design.md)).

*Amended 2026-12-27:* these moved pages, and `/sources/import/guide` and `/tasks/setup`, answer under
`/w/<ws>` only, where every link to them was written, each in one redirect. The short forms the
[compact addresses](2026-12-26-compact-urls-design.md) gave them two days later only added a hop, and
are gone. A sign-in still returns to the old address. `/profile/articles?filter=favorites`, unlinked
since Insights lost its Favorites count, leads Home, which has the list.

## Not changed

Who may open what: every redirect lands on a page that authorizes as before, and `sync` is a
display filter whose ids come from a service that authorizes the caller. "Needs attention" keeps
its own predicate (unifying it with Home's and Insights' is a separate finding, not chosen here).
*Amended 2026-12-26:* Home and Sources now share one rule
([one attention rule](2026-12-26-one-attention-rule-design.md)); Insights keeps its own.

## Verification

Unit: the redirect pages (`/profile/sync` each filter and an unknown one, `/sources/health`,
`/link-check`), Sources' filter (rows limited to the service's ids, new-folder previews first for
`pending`, the removable button, team workspaces ignore it), the Agents tabs on both pages and
not on a task result, and Insights' links. E2E: Insights count → Sources rows, and the Agents tabs.
