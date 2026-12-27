# Gaps in everyday operations

| | |
|---|---|
| Date | 2026-12-27 |
| Status | Implemented |
| Amends | `2026-12-05-page-lock-design.md` ("Locking your own open editor": the same request now serves four more actions; "A stale editor": the page is unlocked where the refusal is shown); `2026-09-16-phase-4-discovery-read-api-design.md` §6.1 (quoted phrases) |
| Contract | `frontend-design-language.md` |

## Why

The app was driven as a reader would drive it: a production build, a real browser, every main route and flow. Nothing
lost data for good, and nothing let a caller past an access check. What was found is a set of places where an action
answers with something the reader did not mean, or leaves them with no way on. They are fixed in four parts, each its
own pull request.

| Part | Subject |
|---|---|
| 1 | An action on the open page uses what is on screen; a refused restore can be tried again |
| 2 | A save that stops offers the way out: sign in, restore, unlock |
| 3 | What is typed, pasted, dropped or imported is checked, or refused aloud |
| 4 | Smaller corrections |

Not here: a page's title changing the `[[Title]]` links other pages wrote to it. Rewriting them would write revisions of
documents the reader did not open; it stays deferred (`2026-09-29-personal-daily-driver-design.md`) until it has a design. *It has one, and is built:
`2026-12-27-rename-updates-links-design.md`.*

## Part 1: actions on the open page

### Found

The editor saves about a second after typing stops. Only Lock page waited for that. Duplicate, Download Markdown and
Archive went to the server at once and worked on the last *saved* text: the copy and the file lacked the last words,
and the archived document lacked them too, because the save that carried them was then refused with `DOCUMENT_ARCHIVED`.
Copy for Agent did the same when the save took longer than opening its page. None of them said so.

### Decision

**An action that reads or closes the saved document first saves the open one.** Duplicate, Download Markdown, Archive and
Copy for Agent ask the open editor to save (`kh:document-flush`, the request Lock page already makes) and wait for it.
A document no editor holds open answers at once, so a row's menu elsewhere is no slower.

**What is typed during the wait counts too.** The editor is asked again after each save, and answers when nothing on the
page is unsaved. A word being composed with an input method (Chinese, Japanese, Korean) is waited for: it holds saving
back until it is done. An action waits for three saves at most, so somebody who never stops typing does not put it off
for ever; what comes after stays in the page and its draft.

**A long wait says what it is for, and a second press is not a second wish.** After 0.8 seconds a toast says "Saving your
latest changes first…". The same action chosen again for the same page before it is done does nothing more, so two
presses of Duplicate make one copy.

**A failure that puts itself right does not stop the action.** A version saved elsewhere that merges, and one retry of a
save that failed in passing, are waited for first.

**If that save fails, the action does not happen, and a toast says so.** "Your latest changes to this page could not be
saved, so it was not archived. Save or discard them, then try again." The alternative, going on without the last words,
is the defect. The page already shows why the save failed, and its ways out. This also covers a page whose recovered
draft waits for a decision, and a save refused because the page is locked.

**Lock page is unchanged:** it waits for one save, then locks either way, as its design records.

**Leaving during the wait does not cancel the action.** The editor sends what is unsaved as it goes
(`DocumentAutosave.leave`), and the action waits for that save instead. What the action then does to the screen depends
on where the reader is by then: archiving takes them to the source only if the archived page is still the one on
screen, and Duplicate and Copy for Agent open their page only if they are still where they asked for it. Duplicate's
toast then links to the copy instead.

### A refused restore

Restoring a revision sends the revision the page was rendered over, so a save that lands after the page did (the
editor's own last one, sent as it closed, or another tab's) refuses it with `REVISION_CONFLICT`. The button then sent
the same stale revision for ever.

The page now refreshes itself on that refusal, says "This document has changed since you opened this page. The
comparison now shows its current version. Review it, then restore again.", and the button works again. It does not
restore by itself: what would be replaced is no longer what the reader looked at.

