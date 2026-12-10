# Toggle heading

Notion's `/toggle heading`: a heading whose content folds under it. The editor
already has a toggle *list* — a `<details>` with a `<summary>` of text (and,
since `2026-12-08-toggle-title-link-paste-design.md`, a link)
(`details-node.ts`, `2026-10-12-reader-html-subset-design.md`, editor
Notion-parity spec decision 17). This spec adds the second kind of toggle: one
whose title is a heading of level 1, 2 or 3, with the blocks below it as its
body. Nothing is stored but Markdown; no field, table or column is added.

## Decisions

1. **The Markdown is a `<details>` whose `<summary>` holds one Markdown
   heading.** The editor writes:

   ```markdown
   <details open>
   <summary>

   ## Setup [[Install guide]]

   </summary>

   Body, in any Markdown.

   </details>
   ```

   `<details>` without `open` when it is closed, as a toggle list is written.
   The heading between `<summary>` and `</summary>` is an ordinary Markdown
   heading, separated by blank lines, so:

   - it parses as a `heading` node wherever Markdown is parsed: the outline,
     the heading anchors (`collectHeadings` is the one place slugs are given),
     **Copy link to heading**, the review projection and the link extractor see
     it as they see any heading, with no change to any of them;
   - its text is Markdown, so a wikilink, a mark or inline code in it is kept
     as written, and the link index records the wikilink (the toggle list's
     summary cannot do that; since `2026-12-08-toggle-title-link-paste-design.md`
     it holds text and the `link` mark only, and `[[…]]` in it is still text);
   - GitHub draws it the same way: a heading on the disclosure's line.

   Weighed and not taken:

   - `<summary><h2>Title</h2></summary>`: the heading would be HTML, so the
     outline, anchors and link index would not see it, and its text could hold
     no Markdown (and so no wikilink).
   - A heading as the first block of a `<details>` with no `<summary>`: no new
     tag, but it changes what an existing document means — a `<details>` without
     a summary today reads as "Details" with the heading in its body — and it is
     hidden when closed in every other Markdown viewer.
   - A level marker in the summary's text (`<summary>## Title</summary>`):
     neither Markdown nor HTML reads it as a heading anywhere else.

2. **What is recognised is exact.** In the reader and the editor alike
   (`remark-html-subset.ts`, the one recogniser both use), a toggle heading is,
   among the children of one block parent:

   - an opening `<details>` or `<details open>` followed by `<summary>` — on its
     next line, on the same line (`<details><summary>`), or as the next block — with nothing else in it;
   - then exactly one heading, of depth 1, 2 or 3;
   - then `</summary>` as a block of its own;
   - then the body, then `</details>` as for any `<details>`.

   Anything else is not a toggle heading and stays the text it was written as,
   as today: two blocks between `<summary>` and `</summary>`, a paragraph there,
   a heading of depth 4–6, an attribute or a space inside any of the three tags,
   text after `<summary>` on its line, a missing `</summary>` or `</details>`.
   An opening that fails is decided before pairing, so it never takes the
   `</details>` of a toggle around it. The levels are Notion's: Turn into and
   the `/` list offer only 1–3, so a deeper one has no editor state to keep.

3. **The reader draws it as a disclosure whose title is the heading.** The
   elements are the subset's own, made by the plugin: `details` (`open` or no
   attribute), `summary` holding the heading's `h1`–`h3` (with its anchor `id`,
   as every heading has), and the body's `div`. The summary is the native
   control: focusable, toggled by Enter and Space, announced as a disclosure,
   found by in-page search. The chevron hangs in the summary's 20px left
   padding, centred on the heading's first line; the summary takes the heading's
   type scale so the chevron's line is the heading's; the heading keeps its
   weight, and its own margins go to the disclosure (24px above an H1 or H2,
   16px above an H3, as the prose gives a heading; 20px above an H3 since
   `2026-12-10-reader-typography-notion-design.md` §3). The body is indented on the
   2px `border` line, as a toggle list's is. No token is added; the design
   language §8 "HTML in a document" lists the variant.

   Outline: a toggle heading is listed like any heading. Choosing an entry
   whose heading is inside a closed disclosure's body opens that disclosure
   (`openAncestorDetails`); a toggle heading's own disclosure is not opened by
   reaching its title, which is visible while closed.

