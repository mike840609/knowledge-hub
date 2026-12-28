# UI review fixes

Eleven corrections found by walking every page in a browser, on a desktop, a laptop and a phone. Amends:

- `frontend-design-language.md` §10, §15 and §18, as each section below says.
- `2026-10-12-owner-comments-rail-design.md`: when the rail opens on arrival, and what a narrow pane does to an open one.
- `2026-12-10-home-path-and-tree-star-design.md`, decision 2: the star of a tree row.
- `2026-10-28-retrieval-first-shell-design.md`: the sidebar's one width.
- `2026-11-03-named-recipient-share-design.md`, `2026-10-29-folder-share-link-design.md` §4, `2026-11-05-source-share-link-design.md` and
  `2026-10-09-shared-personal-document-inline-review-design.md`: where "Open in Knowledge Hub" leads.
- `2026-10-13-review-anchors-and-owner-threads-design.md` §3a: a callout's first paragraph, in the editor.
- `2026-12-26-compact-urls-design.md`: an archived document's own address.
- `2026-11-25-reader-chrome-polish-design.md`: how a table's words wrap.
- `2026-10-13-reader-mermaid-design.md`: which diagrams can be enlarged.

## 1. A page that is on its way says so

After a click the sidebar moved at once and the page did not: on a slow server (a database waking up takes about 30
seconds, `docs/operations/vercel-layerbase.md`) nothing said that the click had been heard.

- A navigation that has taken **300 ms** draws a 2px line along the top of the window and says "Loading page…" to a
  screen reader. Both go when the page, or its loading skeleton, is on screen. A faster navigation shows nothing.
- It covers links, `router.push` and `replace`, Back and Forward, on every page. A background refresh is not a navigation.
- The router tells it (`onRouterTransitionStart` in `src/instrumentation-client.ts`), and it is an optimistic update in the
  navigation's own transition, so it ends exactly when the navigation commits, also when the address does not change.
- The words are in an `aria-live` region and not a `role="status"`: the toasts are the page's one status.

**No loading skeleton for the list pages.** The review proposed both. The contract measured what a skeleton costs (383 ms
with one, 141 ms without) and why there is no middle setting; the line covers every page and costs a fast page nothing.

## 2. A document with comments does not move while it opens

The rail opened after the comments had loaded: the title went 332 → 444 → 327px, the text fell 44px, and the layout shift
was 0.31 (0.1 is the limit for "good"). Two causes.

- **It is decided before the first paint.** The page's own read says which discussions await the owner, or that `?thread=` names
  one; the rail's place is there from the first frame and its cards arrive into it. What the owner has closed
  (`localStorage`) is known only to the browser, so the pre-paint script in the root layout settles that part. The page streams
  in and may be shown a moment after its load event, so the script waits for the text to be shown and not for that event.
  When the read fails the rail opens after the comments load, as before.
- **Back and Forward show the page as it was first answered.** What the comments said once they had loaded is remembered with
  that answer, so the rail does not open again for one the owner has answered since.
- **Opening it by hand does not swing the column.** Between 60rem and 88rem the outline's 224px slot went when the rail
  opened. The column's margin is a share of the room beside that slot, so its slide started 112px too far right. The slot
  now stays where it is, unseen, with the rail drawn over it: both ends of the slide are a share of the same room.
- **The margin for the marks** (40px at the end of the text) is there from the first frame too, when the server knows that a
  passage has one. Made as the discussions arrived, it wrapped the text a second time.

## 3. A document's name gets the sidebar's width

Every row kept 28px free for a star that is seen only on hover, and the sidebar had one width. Two weekly notes read
"Weekly platform sy…" both.

- **The star floats over the end of the name**, with the other row actions, as they already did. On touch the row keeps
  its `…` alone; adding to favorites is in that menu.
- **The sidebar can be dragged wider**, from 240 to 480px and never more than half the window. The edge is a `separator`:
  drag it, or focus it and use ← → (16px), Home and End; a double click or Enter gives back 272px. The width is this browser's
  (`localStorage`) and is there from the first paint. The Menu drawer and the collapsed rail keep their widths.

## 4. The document tree is one Tab stop

44 rows had 141 stops. The contract already named the tree as its one roving exception; only the rows themselves followed it.

- The link, star, preview and menu of a row can be reached by Tab only while that row is the active one.
- When the active row is not shown any more (its folder was closed, a filter, an archive), the row of the open document takes
  its place, else the first row: the tree always has a way in.

