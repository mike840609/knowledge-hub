# Gaps in everyday operations

| | |
|---|---|
| Date | 2026-12-27 |
| Status | Part 1 implemented; parts 2–4 planned |
| Amends | `2026-12-05-page-lock-design.md` ("Locking your own open editor": the same request now serves four more actions) |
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
documents the reader did not open; it stays deferred (`2026-09-29-personal-daily-driver-design.md`) until it has a design.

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

## Testing

Every item starts from a test that fails. Part 1:

- Unit: the request reaches only the named document's editor, and a failed save fails it; a save sent on leaving
  settles it; Duplicate and Archive send nothing until it settles, and nothing at all when it fails; the same for
  Download and Copy for Agent through the action runner; each chosen twice happens once; a word being composed is
  waited for, endless typing is not; the restore's second press carries the refreshed revision.
- Browser, on the rendered editor: type, then at once Duplicate, Download, Archive and Copy for Agent with the save held
  back; a refused save stops each; a restore refused by a later save succeeds on the second press.