4. **The editor holds it as a `details` whose first child is a
   `details_heading`.** `details_heading` is a summary that holds exactly one
   `heading` node (`content: "heading"`), drawn as `<summary>` around the
   heading's own `<h1>`–`<h3>`. The title is therefore a real heading node: the
   reader hints give it the anchor the reader gives it, the review paths find
   its `H2` where the projection has its heading, and a wikilink in it is a
   `wiki_link` node, written back as it was read (CLAUDE.md, "The rendered
   editor must write a wikilink back as it read it"). A transaction that would
   leave a toggle heading's title at level 4–6 (Milkdown's `Mod-Alt-4`, `####␣`)
   is refused, so the editor never holds a state decision 2 would not read
   back.

5. **It behaves as the toggle list does, title for title.** The chevron's 20px
   flips it (one undo step, saved open state); a click on the heading's words
   edits them; Enter in the title opens the toggle and moves to the first line
   of the body; Alt+Enter, and `Mod-Enter` in the title, open and close it;
   Backspace at the start of the title, or of the body's first block, and
   forward Delete at the end of the title dissolve it — keeping the heading as a
   heading (where the toggle list keeps its summary as a paragraph), then the
   body's blocks. An empty title shows the placeholder `Toggle heading`.

6. **The `/` list offers Toggle heading 1, 2 and 3** in the Blocks group beside
   Toggle, with the toggle glyph (List collapse) and the hint "Collapsible
   heading". They match `/toggle`, `/toggle heading`, the words "fold 折疊 標題",
   and the aliases `th1`, `th2`, `th3`. ("collapsible" stays Toggle's word only,
   so `/co` keeps its two rows. `/ol` also lists the three, through "fold", beside Numbered list and Toggle.) `/toggle` alone still puts Toggle
   first: its alias is exact. Chosen, the new toggle
   heading is open, its body one empty paragraph, and the caret is in its empty
   title — as a toggle made from `/` puts the caret in its summary. In a list
   item it behaves as Toggle does (a block Turn into does not make from an
   item).

7. **Turn into reaches it.** Turn into (the grip menu, the selection toolbar's
   and the `/` list's turning of a line) gains Toggle heading 1, 2 and 3, after
   Toggle. A paragraph or a heading becomes a toggle heading of that level with
   its inline content kept whole — a wikilink stays a link, which is why,
   unlike Toggle, it is offered whatever the line holds. A toggle heading turns
   into another level of toggle heading, keeping its body. Nothing else turns
   into or out of one: as for a toggle list, no single block can keep both a
   title and a body (block-actions `canTurnInto`). The block menu of a toggle
   heading offers **Copy link to heading**, copying its anchor.

## Deviations, recorded

- `2026-10-12-reader-html-subset-design.md`, "Not in this change", says
  "Markdown or tags inside a `<summary>`". This spec admits exactly one
  Markdown heading there, written as blocks (decision 2); tags inside a
  summary, and any other Markdown there, remain text. The subset still emits
  only `details`, `summary` and `div` for it, plus the heading the Markdown
  already was; no attribute but `open` is read from the author's tags.
- The toggle list's rule that a summary holds no heading and no `wiki_link`
  (Notion-gaps decision 5) is unchanged; a toggle heading's title is not a
  summary of that kind. Since `2026-12-08-toggle-title-link-paste-design.md` a
  toggle list's summary holds text and the `link` mark only.

## Follow-up fixes

Three gaps in decision 4's level guard and in the schema's refill, found after
the first change, one in pasting a toggle (4), and one in undoing a paste (5). No Markdown changes; each keeps decision 4's rule that the
editor never holds a title of level 4–6.

1. **Pasted HTML whose summary starts with an `<h4>`–`<h6>`.** The editor read
   a `<summary>` as a toggle heading's whenever an `<h1>`–`<h3>` was among its
   children, so `<summary><h5>a</h5><h2>b</h2></summary>` made a level-5 title,
   the guard refused the transaction, and the whole paste was dropped. Now the
   summary is a toggle heading's only when its *first element* is the
   `<h1>`–`<h3>`. Otherwise it is read as a toggle list's: its headings do not
   fit a summary (text and the `link` mark only, since
   `2026-12-08-toggle-title-link-paste-design.md`), so they go to the body, and
   nothing is lost.
2. **Typing `#…␣` at the start of a title.** Milkdown's heading input rule adds
   the typed hashes to the heading's level. Where that leaves 1–3 (`# ` in an
   H2 makes it an H3) it still applies. Where it would not (`## `, `### ` in an
   H2), the guard refused the change, but the rule had already taken the space,
   leaving `###Title`. Now the editor types the space as text, before the input
   rules run, so the title reads `### Title` at its level.