## 5. Open on a shared page keeps the document

"Open in Knowledge Hub" sent everybody without access to the document to their own Home, and what they were reading was gone.

- They now go to the Hub's own reader of that link, `/shares/<token>`, with the document and the discussion they were on.
  That page was made for named recipients and already judges a `LINK` as `/s/<token>` does; it grants nothing more.
- An empty folder opens there too, and says that it is empty.
- The reader offers **Save** for a `LINK`, as the public page does.
- There the page is a pane beside the sidebar and not the window, so its own width says whether the outline fits beside the
  text. The measures are the public page's: 82rem, 88rem with the comments open, and 98rem and 103.75rem beside a folder's
  tree. Named shares had the window's: at 1440px the sidebar cut the outline off, and at 1600px it lay over the folder's tree.
  The outline also follows that pane as it scrolls, and opening the comments leaves what is being read where it is.
- A folder's tree stays there while the text scrolls, as on the public page. It went with the text: out of sight on a desktop,
  and on a phone its button opened it back at the top. A box of no height, sticky at the pane's top, holds it now.
- Whoever may open the document itself still goes to it.

## 6. A callout's first paragraph takes comments in the editor

The editor keeps `[!WARNING]` in the paragraph and hides it. The proof that a rendered block is the stored one counted
those hidden words, so the paragraph had no path: no Comment, and no mark on what others had said about it. The proof leaves the
marker out, as it leaves out everything else the page does not show.

## 7. An archived document opens at its own address

`/d/<code>` of a document its owner had archived answered "does not exist". It now goes to the same page with
`includeArchived=true`, before anything is streamed. Everybody else still gets the 404.

- The page says "This document is archived." on a line of its own above the title, with **Restore** beside it. That line
  takes the place of the "Archived" badge under the title, for everybody who reads an archived page.
- When it is the document's Source that was archived the line says so, and leads to that Source: restoring the document
  would change nothing.
- The scoped address (`/w/…/knowledge/…`) does the same. An old one therefore takes two steps, to the short address and
  from there to the archived page.
- Turning **Show archived** off while an archived document is open goes on to what stands beside it, as archiving it does,
  or Home when its whole Source is archived. Its own address without the flag would only lead back to the one with it.

## 8. The side peek is not covered by the comments

Opening a peek halves the pane, and an open rail became a drawer over both documents.

- **An open rail never turns into a drawer by itself.** Where there is no room for it (a peek, Details, a narrower window) it
  steps aside, and it is back when there is. What is being written goes with it, from the rail to the drawer and back: a
  comment, a reply, an edit. What a reload keeps is unchanged, and a comment's words go with its passage: once it is posted or
  given up, they are not there for the next one.
- While it is aside, **Comments** opens the drawer, on purpose.

## 9. A table keeps its words whole

In a wide column a cell broke anywhere, so "Refresh" ended as "Refres/h" beside a column with room to spare.

- A cell now breaks inside a word only when nothing else can give way, at every width: the longest word decides the
  column, and the table scrolls sideways where the words do not fit.
- A web address written out is the exception and breaks anywhere, at every width, or one link would make the table as wide
  as itself. It is a link whose text is its address: `https://…`, `http://…` or `www.…`, and no spaces.
- On paper nothing scrolls, so there a cell breaks anywhere, as it did.

## 10. A diagram wider than its column can be enlarged

A flowchart of five boxes was cut at the column's edge without a sign. **Expand diagram** was offered by how much work a
diagram was to lay out, not by whether it fitted.

- It is offered for both reasons, and once it is offered on a page it stays: a window made wider does not close what the
  reader has just enlarged.
- The frame can be scrolled with the keyboard while there is something to scroll to: it is then a named region and a Tab stop.

## 11. On a phone

- **Fields** have 16px text and are 40px high where the pointer is coarse. Under 16px, Safari on an iPhone zooms the page
  when a field is focused; and a field was 32px beside a button of 40px. A field of several lines keeps the height it had.
- **The document's header** keeps Share, Comments and `…`. Markdown source and Details are in that menu below `sm`, and only
  there; in focus mode, which has no menu, they stay in the header.
- **Open menu** carries a dot while the Inbox has something unread, and says so in its name.

## Not changed

The other findings of the review (31 of middling and 41 of low weight) are not part of this change.
