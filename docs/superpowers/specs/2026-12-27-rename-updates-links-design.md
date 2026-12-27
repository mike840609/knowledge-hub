# Renaming a page updates the links to it

| | |
|---|---|
| Date | 2026-12-27 |
| Status | **Implemented** 2026-12-27 |
| Amends | `2026-09-29-personal-workspace-knowledge-graph-design.md` (non-goal "Rewriting other documents to maintain links", D10, backlog "Rewrite links on rename"); `2026-09-29-personal-daily-driver-design.md` (deferred "link-rewriting rename"); `2026-12-24-same-title-page-picks-design.md` (non-goals "Rewriting links already written" and titles that cannot be a bare wikilink); `2026-12-27-operation-gaps-design.md` ("Not here"). Each has a note in place. |
| Plan | `docs/superpowers/plans/2026-12-27-rename-updates-links.md` |
| Contract | `frontend-design-language.md` |

## Why

A `[[Title]]` link finds its page by title. Rename the page and every such link breaks, or silently opens another page
that has the old title. The owner decided (2026-12-27) that renaming updates those links, after showing how many pages
are affected and asking.

**Before this** a box above the text says "3 documents link to “Old plan”… may break" and lists them. It offers nothing to do
about it, and it does not last: it compares the title with the one the server last rendered, and the page refreshes itself
30 seconds after a save. Measured in a production build: gone after 31 seconds, with the three links broken. After that,
the only repair is to open each linking page and choose the new title in its Links tab.

## Goals

- One press after a rename makes every link that opened the page before open it again.
- Nothing is changed in another page before the reader has seen how many pages and agreed.
- What could not be updated is named, with the reason.

**Non-goals**

- Renames made outside the Hub: folder sync, and an agent's update while the page is not open.
- Links in unsaved drafts, in archived pages (restored later, they show as unresolved), in old versions, in other
  Workspaces, or in frontmatter.
- `[text](path.md)` links. A Hub page has no path, so none of them can point at one.
- Changing the wording of an alias: `[[Old plan|the plan]]` keeps "the plan".

**Must not happen:** a link that opened *another* page is changed; a page is saved with a link that still does not work,
reported as updated; a page someone locked is written to.

## Approaches

| | What happens on rename | Trade-off |
|---|---|---|
| **A. Rewrite the links** (chosen by the owner) | Each linking page gets a new version with `[[New plan]]` | The text is right everywhere, also in exports, Obsidian and agent reads. Adds a version to each page; synced and locked pages cannot be changed |
| B. Remember old titles | `[[Old plan]]` goes on opening the page | Writes nothing and covers synced and locked pages, but the text keeps the old name, exports still break, and a new page called "Old plan" takes the links over |
| C. Write every link by id | Later renames need nothing | `[[kh:doc:…]]` means nothing outside the Hub; the same-title design rejected it for that reason |

B could be added later for the pages A cannot change. It is not part of this design.

For A, the writing could be one transaction for all pages, or one per page. **One per page**: a page that is locked or
being saved must not undo the others, all-or-nothing would hold several Sources' write locks for the whole run, and
stopping halfway is harmless, since pressing again continues with what is left.

## 1. What the reader sees

The box stays where it is, above the text. It appears once the new title is **saved**, not while it is being typed, and
only when there is a link to update or one that cannot be.

```text
┌──────────────────────────────────────────────────────────────┐
│ 5 documents link to “Old plan”. Update them to “New plan”?   │
│ 4 can be updated. 1 can't: it is locked.                     │
│ › Review documents                                           │
│ [Update links in 4 documents]  [Leave as they are]           │
└──────────────────────────────────────────────────────────────┘
```

- **Review documents** lists title, Source and number of links. One that cannot be updated says why: "Locked" or "Synced
  from a folder". When none can be, there is no Update button. A link the page wrote to itself is listed as "This document".
- When the link index is incomplete the box says so, as before: other documents may link here too.
- **Update links** first saves what is unsaved in the open page, then shows "Updating… 20 of 135". When done the box goes
  and the toast says `Updated links in 4 documents.` If a page was refused on the way, the box stays, with the pages that are
  left and why.
- **Leave as they are** closes the box. It does not come back for this rename.
- **It stays until it is answered.** The box compares with the title the page had when it was opened, or when the box was
  last answered. A refresh does not end it, and renaming twice (A → B → C) still offers A → C.
- **Leaving the page without answering** shows a toast on the next page: `5 documents still link to “Old plan”.` with
  **Update links**, when at least one can be updated. The toast lasts 9 seconds, as every toast with an action does. What it
  could not update it counts afterwards, locked and synced pages included, since it named none before. An update still
  running when the page is left goes first; the toast then asks only if the page was renamed again meanwhile.
- **Restoring an older version** with another title is a rename too, and shows the same toast on arrival.
- A page left without a title ("Untitled") is not offered as a new name: the box says "Give this page a title to update
  the links."
- **Renaming back is the undo.** It offers the same update the other way. Each changed page also has its previous version
  in its history.

Closing the tab right after a rename loses the offer. The links then stay broken as they do today, and the repair in the
Links tab still works. Accepted.

## 2. Which links are updated

A link is updated when it is a wikilink that **opened this page under the old title and does not under the new one**. Both
are asked of the existing resolver, with the Workspace's documents as they are now and only this page's title exchanged.
That one rule settles the cases:

