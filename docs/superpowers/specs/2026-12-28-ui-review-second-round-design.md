# Second round of the UI review: five places that hide or misplace what matters

| Item | Content |
| --- | --- |
| Date | 2026-12-28 |
| Type | Design specification |
| Why | The review of every page (`2026-12-27-ui-review-fixes-design.md`) also listed findings of second rank. These are the five its reader chose to begin with. |
| Amends | Phase 4 search (`2026-09-16`) §6.5 on the total; Insights unread (`2026-10-08`) §2.1; share comment notify (`2026-10-13`) and folder share links (`2026-10-29`) on where Shares draws "N new"; folder sync first wave (`2026-10-03`) on the run page |

## 1. Resolve can be taken back

Resolving a discussion removes its card from the list at once, because the list starts on Open. A
slip had no way back but the Resolved filter. The owner now gets the toast archiving has: "Comment
resolved." with **Undo**, which reopens the discussion and selects it. Reopening gets no toast: its card stays.

## 2. A sync result lists what changed

The run page listed every recorded row by path, and an unchanged file with a warning is recorded. On a
folder of 51 files the first page was 45 of those, and two archived documents were on the second.

- The page lists changed files only, by path, 50 at a time.
- Unchanged files with warnings are counted in one line under the list, **Show unchanged files**
  (`?unchanged=1`) lists them, and there they have no **View changes**: nothing changed.
- A run whose rows are all unchanged says "No files changed." above that line.

## 3. Updates can be cleared

- **The first import of a folder is not news.** The run that created the Source (`based_on_version = 0`)
  leaves nothing unread. A later change to the same document does.
- **Mark all read** clears every folder's updates up to the newest one the page showed, so what
  arrives meanwhile stays unread. It is offered while the page lists something unread and no folder is chosen.
- It is not reading. The moment is one personal item, `prefs:updates-read`, and touches neither
  `document_read_progress` nor `document_read_activity`: Insights' "viewed" and the reading days do not move.
- Unread has still one meaning. Updates and Insights (`counts.unread` and its list) apply both rules.
- Each run is a native disclosure, open unless it is the first import. A count of 0 is not written.

## 4. "N new" stands on the link the comments came through

Every event records its link (`origin_share_link_id`), yet only folder and Source links were counted by
it; a document's comments were counted together and drawn on whichever of its links was listed first. Counts are now
per link for all three kinds. A link that is not on the page (revoked, filtered out) draws no badge
elsewhere: the Inbox still has those comments.

## 5. Search says what it found

- **Excerpts are prose.** A callout's marker (`[!WARNING]`) and the tags the reader itself builds
  (`<details>`, `<summary>`, `<br>` and the bare tags) are dropped, any other `<…>` is text and
  stays. A `mermaid` block is dropped unless the search matches in it: then it is why the page is listed.
- **A total and a place.** "Showing 1–20 of 47 results · Page 1 of 3". The total is counted in the
  statement that finds the page, under the same authorization, and is not sent to the palette or agents.
- **Ready to type.** `/search` with nothing asked opens with the cursor in its field.

## Verification

Each rule has a test that failed first: unit for wording, excerpts and the undo; integration for the
counts, unread and paging; browser for the cursor, Mark all read and the badge.
