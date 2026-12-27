# Sidebar source groups

Status: implemented (2026-12-07). Visual mock approved by the owner on
2026-12-07 (before/after screenshots built on the real sidebar by DOM injection; no code
changed). One part of the mock changed afterwards, and is recorded as decision 5.

## 1. Problem

The Knowledge sidebar lists every Source of a Workspace as one flat run of collapsible
sections. A person with Notes, an `Agent Documents` Source and a synced folder sees three
sections that differ only by name, plus a lock on the synced one. Notes you write, files an
agent uploaded and a read-only mirror of a folder have different rules (who writes, whether
the Hub can edit, how they change), and nothing in the list says which is which.

What the code does today (`src/components/knowledge/source-sidebar.tsx`,
`workspace-knowledge-navigation.tsx`, `knowledge-query-service.ts`):

- `SourceView` is `{ id, workspaceId, name, sourceType, status, ownership, syncVersion }`.
  It has **no `sourceRole`**, so the client cannot tell `Agent Documents` from any other
  Hub Source (the Agent Documents spec §3 handles the same ambiguity on the server).
- Sections render in the order `listSources` returns them. Nothing sorts or groups them.
- The only per-kind cue is the lock (`data-read-only-cue`) on `SOURCE_MANAGED` Sources,
  shown at rest and swapped for the chevron on hover or keyboard focus.
- "Notes" is recognised by name: `sourceType === "HUB" && name === "Notes"` in
  `source-sidebar.tsx` (`isNotes`, `hasNotes`) and in `workspace-knowledge-navigation.tsx`
  (the default Source). A renamed `Agent Documents` Source can pass that test.

## 2. Decisions

| # | Decision | Alternatives rejected |
|---|---|---|
| 1 | Sources are grouped by kind: **Notes** (every Hub-managed Source that is not the agent one), **Agent** (`sourceRole = AGENT_DOCUMENTS`), **Synced folders** (`ownership = SOURCE_MANAGED`). Fixed order: Notes, Agent, Synced. Order inside a group is whatever `listSources` returns. | One alphabetical list (hides the difference); user-defined groups (new state, nothing asks for it) |
| 2 | The class of a Source is derived, never stored: role first, then ownership, otherwise Notes. One pure function, `groupSources(sources)`, decides it. | Matching on `name` (a rename flips the group); a new column |
| 3 | `SourceView` gains `sourceRole: "AGENT_DOCUMENTS" \| null`, copied from the policy that already carries it. Additive: existing readers ignore it. | A second query for roles; deriving the role from the name |
| 4 | **The Notes group has no heading; Agent and Synced folders do.** A heading above the section named `Notes` repeats the name it sits on (the mock showed it; it read as noise). A Workspace with only Notes therefore looks exactly as it does today. A group with no visible Source renders nothing, heading included. | A heading on every group; headings only when two groups exist |
| 5 | Each Source's leading mark shows its kind at rest, in the slot the lock and chevron already share (pen for Notes, bot for Agent). **Synced Sources keep the lock, with `data-read-only-cue` unchanged.** The mock replaced the lock with a folder-sync icon and added a "Read-only" tag; both are dropped: the cue is an existing tested contract (hidden on hover/focus, absent on Hub Sources) and the group heading already says what the section is. | A folder-sync icon plus the lock; a visible "Read-only" tag (competes with the name and the row's `...` for width) |
| 6 | Heading style is the existing rail group label: `caption`, medium, `text-muted` (design language, "A group label in a navigation rail"). Nothing new in the token scales. The contract's list of group labels gains `Agent` and `Synced folders`. | A new token or a divider line |
| 7 | Groups are not collapsible and not focusable. Each Source section keeps its own expand state, `aria-label` and `aria-controls`. Each group is `role="group"` labelled by its heading, so a screen reader announces the kind once. | Collapsible groups (a second level of expanded state to persist) |
| 8 | Search keeps filtering Sources; a group whose Sources all fall out is removed with its heading. The `Notes` placeholder row (shown when no Notes Source exists yet) stays in the Notes group. Archived Sources (when "Show archived" is on) sort inside their group, as now. | |
| 9 | *Amended 2026-12-27: Notes is the active Source with `source_role = NOTES`, whatever its name (`2026-12-27-new-document-titles-and-places-design.md` §2).* The name-based Notes lookups exclude `sourceRole = AGENT_DOCUMENTS`: `isNotes` and `hasNotes` in the sidebar and the default-Source choice in `workspace-knowledge-navigation.tsx`. This is the client half of what Agent Documents spec §3 did on the server. | Leaving them; it only matters after a rename, but it would put the Notes `+` buttons on the agent Source |

## 3. Behaviour

Classification, in order: `sourceRole === "AGENT_DOCUMENTS"` is Agent; else
`ownership === "SOURCE_MANAGED"` is Synced; else Notes. A Team Workspace has no
`Agent Documents` Source (it exists only in a My Space), so there it shows the other two
groups.

Per row, unchanged: the section's name, share glyph, Archived status, row actions, drag
and drop, and the Notes-only `Create folder` and `Create document` buttons (decision 9
keeps them off the agent Source). Only the leading mark and the grouping around it change.

Mobile: the same component serves the Menu drawer; headings use the same size and need no
touch treatment, since they are not interactive.

The Sources management page already groups in two (`src/lib/source-groups.ts`: "Managed in
Hub" and "Synced folders", labels only when both exist). The sidebar's grouping is separate
(three kinds, Notes unlabelled, a role-aware classifier) and shares only the "Synced folders"
wording. Teaching that page about the Agent kind is not part of this change; until then an
Agent Documents Source counts as "Managed in Hub" there.

Out of scope, each its own change: moving documents between Sources (the cross-Source move invariant
stands; see the Agent Documents discussion of "copy to Notes"), and a user-chosen order.

## 4. Invariants

- Grouping reads `SourceView` only. No new authorisation question: the list already
  contains exactly the Sources the caller may see.
- The set of sections is the set `listSources` returned; grouping never adds, drops or
  duplicates one (a property test: the multiset of Source ids in equals the multiset out).
- The group of a Source does not change when it is renamed.
- Every existing `data-read-only-cue` expectation holds: present and hidden on hover for
  Synced, absent for Notes and Agent.

## 5. Test plan

Unit (no database):
- `groupSources`: table of cases (Notes only; Notes and synced; all three; Agent renamed to
  `Notes`; a Hub Source named `Agent Documents` without the role stays in Notes; archived
  mixed in; empty), plus the multiset property above.
- `source-sidebar` render: no heading with only Notes; headings `Agent` and `Synced
  folders` with them; heading absent when search removes the group; `role="group"` labelled
  by its heading; the agent Source has no `Create document` button even if named Notes;
  extend `tests/unit/source-sidebar-recent-menu.test.tsx` for the cue.
- `toSourceView` carries `sourceRole`; update tests that compare a whole `SourceView`.

E2E: extend `tests/e2e/phase2.5-knowledge-explorer.spec.ts` (cue contract) and
`zz-agent-documents.spec.ts` (an uploaded Agent Documents Source appears under `Agent`).
Take light and dark screenshots of the three-group sidebar and attach them to the PR, as the
frontend contract asks.

## 6. Risks

- Test fixtures that build a `SourceView` by hand need the new field; make it optional in
  the fixture helpers rather than editing every literal.
- Group order changes what people see first: a synced Source that used to be above Notes
  now sits below. Intended, and called out in the PR.
- `frontend-design-language.md` must be amended in the same PR (decision 6); add the
  maintainers table row when it ships, not before.
