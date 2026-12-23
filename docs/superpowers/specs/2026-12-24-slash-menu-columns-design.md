# The `/` list in columns

Date: 2026-12-24. Status: approved in conversation. The user asked for the `/`
list to open all at once and be navigable to the right, "using the space". They
chose columns for the unfiltered list only, with one-line rows and the
description in a footer. A review of the first build then changed three things:

- columns only for a `/` alone on its line (decision 1);
- the single list's own order, wrapped (decisions 2 and 3);
- where the list goes when neither side of the caret has room (decision 7).

Amends the `/` list paragraphs of `frontend-design-language.md` ("Block
controls and the `/` list"). Ranking, groups, aliases and Recent are unchanged
(`2026-11-17-editor-notion-gaps-design.md`,
`2026-11-21-list-commands-and-turn-into-design.md`).

## Why

Measured on `main` (`slash-commands.ts`, `globals.css`):

- The list is 18rem (288px) wide and at most `min(24rem, 60vh)` (384px) tall.
- With nothing typed after `/` it holds 25 rows, plus up to 4 Recent ones, in 5
  or 6 groups.
- A row is two lines (12px padding, an 18px label, a 16px description): 46px. A
  group heading is 28px. That makes the content 1300–1500px tall, of which a
  quarter is in sight.
- From the top, Diagram is 17 presses of ArrowDown away.
- The space beside the list is empty.

Typing a query remains the fast path; this is for browsing.

## Decisions

1. **When.** The list is laid out in columns only when all of these hold:
   - nothing follows the `/`: the caret is right after it. A `/` followed by
     spaces is a query that trims to nothing; it gets the single column, where
     ArrowLeft moves back over the spaces;
   - the `/` is alone on its line (a top-level line, or a list item's first
     line), not mid-line after words;
   - the viewport is at least 48rem wide, and the pointer is fine
     (`matchMedia("(min-width: 48rem) and (pointer: fine)")`).

   Otherwise it is the single-column ranked list it is today. Once a character
   is typed, the first row is what Enter picks and rank reads from top to bottom.
   Where `matchMedia` does not exist, the list is a single column.

   Why each condition:
   - Mid-line, the words around the caret are what ArrowLeft and ArrowRight are
     for (decision 4). A 40rem panel would also stand in the middle of a
     sentence.
   - A one-line row is 30px, under the 40px a coarse pointer is given (contract
     §18), so a touch tablet keeps the two-line rows. This is the builder's
     call, made after the conversation.
2. **The single list, wrapped.** The columns are the single list cut at group
   boundaries, in its own order:
   - column 1 holds Recent, Basic blocks and Lists;
   - column 2 holds Blocks;
   - column 3 holds Links and Actions.

   Each group keeps its heading and is never split between columns.

   Of the cuts that keep the order, this one gives the shortest tallest column.
   The first build grouped Lists with Links and Actions, which changed the
   order; the review restored it.
3. **Order.** Keyboard and reading order are the single column's, so a
   habit such as "`/`, then ArrowDown five times" works in both layouts.
   - ArrowDown from the last row of a column goes to the first row of the next,
     and the ends still wrap.
   - On arrival the row in force is the first one: the first Recent, else Text.
4. **ArrowLeft and ArrowRight** move to the row in the neighbouring column
   nearest the same height:
   - A group heading counts as one row (28px against a 30px row).
   - A tie goes to the upper row.
   - The last column wraps to the first, as ArrowDown wraps.

   This applies in columns only; in the single column, ArrowLeft and ArrowRight
   stay the editor's. In columns the `/` is alone on its line with the caret
   right after it, so ArrowLeft would only step back over the `/` and close the
   list. Taking the key costs no editing. Escape still closes the list, and
   Shift, Ctrl, Alt or Meta with an arrow is still the editor's.
5. **One-line rows.** In columns a row is its glyph, its label and its key hint.
   - The description stays in the row as screen-reader text (`sr-only`), so an
     option's accessible name is the same in both layouts.
   - A footer line under the columns (`aria-hidden`) shows the description of
     the row the pointer last moved onto, until an arrow key moves the row in
     force. After that it shows the row in force, until the pointer moves onto
     a row or leaves the list. Drawing the rows again on an unrelated change
     keeps what it shows.
   - A row is pointed at only by a pointer that moved. Every key draws the rows
     again, and Chrome sends `mouseenter` to a row drawn under a still pointer;
     taken as pointing, it would hand the footer back to that row after every
     key.
   - The footer is its own row under the columns, not part of what scrolls, so
     it never covers the row in force.
6. **Size.** The columns are equal, each as wide as the widest row needs
   (`width: max-content` with `1fr` columns, a 4px gap, rows padded `px-2`), so
   no label is ever cut.
   - Key hints differ by platform: "Turn into heading 1" sits beside `⌘⌥1` on
     macOS (about 38rem in all) and beside `Ctrl+Alt+1` elsewhere (about
     45rem). 48rem leaves room for the wider case.
   - The footer takes no part in the width (`contain: inline-size`), so the
     list does not change width as it follows the pointer.
   - The list is at most 31rem tall. The tallest column is column 1: with four
     Recent rows that is 12 rows and 3 headings, about 444px, and the whole list
     is about 485px. Without Recent it is Blocks, and the list is about 370px.
     It scrolls only where decision 7 cuts it. There is no `vh` cap:
     `placeList` already fits the list to a short viewport, and a cap would
     make it scroll where it fits.
   - The surface is as today: the `lg` radius, a border, the `popover`
     elevation, the row in force in `kh-bg-selected`. No token is added.

   A fixed 45rem was first written here; at that width the `Ctrl+Alt+1` rows
   would have been cut. Sizing to the content is the builder's call, made after
   the conversation.
7. **Where it goes** (`placeList`, both layouts).
   - Under the caret when it fits there, else above it, as before. Either way
     the list is 4px from the caret and at least 8px from the viewport's edge.
   - Where it fits neither, it goes on the side with more room and is cut to
     fit that room. The columns, or the single list, then scroll; the footer
     stays in sight under the columns. The list never covers the line being
     typed.
   - A caret scrolled out of sight leaves the list on screen, at the nearer
     edge, since it still takes the keys. Before, it stayed at the top edge or
     went off the bottom.
   - The list's own size is measured when its rows or the window change, and
     only placed again on a scroll. Its own scrolling places nothing. A scroll
     costs one layout read, as before.
   - What scrolls (the columns, else the list) is drawn again on every change
     and keeps its scroll position, as the single list did before columns. Only
     a row out of sight is scrolled to.

   Before, the list was moved to the top of the viewport, over the caret's
   line. The taller column layout made that common on laptop screens: at about
   800px of viewport, a band about 80px tall in the middle of the screen, where
   for the 384px list it was about 2px. The list is placed again on scroll and
   resize, as before.

## Known costs

- **The list narrows on the first character.** Typing `/h2` quickly shows the
  columns for a moment and then the single column. Columns only for the
  unfiltered list is the approved rule, and the ways around the change are
  worse: delaying the list hides it from someone who stops to browse, and
  columns for a ranked result lose "the first row is what Enter picks".
- **ArrowLeft and ArrowRight cannot be discovered from the list.** The columns
  suggest them, but nothing announces them. They add a way to move and take
  none away: ArrowDown and ArrowUp still reach every row.

## Non-goals

- Columns for a filtered list, or for the `[[`, `@`, emoji and block-search
  lists.
- Laying an open list out again when the window is resized across 48rem: the
  next keystroke does. Its place is updated on resize.
- Any change to ranking, groups, aliases, Recent, or what a pick does.

## Tests

- `tests/unit/editor-slash-commands.test.ts`, with `matchMedia` stubbed:
  - the columns and their groups, and that their order is the single column's;
  - ArrowDown into the next column, and wrapping at the ends;
  - ArrowLeft and ArrowRight targets, including the wrap, a tie, and a shorter
    column;
  - Enter picks what ArrowRight chose, and a modified arrow is the editor's;
  - options keep their text, and the footer follows the row in force and the
    pointer;
  - Recent heads column 1;
  - a query, a mid-line `/`, or a narrow viewport or coarse pointer gives the
    single column, where ArrowLeft and ArrowRight are the editor's;
  - a list item's own `/` line gets columns;
  - `placeList`: under, above, the exact fits with 8px to spare and one pixel
    more cut, the roomier side cut to fit and clear of the caret's line, a caret
    scrolled out of sight, and never a negative height;
  - the footer keeps the row the pointer is on through a redraw, and follows
    the row in force after a key, even when the rows are drawn again under a
    still pointer (`mouseenter`, or a move event at the same place);
  - spaces after the `/` give the single column.

  The existing tests run without `matchMedia`, so they keep holding the
  single-column list.
- `tests/e2e/zz-editor-blocks.spec.ts`:
  - At 1440×900 the unfiltered list shows every row without scrolling, in three
    columns side by side, with no label cut short.
  - In a window made 48px too short for the list below the `/` line (worked
    out from where the line and the list are, so fonts and page chrome cannot
    make the list fit), the list is clear of the line and inside the viewport,
    and only its columns scroll, with the footer in sight. Diagram, the last row of
    the tallest column, is scrolled to by the keys. It is in sight above the
    footer and stays there. ArrowUp to the row above, already in sight, leaves
    the columns where they were. Back at 900px nothing scrolls.
  - With the pointer resting on a row, an arrow key moves the footer to the row
    in force, and it stays there.
  - The side arrows and ArrowDown pick a block, and the pick is saved as
    Markdown.
  - A mid-line `/` gives the single column, and ArrowLeft goes back into the
    words.
  - At 700px wide (under 48rem) a `/` alone on its line gives the single
    column.
