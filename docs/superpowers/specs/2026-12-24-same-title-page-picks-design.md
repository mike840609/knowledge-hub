# Same-title page picks link the page that was picked

The `[[` and `@` lists offer every document that fits what was typed, newest
edit first, and a pick writes `[[Title]]`. When two documents have a title the
resolver reads as one (`normalizeLinkKey`), `[[Title]]` cannot say which of
them was picked: the resolver chooses by its own ranking
(`2026-09-29-personal-workspace-knowledge-graph-design.md` §6.2). Within one
Source that ranking ends in the earlier `createdAt`, while the list puts the
newer edit first. So pressing Enter on the first of two same-title rows in one
Source links the other page, and nothing on screen says so.

The daily-driver spec accepted this (`2026-09-29-personal-daily-driver-design.md`
§6.1: "same-title choices remain title-only and resolver picks destination").
This spec reverses that one sentence. Mention linking already refuses a bare
title two documents share (`uniqueLinkTitles` in `link-edits.ts`); the lists
are the remaining writer of an ambiguous bare title.

## Decision

A pick writes `[[kh:doc:<document-id>|Title]]` exactly when `[[Title]]` might
not resolve to the picked document. Otherwise it writes `[[Title]]`, as before.

"Might not" is decided from what the list holds:

1. **A shared title in the list.** Another document in the link-target list has
   a title the resolver reads as the same.