3. **Deleting from outside into the title.** A selection from a paragraph above
   into the title (`pa|ra` … `Ti|tle`) and Backspace took the title away, and
   ProseMirror refilled the required title with the first alternative in
   `details.content`, an empty toggle-list summary, so the toggle heading
   became a toggle list. Now an appended transaction puts the heading back at
   its level (empty, as the deleted text left it, showing the placeholder) and
   keeps whatever text the refill held. The words before and after the
   selection join as they do for any two blocks (`patle`). It is one undo step
   with the delete. Swapping the order of the alternatives was weighed and not
   taken: every refill of a toggle list would then make a level-1 toggle
   heading.
4. **Pasting a toggle as HTML into a non-empty paragraph.** Found in review;
   on `main` for toggle lists and toggle headings alike. ProseMirror opens
   clipboard HTML from outside the editor as deep as it goes: through the
   `<details>` into its `<summary>`, and into the last paragraph of its body.
   Pasted into a paragraph with text in it, the title's text ran into that
   paragraph, which left an open toggle without the title its content needs,
   and ProseMirror threw (`Called contentMatchAt on a node with invalid
   content`): the paste was dropped. The editor's own copy of a selection from
   a title into a body did the same. Now the pasted slice is closed at a toggle
   that holds its title, on each side, as ProseMirror closes one at an
   isolating node (`transformPasted`). A toggle copied *without* its title (text
   copied from inside a body) is only the copy's context, and stays open, so
   that text still pastes as text. Rulings:
   - At the end of a non-empty paragraph the toggle lands as a block after it;
     at its start, before it; in the middle, the paragraph splits around it.
     Nothing is split into the toggle and no text is lost. In an empty
     paragraph it takes the paragraph's place. Running the title into the
     paragraph (ProseMirror's usual open paste) was not taken: the toggle would
     lose its title, which is the bug.
   - In a toggle's own title, a pasted toggle cannot stay in the title, and
     ProseMirror would split the toggle around it, leaving the body under a new
     toggle with no title. It goes to the top of that toggle's body instead,
     and the toggle opens, as Enter in a title goes to the body. Only a paste
     that has a toggle among its blocks takes this path; text alone pastes as
     before. A paste that starts with open text (`<p>Tail</p>` then a toggle)
     keeps that text in the title, at the caret, and the blocks after it go to
     the top of the body, so the toggle is no longer split into a titled half
     and a titleless one. The first block need not be a paragraph: ProseMirror
     fits a leading heading, list or quote to the title as something that is
     not a textblock (and the toggle was split again, leaving a second toggle
     with an empty title), so the first *textblock* of the paste's open start,
     whichever block holds it, is the title's text, and what is left of those
     blocks (a list without its first item's paragraph, a table, a second
     heading) goes to the top of the body, ahead of the toggle. The title keeps
     the text's marks where it can hold them (a toggle heading's) and a
     wikilink as its `wiki_link` node, so the link index keeps the edge. A
     toggle list's title is `text*`: it can hold neither a mark nor the node,
     and `[[…]]` written as text in `<summary>` is no edge. So a first block
     with a wikilink goes to the body whole, as a paragraph, and the title is
     left as it was (a first block without one is written to the title as
     plain text). The title is one line: a line break (a hard break, or a
     newline in a code block's text) is a space, since a newline in a toggle
     list's `<summary>` reads back as nothing and in a table cell is written as
     `&#xA;`. What is left of the blocks that held the first textblock is
     fitted to the schema, level by level: a list item left with a nested list
     and no paragraph (`paragraph block*`) is not an item, so what it held goes
     on as blocks in its place (the nested list after the title's text, then the
     list's next items), as does a toggle left with no title or a table with no
     header row. Otherwise the document would be invalid (`doc.check()` throws)
     and the Markdown written from it (`- - b`) would not read back as it was.
     What the body then cannot hold (a stray table row, a title) is lifted out
     of what holds it, a textblock as a paragraph of its text, any other node as
     the blocks it held; a toggle among them stays one. The paste never leaves a
     toggle with an empty title. If deleting the selection takes the toggle with
     it (the selection started at the title's start and reached past the
     toggle), there is no title to write at, and the paste is ProseMirror's own
     (see "Out of scope" for what that leaves). *Amended 2026-12-08:
     superseded by `2026-12-08-toggle-title-block-paste-design.md`: a selection
     that reaches the toggle's end or past it is replaced at the toggle's block
     boundary (its decision 6), and one that ends inside the body keeps the
     toggle (its decision 2b); neither is ProseMirror's own paste.*
   - A paste with no toggle is none of this: it goes the way it does on `main`
     (ProseMirror's own paste, and `markdownPaste` for plain text), whatever
     it holds and wherever it lands. A paste that holds a toggle takes the path
     above only for the part after the title's text; a paste open through a
     block with no text to take (`<ul><li></li>…` followed by a toggle: an item
     with no paragraph) puts its blocks in the body and drops that empty item,
     so no invalid item is inserted. A paste open through a block that has
     neither a textblock to take nor an empty branch to drop (a copy that began at
     the title of a toggle that is the first block of a list item: closed at that
     toggle, it is `bullet_list > list_item > details`, an item with no
     paragraph) is not taken either: it is ProseMirror's own paste, as on `main`.
     Put in the body as blocks it was an invalid item (found in re-review).
     *Amended 2026-12-08: superseded by
     `2026-12-08-toggle-title-block-paste-design.md`. A paste into a title takes
     the title/body fitter whether or not it holds a toggle (its decisions 2–5),
     plain text is parsed by `markdownPaste` first (its decision 1), and the
     list-item copy that begins at a toggle is cut by `cutNestedToggleTitle`
     (its decision 3), not left to ProseMirror. A paste with no toggle is
     ProseMirror's own in a title only as an unchanged open single paragraph
     over a selection inside the title (its decision 2a).*
   - Whatever the toggle path builds is checked before it is dispatched
     (`dispatchIfValid`): the document it would leave must pass `doc.check()`,
     and if building it throws or it does not, nothing is dispatched and the
     paste is ProseMirror's own (in a table cell the paste does nothing, as the
     default would split the table). This is the net under the cases above,
     not a replacement for them. *Amended 2026-12-08: in a toggle's title, and
     over a selection that starts there, a failed build is followed by a
     body-only build and then a swallow, never by ProseMirror's own paste, which
     is the split (`2026-12-08-toggle-title-block-paste-design.md`, decision 7).*
   - A title is empty only when it holds no inline content. A toggle heading's
     title that holds only a wikilink or an image has no text, and was taken for
     empty by the rule that makes the end of a copy at a title's start an empty
     paragraph, so the link (an edge of the link index) or the image was lost.
   - A copy that ends in a title (found in re-review). A selection from the
     middle of a paragraph to the middle, the start or the end of the title of a
     toggle below it is copied as `…<details><summary>Ti</summary></details>`
     (`data-pm-slice="1 2"`): a toggle with a title and no body. Closing the
     slice at that toggle (above) pasted it as it was, anywhere, even into a
     plain paragraph: `details(details_summary("Ti"))` is invalid (`doc.check()`
     throws) and the Markdown written from it repeated the title
     (`<summary>Ti</summary>Ti</details>`; a toggle heading wrote `## Ti` twice).
     On `main` nothing closed the slice there, so the paste worked. Now every
     toggle along either edge of the slice that holds a title and no body is
     given the empty body the schema requires (the title is whole, nothing is
     lost); a toggle inside another toggle's body is cut the same way, so each is
     filled, not only the first. A copy that ends exactly where a title starts
     ends in a toggle with an empty title and no body: that holds nothing, and is
     the end of the copy as the start of any block is, so it becomes the open
     empty paragraph ProseMirror leaves for such a selection (a line break, no
     toggle pasted). A copy cut inside a table's header row ends in a table with
     no row after it, which the schema requires; closed at a toggle it was pasted
     as it was (`doc.check()` threw; found by a random run over toggle copies).
     What a closed toggle holds, and the blocks put in a title's toggle body, are
     given the children a copy cut off at its end (`fillClosedEnds`: the table's
     row). The mirror, a copy that starts in a title or a body, needs no
     such fill (it keeps the rest of its toggle, or its body only, which stays
     open as context); the random run below covers both edges.
   - In a table cell or header, a toggle cannot fit, and ProseMirror lifted it
     out and split the table in two, moving the cells after the caret into the
     second table (on `main` the paste threw and was dropped). Now the toggle's
     text (title, then body, blocks joined by a space) is pasted into the cell
     at the caret, replacing a selection inside it, so the table keeps its rows
     and columns and no toggle is made. A wikilink in it is pasted as its node,
     which a cell can hold (a hard break is a space, an image its alt text),
     and marks are kept, so the link index keeps the edge; what is lost is the
     toggle itself and the block structure (headings, lists) of what it held,
     which a cell does not hold. A cell selection
     (several cells chosen) is left alone: the paste does nothing. The same holds
     for a table inside a toggle's body, and for a toggle inside a pasted list or
     quote.
   - In a list item, a toggle pasted or dropped there makes a tight item loose,
     as a block a list command puts there does (2026-11-21 list commands spec);
     otherwise it is written without blank lines and reads back as raw HTML.
     This holds when the same paste also took a toggle heading's title away (a
     selection that reached into it) and the title was put back: the two
     appended changes are one transaction, since a plugin is not offered its own
     appended transaction and the loosening never ran after the restore (found by
     a random run; the item was written tight and the links in the toggle were no
     edges of the link index).
   Plain-text and Markdown paste are unchanged. *Amended 2026-12-08: no longer
   so in a toggle's title. `markdownPastePlugins` now load before
   `detailsPlugins`, parsed Markdown and plain text go through the same
   title/body fitter and crossing replacement, a trailing newline in plain text
   adds no block, and a lone address keeps the link paste
   (`2026-12-08-toggle-title-block-paste-design.md`, decisions 1, 2, 6, 10).
   Elsewhere they are unchanged.*
5. **One undo of a paste turned a toggle list's title into a toggle heading's.**
   Found in review of 4 (on `main` before it; reproduced after). The title
   restore of fix 3 runs in `appendTransaction` after *every* change, so it also
   ran on the history plugin's own undo and redo transactions. It looks for a
   toggle heading of the document before the change whose title the change left a
   toggle list's. An undo returns the document exactly as it was, but the old
   document of that transaction is the pasted one, and the title position it
   maps lands on a toggle list's title that was always one. It "restored" a
   heading onto it: after a paste that took a toggle heading's title and a
   paste-then-undo, `details_summary(" W6y")` became
   `details_heading(heading(" W6y"))`, and the undo did not give back the
   original document (and the heading was written to the Markdown on save). Now
   the restore does nothing for a history transaction
   (`isHistoryTransaction`), so an undo and a redo put back what the history
   recorded and nothing else. The restore on the paste itself is unchanged, and
   so is the grouping: the restore and the loosening stay in the paste's own
   transaction, so one undo still undoes the whole paste. A seeded run (1500
   random copy and paste cases, seed 90210) had 10 one-undo mismatches on `main`
   (14 counting the heading `id`, below); none remain. The same run on seeds
   4242 and 777 had one on `main` (seed 777) and none after.

## Out of scope, recorded

- Toggle headings of level 4–6 (decision 2).
- Turning a toggle heading into a toggle list, a paragraph or a heading
  (Notion's "Turn into" keeps the body as siblings; here the toggle wrappers
  hold a title and a body, and no single-block conversion keeps both, as for the
  toggle list today). Backspace at the title's start turns it back into a
  heading with its body following.
- Folding the blocks under an ordinary heading without a `<details>` (Notion's
  per-heading fold on hover): it would need state the Markdown does not have.
- `>` or `#>` as a typed shortcut for a toggle heading (the toggle list has no
  typed shortcut either; Notion-parity spec, out of scope).
- A paste with no toggle into a toggle's title that has blocks after its first
  text (a list, a quote, a table, two paragraphs): *paste with blocks after
  first text into a toggle title splits the toggle as on main*. ProseMirror
  leaves the toggle with its title and an empty body, the pasted blocks after
  it, and the old body in a second toggle with no title. Taking those
  pastes into the toggle path was tried and withdrawn: it broke a table with
  only a header row (`doc.check()` threw, 106 of 5000 random cases, none on
  `main`), stopped plain-text Markdown pasted into a title from being parsed
  (`- x` + `- y` became `Outer- x` and `\- y`), and reordered text in the
  case below. A fix needs its own design, scoped to a paste that holds a block
  after its text, with the Markdown paste kept first. Now specified in
  `2026-12-08-toggle-title-block-paste-design.md`.
- *Selection from the title through its toggle and past it leaves an empty
  toggle ahead of the pasted one*: a selection that starts at a toggle's title
  and runs past the toggle, pasted over with a toggle, is ProseMirror's own paste
  (deleting the selection takes the toggle, so there is no title to write at).
  The pasted toggle's first text can end up in an empty-titled toggle ahead of
  it. Pasting the slice on the deletion's transaction was tried and withdrawn:
  it reordered text (the trailing text pulled into the title ahead of the pasted
  text) and added an empty-title, empty-body toggle when the copy came from
  inside a toggle's body. Now specified in
  `2026-12-08-toggle-title-block-paste-design.md`.
- *The heading `id` after an undo*: a heading's `id` attribute (its anchor) is
  recomputed from its text on the first change of the document, so after an
  undo a heading the document held with an empty `id` (as it was loaded) has the
  id of its text. The document is otherwise the original, the anchor is derived
  from the text, and nothing reads the stored one; the random run compares
  documents without it (4 of the 14 one-undo mismatches on `main` were this alone).
- *Redo of a paste that holds a table cut across its rows*: a paste whose
  slice carries a table with its header row cut off from the rest, or a body
  row without its cells, is written as such (`doc.check()` passes), and the
  table plugin completes it on the first change that follows. A redo
  therefore gives the completed table, with its alignment filled (`left`), not
  the table the paste first wrote: 15 of 1456 cases in the run above, all with a
  table in the document, 7 of them with no toggle in the copy, and the same 15 on
  `main`. The undo of those cases is exact. A fix belongs to the table plugin's
  normalisation, not to toggles.
- Drawing it in the composer's loading preview (`MarkdownBase` without the
  subset), which shows any `<details>` as text, as it does today.