## Part 2: a save that stops

### Found

Three refusals left the writer looking at their unsaved text with no way on from that page:

- **The sign-in expired** (a session lasts seven days). The page said "Sign in required." and had no sign-in; Quick
  search said "Search is unavailable. Try the full search page."
- **The page was archived elsewhere.** "Load latest version" reloaded an address that is a 404 for an archived page.
- **The page was locked elsewhere.** The page said to unlock it, and had no button that does.

### Decision

**An expired sign-in says so, with the link.** "Your sign-in has expired. Sign in again in a new tab, then come back here
and try again." It is one sentence for every form that shows a request's refusal (`GovernanceError`) and for Quick
search. A new tab, because signing in here would take the page, and what is typed in it, away. A toast, which holds no
link, says to reload the page.

**The editor goes on by itself.** The text stays and more can be typed. When the reader comes back to the tab or the
window, the save is tried again; the message stays where it is until that save goes through, so a press on its link is not
lost. "Load latest version" is not offered:
signed out there is nothing to load, and the text would be lost for it.

**Locked or archived: one press puts it right and saves.** "Unlock and save" and "Restore and save" stand first, beside
"Retry save" and "Download my changes". Either is the same request the page's menu makes, so the server judges it the
same way; if it is refused, the reason is shown there and the text stays. If it is done and the save is then refused for
something else (a version saved elsewhere before the lock), the page says that it is unlocked or restored now and the
text is not saved. While the page is archived the editor takes no
more text, as it already did while locked. "Load latest version" becomes "Open archived page", which opens where
archived pages are shown, with Restore in its menu.

It does not unlock or restore without being asked: somebody locked or archived the page on purpose.

## Part 3: what is typed, pasted, dropped or imported

### A title is one line

The title field is a textarea so that a long title wraps, and it kept the line breaks of a pasted one; the list, the
tree and the tab then showed a title that is two lines. The API kept them too, with NUL and half of an emoji, which the
database stores as something else.

- **A line break in a title is read as one space**, with the blanks around it: in the field as it is pasted, with the
  caret after the same words, and in the API, for a title sent, a title in an uploaded file (and its `title` property,
  which names the page) and an agent's document.
- **A control character or half a surrogate pair is left out**, in the same places.
- Neither is refused. A wrapped `title:` in frontmatter is ordinary YAML, those uploads work today, and nobody can see a
  control character to take it out: an open page whose opening heading holds one could no longer be saved at all.
- Folder sync keeps its own title rule. Changing it would write a new revision of every synced document it touches.
- Titles saved before are left as they are, shown in the title field as one line, and put right by the next save of the
  page. An agent creating a document is still told of one whose stored title differs only in this.

### Images and files

Images are outside what a page can hold (`2026-11-15-editor-notion-parity-design.md`, no binary storage). That stays.
What was missing is the answer: a pasted picture did nothing, and a dropped file opened in the browser.

**Both are refused aloud, in the toast: "Images and files can't be added to a page. Only text is kept here."** It holds
for the whole page while it can be edited, not only for the editor's box, because a file dropped a little beside it is
the same mistake. A file beside text or HTML on the clipboard (cells copied from a spreadsheet, a picture copied from a
web page) is pasted as before, and dropped into a field as before. A drop that something on the page takes is left to it.

### Importing a folder

- **A new source with a name that is taken** made a second one without a word. The preview now says "You already have a
  source named “Handbook”. Applying this import makes a second one.", with "Update the existing source" when a folder
  feeds that one, else "Open the existing source". Case and outer spaces do not make another name. It is not refused:
  two folders may well be called `notes`.
- **A folder with no Markdown** made an empty source. Apply is off for a *new* source in that case, and the page says
  "This folder has no Markdown files, so there is nothing to import." with a link to choose another. A source that
  exists can still be emptied by its folder, behind the check that already asks for its name.

