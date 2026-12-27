# Navigation findability: palette destinations, the Agents location, the Graph glyph

## Intent

The 2026-12-24 UI review (owner's first choice of area) found three ways a reader loses a page
they know exists:

1. **⌘K cannot reach six pages.** The palette's navigation rows go to Home, Shares, Copy for
   Agent, Knowledge, Graph, Search, Sources and Settings. Inbox, Agents, Task results, Updates,
   Insights and the user guide are reachable only by pointer, some only from one place (Updates
   from Home's attention list, Insights from the account menu or the collapsed rail).
2. **Agents' own pages leave the switch dark.** Task results (`/tasks`, whose location already
   reads Agents) and Copy for Agent (`/agent-context`) raise nothing in the page switch, so the
   reader on them is shown no place at all.
3. **Graph's glyph is a hierarchy, and is read with Shares.** `Network` draws an org chart; the
   graph is not hierarchical, and at 15px in muted grey it is one more three-nodes-and-connectors
   glyph beside `Share2`.

## Decision

### 1. Palette navigation rows

Six rows join the `navigate` group, palette only, each gated where its page answers:

| Row | Destination | Shown when | Keywords |
|---|---|---|---|
| Go to Inbox | `/w/<ws>/inbox` | personal | notifications, comments and replies, mentions and discussions, unread replies |
| Go to Updates | `/w/<ws>/updates` | personal | folder updates, sync changes, unread changes, change feed |
| Go to Agents | `/w/<ws>/agents` | personal, search | bindings, export token, agent skills, machine setup, cli setup |
| Go to Task results | `/w/<ws>/tasks` | personal, search | tasks, task exports, agent results |
| Go to Insights | `/w/<ws>/profile` | personal | statistics, stats, reading activity, my profile |
| Open user guide | `/help` | always | help, user guide, user manual, help docs, folder format, format rules |

A keyword typed exactly ranks its row above the documents and gives it Enter (`commandRank` in
`quick-search.tsx`, from #367). So a single word is a keyword only where it can mean nothing but
that page: notifications, bindings, tasks, statistics, stats, help. A word a document could be
about (guide, setup, results, comments, reading) is a phrase instead: a keyword matches as a
substring, so typing the word still lists the row, after the documents, and Enter still opens the
first document. *Amended after review:* the first draft had single words throughout, and "folder"
and "sync" moved Enter from Import folder and Go to Sources to Updates.

The guide has no "import" in any keyword: that word already finds Sources and Import folder, and a
third row would push Import folder down. `tests/unit/quick-search-command-order.test.tsx` pins the
first row for each of these words.

Order: Home, Inbox, Updates, Shares, Agents, Task results, Copy for Agent, Knowledge, Graph,
Search, Sources, Settings, Insights, user guide, then Toggle navigation, which stays last (the
first row is what Enter does in an empty palette and must stay a destination).
*Amended 2026-12-27:* Go to Knowledge is gone ([page homes](2026-12-27-page-homes-design.md) §3). As everywhere in
the registry, a row decides only what is shown: each route still authorizes on its own.

### 2. Agents is the location of its pages

`Destination` gains `within`: further paths that count as inside it. Agents' is `/tasks` and
`/agent-context`. On `/w/<ws>/tasks`, a task result below it, and `/w/<ws>/agent-context`, Agents
carries `aria-current="location"` and is raised, in the expanded switch and in the collapsed rail
alike. Matching is the existing rule (the path itself, or a path below it; `/tasks-extra` is not
inside). Copy for Agent's header location reads **Agents** and links to `/agents`, as Task
results' already does, so the crumb and the switch name the same place. *Amended 2026-12-27:* it has
Agents' own header and tab ([page homes](2026-12-27-page-homes-design.md) §2).

This amends [the page switch](2026-11-23-knowledge-destination-icons-design.md) "What is
current": Tasks leaves the list of pages that raise nothing; a document, Inbox and Settings stay
on it.

### 3. Graph's glyph is `Orbit`

`Orbit` replaces `Network` for Graph in the switch, the collapsed rail, the palette's Open graph
row and the graph page's empty state. Candidates were rendered at 15px in the switch and in the
rail beside the six other rail glyphs: `Waypoints` and `GitFork` repeat `Share2`'s circles and
connectors, `ChartNetwork` repeats Insights' `ChartColumn` axes in the rail, and `Spline` is too
light to hold its slot. `Orbit` is unlike every neighbour and draws bodies in relation, not a
tree. The editor's diagram block keeps `Network`; it is not a destination.

## Unchanged

The switch's items, order, look and raise-on-click; the collapsed rail's items; who may open
each page.

## Verification

`tests/unit/action-registry.test.ts` (the six rows, their gates, order, Toggle navigation last),
`tests/unit/primary-nav-tasks.test.tsx` (Agents current on `/tasks`, a task result and
`/agent-context`, not on `/tasks-extra`, in both the switch and the rail; Graph's glyph),
and `tests/e2e/zz-explorer-collapse.spec.ts` for the switch in a browser.