| Written | Result |
|---|---|
| `[[Old plan]]`, `[[old  plan]]`, `[[Old plan.md]]` | `[[New plan]]` |
| `[[Old plan#Step 1]]`, `[[Old plan\|here]]` | `[[New plan#Step 1]]`, `[[New plan\|here]]` |
| `[[Old plan]]` that opened another page of that title | unchanged |
| `[[kh:doc:<id>\|Old plan]]` | unchanged; it still opens the page, and its words are an alias |
| Only capitals or spaces changed in the title | unchanged; the links still work |
| In code, in an embed `![[…]]`, escaped `\[\[…]]` | unchanged; these are not links |

**When a bare `[[New plan]]` would not be certain** the link is written by id, `[[kh:doc:<id>|New plan]]`. That is when
another page has the same title, as page picks already do, or when the title cannot be written between brackets (`|`, `#`,
`/`, `[`…). The second is new: a pick leaves such a title out, but here a link exists and would otherwise be lost. An alias
or heading already there is kept. Where the title cannot even be an alias, the link keeps the words it showed.

**The page's own links to itself** are changed too, by the same request, as any other page's; the open editor then takes
the new version over, as it does one saved in another tab. (Changed while planning. The editor was to do it, as an edit
⌘Z takes back. After leaving the page or restoring a version no editor is open, so the server has to do it anyway, and one
way is less to go wrong.)

**A linking page named by its own H1** (`# About [[Old plan]]`) takes its title from the changed H1, as it would if the
reader had edited it. An H1 that did not change leaves the title alone. This cannot start a second round: a title
holding brackets cannot be linked by title.

## 3. How it is written

Two calls on the document, both for a signed-in caller, both through one application service in `knowledge`:

- **Look** — `GET /api/documents/:id/title-links?from=<old title>`: pages, link counts, and what blocks each.
- **Update** — `POST` to the same address with `{ from, to, after? }`. Answers with the pages updated (id and new version),
  the pages skipped with a reason, and where to go on from.

Rules:

- `from` is only text. It selects links; it grants nothing. Every page is found inside the document's own Workspace, and
  every write goes through `createRevision`, which checks the caller, the Source's ownership, the lifecycle and the lock
  again. No new exception to the caller rule.
- `to` must be the page's current title, else the request is refused and the box looks again. When some pages were given
  the title it had meanwhile, the box asks about those next, once this question is answered.
- **One request does part of the work.** It stops after 20 pages or 5 seconds, whichever is first, and the client goes on
  from `after`. Rewriting a 22 KB page took 150 ms here and a 100 KB page 760 ms, so a few hundred pages are too long for
  one request.
- **A page saved meanwhile** is read again and tried once more, then skipped as "Changed while updating".
- **Checked before it is saved.** `applyLinkEdits` already re-reads the result with the indexer's parser and refuses one
  where any other link changed. In addition, a page where a matching link is left over is reported as not fully updated.
- The link index is replaced in the same transaction, as with every revision. Heading aliases are updated as an ordinary
  save does, so links to a heading that held the link go on working.
- Open tabs are told about the new versions (`kh:document-saved`). One with unsaved text merges, as it does today.

**What the existing repair code lacks.** 23 ways of writing a link were tried against `scanLinkEdits` and
`applyLinkEdits`, in a throwaway test. Three things are missing, and are added there, where the Links tab gains too:

- A link whose alias holds a backslash escape (`[[Old plan|a\*b]]`) is not found.
- It cannot write a link by id. In a table cell the `|` of one must be escaped, or the check refuses the whole page.
- It chooses links by folded title, while the resolver prefers the exact spelling. Here each link is judged by what it wrote.

## 4. What else changes in an updated page

These follow from writing a real version. They are accepted, and listed so nobody is surprised:

- **History:** one version per page, named "Links updated", by the person who pressed. What was there before is kept as a
  version of its own.
- **"Edited" times:** updated pages are the last edited. They come first in the `[[` list, and Home's Recent shows them as
  "Edited" above what was opened earlier. After a large update that list is mostly them, for a while.
- **Comments:** a comment whose passage holds the link, or lies within 64 characters of it, is shown as outdated, as after
  any edit there. The discussion stays.
- **Share links:** readers of a shared page see the new title in it at once.

The box does not list these. Its question is about the links.

## 5. Tests

- **Unit, choosing:** every row of the table in part 2, two pages with one title in one Source and in two, A → B → C, and
  a page linking to itself. A property check: after the update every chosen link opens the page, and every other link opens
  what it opened before.
- **Unit, writing:** the 23 ways of writing a link, the bound form in a table, titles that cannot be written bare, a title from an H1.
- **Integration:** locked, synced, archived and Agent Documents pages; a page saved in between; `to` out of date; going on
  from `after`; another person's document answers as one that does not exist; the index right after each write.
- **End to end:** rename, update, follow a link; the box is still there after the 30-second refresh; leave and update from
  the toast; restore an older version; a linking page open in a second tab with unsaved text. One case reads a linking page
  back in the rendered editor, as `CLAUDE.md` asks for anything that writes wikilinks.
- The old warning's test in `tests/unit/heading-renames.test.tsx` went; `tests/unit/rename-impact.test.tsx` covers the box.

## Left to the builder

The names of the service and components, the exact words of errors, and whether the box asks again when the window gets
focus (it does not). No migration is needed: `history_reason` is free text. `CHANGELOG.md` and the user guide, which says nothing
about links between pages yet, change with the code, and both tables in `docs/development/maintainers*.md` gain a row.

## Order of work

1. The three additions to `link-edits.ts`, and choosing and rewriting as pure functions.
2. The service and the two calls.
3. The box, then the toasts for leaving and restoring.

One pull request: a part alone would either do nothing or offer what does not work.
