# Personal profile dashboard

**English** | [繁體中文](personal-profile.zh-TW.md)

`Insights` opens at `/profile` in the default personal setup. With Team workspaces enabled, it opens at `/w/{workspaceId}/profile`.
Home is the reading and retrieval surface: it lists drafts, recent documents, discussions
and favorites, with Search and Create document in reach. It does not repeat the statistics.
Detailed statistics stay on Insights, which opens with a title and period selector
instead of a repeated identity header. Team workspaces and other users' Personal
workspaces cannot access these statistics or their detail pages.

## Count definitions

- Articles: published documents in active sources; exclude drafts and archives.
- Synced folders: active Folder Sync sources, including empty folders.
- Favorites: the current user's favorites among active published articles.
- Unread updates: distinct active synced documents whose current revision has a
  permanent Added/Updated journal event newer than the user's read revision.
  Moves alone and legacy imports without journal entries do not invent unread events.
- Knowledge includes Hub notes and Markdown uploads. Agent covers the
  `AGENT_DOCUMENTS` source. Folder Sync covers applied folder imports.
- Reading coverage counts active documents opened at any revision, once per
  document. The Unopened documents list under Agent insights uses the same all-time definition.
- Archived: published documents that are archived or belong to archived sources,
  counted once.
- Recent changes counts distinct documents per action over 7 or 30 calendar
  days through today in Taipei (UTC+8). Each document can appear in multiple
  columns. Daily additions use the first addition during the period. Hub and
  Agent documents use creation dates, saved revisions after the first, and
  current document archive dates. Restoring a document clears its archive date.
  Folder Sync uses recorded changes from applied syncs.
- Agent insights groups recorded creates and revisions by the reported agent
  name. Unspecified covers anonymous writes. The total counts each document
  once per action across all agents. Manual edits to the Agent source count
  in Recent changes only. Task results are separate.
- Sync outcomes: the latest completed Applied/Failed attempt per active folder.
  Previewed runs do not replace the completed outcome.
- Awaiting Apply: the current user's unexpired, ready, blocker-free previews.
  Existing sources must remain active and match the preview's source version.
  Initial folder previews are included.

Knowledge sources displays whole percentages that sum to 100% for a non-empty
library. Ties in largest-remainder rounding follow the legend order. Coverage
uses a separate denominator for each source.

Hover or focus a Daily additions bar to see all three source counts. Use the
arrow keys to move between dates. Agent contribution bars use a shared scale
based on the largest combined created and updated counts. A document created
and then updated during the period contributes to both segments.

Synced folders displays the largest three folders plus an aggregate for the
remaining folders, with the last successful sync time. Detail pages use UUID
keyset pagination (50 articles or sources per page) and display current saved
documents. Old syncs lacking permanent change records are identified explicitly.

Each repository response uses one SQL statement so aggregate totals, distribution
and paginated items share an InnoDB read view during concurrent syncs. Queries
read metadata and journal records, never entire Markdown bodies. No migrations
or additional dependencies are required.

## Verification

`tests/integration/personal-profile.test.ts` covers owner isolation, Team denial,
count definitions, source archives, unread revisions, private and stale previews,
legacy journals, pagination and concurrent writes.

`tests/e2e/personal-profile.spec.ts` covers real imports, favorites, reading an
update and returning through navigation, drilldowns, period selection, refresh,
preferences, light/dark/mobile layouts and denied Team access. Set
`KM_PROFILE_SCREENSHOTS` to write the desktop and mobile captures to a directory.