2. **The document being written.** It is not offered, but the resolver will see
   it after saving. It counts under the title it saves with (`writtenTitle`:
   the composer's draft title, or a rename the list has not caught up with) and
   under the title the list still has for it. Without this, a new note titled
   `Runbook` that picks a `Runbook` in another Source would, after saving, link
   itself: §6.2 ranks the origin's own Source first.
3. **A title shared beyond the list.** The list is cut at `LINK_TARGET_LIMIT`
   (most recently edited first), and the resolver prefers the earlier-created
   document, which is the one most likely to be cut. So `listLinkTargets` also
   returns `sharedTitles`: the title keys that two or more documents of the
   whole Workspace have, taken from the catalog when the list is cut. A pick of
   one of these titles is bound. A pick of a title no other document has stays
   bare, even from a cut list.

Filename stems are not counted, and they do not need to be. A document the
editor writes in is `HUB_MANAGED` and has no source path (only Folder Sync
writes `source_entries`), so no stem candidate shares its Source. Among other
Sources, §6.2 rule 2 ranks an exact title before a stem-only match.

**Why not bind every pick.** Portability. A bare `[[Title]]` reads the same in
Obsidian, in an export and to an agent. `kh:doc:` means something only to the
Hub. Binding is used where the bare form is wrong, not everywhere. When a page
linked by a bare title is renamed, the link becomes unresolved, and the
existing broken-link repair (#465) fixes it. *Since 2026-12-27 the rename itself
offers to update it (`2026-12-27-rename-updates-links-design.md`).*

## Syntax and resolution

- **Written form.** The target is `kh:doc:` followed by the document id in
  lowercase (`documentWikiTarget`). The alias is the title, trimmed, as the list
  shows it.
- **Resolution, a new first step of §6.2.** A WIKI target matching
  `kh:doc:<uuid>` (case-insensitive, after the `.md` strip) resolves to the
  document with that id when it is in the catalog, with `ambiguousWith: 0`.
  Otherwise it is `UNRESOLVED`. It never falls back to title ranking: an id
  that is not there must not land on some other document.
- **Malformed ids.** `kh:doc:abc` (not a UUID) is an ordinary title.
- **Scope is unchanged (§6.4).** The catalog is the origin's Workspace. An id
  from another Workspace is `UNRESOLVED` and reveals nothing. A shared document
  page is still given no resolutions. A shared folder page is still given only
  those whose target is under the folder.
- **Fragments.** `[[kh:doc:<id>#Heading|Title]]` resolves the same way, because
  the target is separated from its fragment before resolution. The lists never
  write a fragment.

## What else sees it

- **Rendered editor and reader.** These show the alias (`shownText`). Markdown
  source mode shows the written form. A page's id is never shown as if it were
  a title (`isDocumentWikiTarget`). The editor's hover title is the alias. An
  unresolved bound link reads "The linked page is not in this workspace" in the
  reader and in the Links tab, and broken-link repair names it by its alias.
- **Word count.** A bound link counts its alias, as `[[Title]]` counts its
  title.
- **Link index.** It stores the target as written. Edges, backlinks and graphs
  resolve through the same resolver. No migration or reindex is needed, and no
  existing document changes.
- **Create from unresolved.** `titleForNewDocument("kh:doc:…")` is `null`,
  because no title makes that link resolve. An unresolved bound link therefore
  offers no "Create page".
- **Broken-link repair.** It may rewrite an unresolved bound link to
  `[[Title|alias]]`, like any other broken wikilink. Repair offers only titles
  no other document has (`uniqueLinkTitles`), so the bare form it writes
  resolves to the chosen page.
- **Export and agent reads.** These carry the written form. Outside the Hub it
  is a link to a page named `kh:doc:…`.
- **Graph.** An unresolved bound link (its target archived) appears among the
  graph's unresolved nodes under its written target. This is accepted: it is
  rare, and the reader still shows the alias.

## Non-goals

- Binding a hand-typed `[[Title]]`, a pasted link, mention linking, or the
  list's "Create page" row (that row is offered only when no document has the
  title).
- Rewriting links already written. *A rename now offers to (`2026-12-27-rename-updates-links-design.md`), and writes the
  bound form where the new title is shared.*
- Offering, through the bound form, titles that cannot be written as a bare
  wikilink (`isWritableAsWikiLink`). *A rename to such a title does write the bound form: the link exists, and would be
  lost otherwise (`2026-12-27-rename-updates-links-design.md`, part 2).*
- Keeping a bare link on its page when a same-title page is made later,
  including when the document being written takes the title after the pick.
  The ranking decides that, as it always has. Within one Source the earlier
  page keeps the link.
- Telling the rename warning (`rename-impact.tsx`) which backlinks are bound.
  It still counts every backlink as one that may break. That errs toward
  caution, and bound backlinks are only the same-title cases. *No longer so: the box counts only the links the rename
  broke (`2026-12-27-rename-updates-links-design.md`).*

## Deviations recorded

- Daily-driver spec §6.1, "Select": amended by this spec. A note is added in
  place.
- Knowledge-graph spec §6.2: gains the bound-target step above. A note is added
  in place.

## Tests

- `tests/unit/link-suggestions.test.ts`: covers a unique title, shared titles
  (including case and spacing folds), a full-width title that is not shared,
  the document being written sharing the title (listed, drafted or renamed),
  and a title shared beyond a cut list. A property check confirms that every
  written link resolves to the picked document, including against a catalog
  that holds older same-title documents the list was cut before.
- `tests/unit/link-resolution.test.ts`: covers a bound target after a rename or
  move, an id missing from the catalog, an uppercase id, a malformed id, the
  bare form's ranking being unchanged, `sharedTitleKeys` and
  `isDocumentWikiTarget`.
- `tests/integration/knowledge-link-service.test.ts`: `sharedTitles` for a
  whole list and for a cut one, leaving archived documents out.
- `tests/unit/create-from-link.test.ts`: an unresolved bound link offers no
  page to create.
- `tests/unit/wikilink-suggest.test.ts` and `tests/unit/editor-at-mentions.test.ts`:
  the rendered editor writes the bound form for same-title picks, for the
  document being written, and for a title shared beyond a cut list, and the
  bare form otherwise. The saved links are read back through the extractor.
- `tests/unit/markdown-renderer-links.test.tsx`,
  `tests/unit/document-links-panel-create.test.tsx`,
  `tests/unit/wiki-link-node.test.ts` and `tests/unit/word-count.test.ts`: a
  bound link is shown, titled and counted by its alias, never by its id.
- `tests/fixtures/link-markdown.ts`: a bound link, so that every editor suite
  that reads the rule table holds it.
- `tests/e2e/zz-composer-autocomplete.spec.ts`: two same-title picks keep their
  own destinations after save and reload, with backlinks on both.
