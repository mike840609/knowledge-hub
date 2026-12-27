# New document titles and places

Corrections to creating a document, found by walking every way to make one in a browser. Amends:

- `2026-10-16-inline-editing.md`: "'Untitled' selected" on arrival, and what an opening H1 does to a title.
- `2026-11-19-creation-flow-design.md`: where the caret is for a note a broken link made.
- `2026-09-16-phase-5-human-authoring-design.md` §5: the default Hub Source is found by a mark, not by its name.
- `2026-12-22-import-markdown-into-new-note-design.md`: a page with a title and no text takes a file too.
- `2026-12-07-sidebar-source-groups-design.md`, decision 9: so is the Source that carries `+` in the sidebar.

## 1. "Untitled" is a hint, never text

A page without a title is still **stored** as "Untitled", so lists, search and links need nothing new. The title
**field** reads that stored name as empty and shows it as its placeholder. Before, it was text: after a reload, a click
and "Weekly plan" saved "UntitledWeekly plan".

- The caret goes to the empty field on arrival; there is nothing to select.
- The rule holds wherever the field takes a stored title: opening, a newer revision, a merge, a recovered draft.
- A page deliberately named "Untitled" looks the same as one without a name. Accepted.

## 2. A document goes into the folder it was asked for

`POST /api/workspaces/:id/documents` put every document in the default Source, so a `parentId` in any other Hub Source
was refused as "no longer exists". With a `parentId`, the Source is now the folder's own. The folder must be in the
workspace of the path; anything else is refused as before. Possessing the id grants nothing: the create still locks the
Source and checks the Workspace policy.

**The default Source is marked.** `source_role` gains `NOTES` (migration 040), at most one per Workspace by the existing
unique key. Finding it by the name "Notes" meant that renaming it made the next create add a second one.

- The migration marks each Workspace's active Hub Source named "Notes" (the oldest). Where none has that name and there
  is exactly one active Hub Source without a role, that one is Notes renamed, and is marked.
- An unmarked active Hub Source named "Notes" (a seed, or one restored from the archive) is marked when next needed.
- An older server does not know the mark: running against the migrated database, it would make a second "Notes" for a
  Workspace that already has one. Replace it when migrating, rather than letting both serve.
- When the marked Source is archived, a new Notes is made as before and takes the mark.
- The sidebar gives `+` to the marked Source, whatever it is called.

## 3. A note made from a broken link starts in its text

It has its title, so the caret goes to the content, in the starter and in the editor. Keys typed before the starter
opened go there too. The starter shows the title as text, not as a placeholder: typing there used to replace it, while
typing a moment later went in front of it, and either way the link broke again.

## 4. A title somebody typed is kept

An opening H1 names a page **only while nobody has**. Frontmatter still comes first, and import and upload are unchanged.

- In the editor's state an empty title means "the page is named by its H1, or by nobody". A stored title equal to the
  H1 opens as empty, so editing the H1 goes on renaming the page.
- Deleting the H1 leaves its text in the title field, as before. That name was not typed there, so a new opening H1
  takes over again until somebody edits the field. This is remembered while the page is open; after a reload the name
  counts as typed.
- While the title field has focus it stays, also when emptied on a page with an H1.
- **Readers** (page, side peek, search preview, Inbox, shared page) hide the title above the text when the text shows it:
  the page is named by its frontmatter (as before), or the H1 is the title. A different title is shown above the H1;
  otherwise a shared page would never say it.
- Duplicate renames the H1 only when it is the title.

## 5. A document made by accident can be taken back

Following a broken link still makes its document at once, as every other Create does; asking first would put a dialog in
front of the common case. What was missing is the way back.

- **Archive empty document** (it was "Cancel empty note", though it always archived) is offered on **every** page
  without text and without an icon, also one with a title, and one whose text was typed and deleted. It is shown disabled
  while a save is on its way, instead of coming and going. Undo is in the toast, as before.
- Home's **Empty documents** (was "Empty notes") lists the same pages: active, Hub-managed, no text, no icon, no
  properties, whatever the title and the number of versions. The archive still names the version it was offered for.

## 6. A folder that is gone is not a dead end

When the create is refused because of its folder or that folder's Source (`folderRefused`), the starter offers **Create without a folder**
instead of a retry that can only fail again, and its link to the form leaves the folder out. The form itself drops a
refused folder and says so; the next press creates the document in the default Source.

## 7. Untitled documents can be told apart

A list row called "Untitled" also says, muted, the first words of its text, or when it was edited if it has none:
document tree, sidebar shortcuts, palette, the `[[` list. Search results already show text; the palette's gain the time.

- `untitledHint` (`src/lib/untitled-hint.ts`) makes the words from the first 400 characters. The tree, summary and link
  target queries return those **only for documents titled exactly "Untitled"**, to callers who may read the document.
- Such a row's accessible name includes the words.

## 8. The palette creates where you are

- While a Hub document in a folder is being read, "Create document" becomes `Create document in "<folder>"` and goes there.
  At the top level, or in a synced Source, it goes to the default Source as before. Home and the sidebar's `+` are unchanged.
- A search that finds no document ends with `Create document "<query>"`, which creates it in the same place. It is never the
  row Enter takes until the reader moves to it: a typo and Enter still open the search page.

## 9. Templates, copies and files keep the page's name straight

- A template gives its name to a page without one ("Daily note" with the date), unless its text opens with an H1.
- A copy of an "Untitled" page is "Untitled", not "Untitled copy": it has no name to make a copy of.
- **Import Markdown file** is offered on any page without text. A title already there is kept over the file's, also in its
  frontmatter; nothing the writer wrote is replaced. The page's own properties stay, but for those the file has too.
- Uploading from the form also clears the draft kept in the account, which used to come back on the next visit.

## 10. The starter page is the document page

The page shown while the document is made uses the document page's geometry (pane, toolbar line, reading column) and
its prompt, so nothing moves when the editor takes over.

## 11. Getting started counts what was done

An empty document completes neither "Add your first document" nor "Read your first document". Reading is counted when a page with text is
opened, not when the page being written saves a new version of itself.

## 12. One vocabulary

The thing made is a **document**, and it is **created**: "Create document here", "Create folder here", `Create document "x"`
in the `[[` list, "Empty documents", "Creating the document…". "Notes" stays the name of a Source.

## Not changed

Documents are still never deleted; Back from a new document does not archive it.