## Verification

- `tests/unit/markdown-renderer-html-subset.test.tsx`: the reader draws a toggle
  heading, open and closed, with the heading inside the summary carrying its
  anchor; the spellings that stay text (decision 2); hostile cases — a script
  in the summary, attributes on each tag, unclosed and nested tags, a level out
  of range, a heading followed by a second block, a toggle heading inside a
  toggle list — produce nothing outside the subset.
- `tests/unit/toggle-heading.test.ts`: parse and serialise through the
  rendered editor, open and closed, levels 1–3, a wikilink in the title and the
  body, the outline and anchors, the keys of decision 5, the slash entries,
  Turn into and the level guard; the three follow-up fixes (a paste whose
  summary starts with an `<h5>`, typing `## ` and `### ` in a title, and a
  selection from a paragraph into the title deleted).
- `tests/unit/editor-paste-details.test.ts`: pasting a toggle (HTML and the
  editor's own copy) into a paragraph, list item, quote, table cell, and a
  toggle's body and title; a copy that ends in a title (middle, end, start; both
  toggle kinds; five destinations), one cut inside a table's header row, and one
  that starts in a title or body; a paste with no toggle into a title, which
  stays ProseMirror's own; and a seeded run of 300 random copy and paste cases
  over toggle documents asserting `doc.check()` after each (about 2 s).
  *Amended 2026-12-08: a paste with no toggle into a title is now routed by the
  fitter (only an unchanged open single paragraph over a selection inside the
  title stays ProseMirror's), and the seeded run is three seeds of 250 cases
  with a wider generator and text, wikilink and swallow criteria; both are
  specified in `2026-12-08-toggle-title-block-paste-design.md` ("Tests").*
  It also holds fix 5: four seeded cases (one over a toggle list's title, one
  from plain HTML, two over nested toggle headings) paste, undo once and expect
  the original document (heading `id` aside), then redo and expect the pasted
  one; and a paste that takes a toggle heading's title is still restored to a
  heading, and one undo undoes the whole paste.
- `tests/fixtures/link-markdown.ts`: a case with wikilinks in a toggle
  heading's title and body, which the extractor suite and
  `tests/unit/editor-wikilinks.test.ts` both run (the rendered editor keeps
  them through open, edit and save).
- `tests/e2e/zz-toggle-heading.spec.ts`: a writer makes a toggle heading from
  `/`, types a title and a body, saves, and the reader shows it as a
  disclosure that folds with the keyboard.
- `make verify`.