## Part 4: smaller corrections

- **After archiving the open page** the reader landed on the first page of the source, which had nothing to do with it.
  They now land on the page that takes its place in its folder, else the one before it there, else what stands nearest to
  that folder. The source's own page works it out from `?near=<document id>`, a navigation input looked up in the tree
  this reader may list anyway. Undo still leads back.
- **A cleared title** showed nothing where the heading was. It shows "Untitled", the name the breadcrumb and the tab
  already use then.
- **The changes between two versions** counted the line break that ends one text and not the other as a changed line, and
  said "1 lines". The break is not counted, and the words fit the number.
- **Full-width keys.** A Chinese keyboard types `／`, `【【` or `「「` on the keys of `/` and `[[`. They open the block list
  and the page list under the same rules. A pick replaces them, so what is saved is the block, or `[[Title]]`. Left
  alone they stay as typed: `「「` are also quotation marks, and `【【x】】` is not made a link. Inside a `[[` being
  written they are part of the title.
- **A phrase in quotation marks** (`"rolling update"`, `“…”`) found nothing, since the marks were part of the words
  looked for. What stands between them is one term, also where the source wraps the line between its words. Marks that
  hold no phrase of their own (`5" pipe`) are still text. Amends the Phase 4 query rules.
- **Create, Back, Create again** on a slow connection left an empty note beside the one opened. The second Create waits
  for the note the first one asked for, when it is for the same place, still on its way, and was asked for no more than
  ten seconds before. One already made may have been archived, moved or written in, so then another is made.
- **Sharing with specific people** puts the caret in the field for people once that choice is pressed. From the arrow
  keys the choice is still being made, so the focus stays on it.
- **A page of thousands of headings** (3000 in 206 KB) took about ten seconds to open and 157 ms a key. Two causes,
  both growing with the square of the page. One style ended in `~ *`, so the browser went back over every sibling before
  every element; it asks for the column first now. And each heading had a decoration for its anchor, beside the other
  anchor Milkdown kept in the node; the node holds the reader's anchor now, and nothing else does. The same page opens
  in about five seconds and takes about 45 ms a key. What is left grows with the page, and is mostly styles. Callouts
  and inline tags are still decorations, built again at each key as before; no page was found to be slow for them.

## Testing

Every item starts from a test that fails. Part 1:

- Unit: the request reaches only the named document's editor, and a failed save fails it; a save sent on leaving
  settles it; Duplicate and Archive send nothing until it settles, and nothing at all when it fails; the same for
  Download and Copy for Agent through the action runner; each chosen twice happens once; a word being composed is
  waited for, endless typing is not; the restore's second press carries the refreshed revision.
- Browser, on the rendered editor: type, then at once Duplicate, Download, Archive and Copy for Agent with the save held
  back; a refused save stops each; a restore refused by a later save succeeds on the second press.

Part 2:

- Unit: the sentence and its link, and in a toast; Quick search's answer to a 401; the open page with a save refused by
  each of the three: what it says, what it sends, and that a refused restore keeps the text.
- Browser: each of the three on the rendered editor, ending with the text on the server.

Part 3:

- Unit: what is read as one line, what is left out, the caret after a paste; which pastes and drops are refused and which
  are left alone; the preview's two messages and when Apply is off; the lookup by name, and that a failed one says nothing.
- Browser: a title pasted over lines, a picture pasted and a file dropped on the rendered editor, words pasted beside a
  picture, a second import of the same name, a folder without Markdown.

Part 4:

- Unit: the nearest page in every position; the search terms; both lists opened by full-width keys on the rendered
  editor, and the links a saved document then holds; the counted changes; one request for two Creates; where the focus
  is; heading anchors after 200 random edits, and that a key builds no decoration for them; no style that ends in `~ *`.
- Integration: a phrase wrapped over lines, and a quoted title ranked first.
- Browser: each of them on the built app, except the counted changes. The times above were taken by hand.
