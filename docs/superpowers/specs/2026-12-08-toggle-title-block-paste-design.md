# Pasting blocks into a toggle's title, and a selection across a toggle

Two paste gaps were recorded in `2026-12-05-toggle-heading-design.md` ("Out of
scope, recorded"): a paste with no toggle into a toggle's title that holds
blocks after its first text splits the toggle (gap 1), and a selection from a
title through its toggle and past it leaves an empty toggle ahead of the pasted
one (gap 2). Both were attempted and withdrawn once; this spec decides what each
does instead. Nothing about the Markdown is added or changed: the editor still
writes `<details>` with a `<summary>` (a toggle list) or a heading in it (a
toggle heading), and a document written after this fix reads back as it was
written. This supersedes the two out-of-scope bullets and the parts of that
spec's Follow-up fix 4 and Verification that said a paste with no toggle, and
plain-text and Markdown paste, stay ProseMirror's own in a title (amended in
place there, each with a pointer here); it does not change decision 4's level
guard or any other decision of the toggle heading spec.

## What goes wrong today

### Gap 1 — a multi-block paste into a title splits the toggle

With `<details><summary>Outer</summary><div data-details-body><p>Body</p></div></details>`
and the caret at the end of `Outer`, pasting `<p>A</p><p>B</p>` leaves:

```text
doc(details(details_summary("OuterA"), details_body(paragraph)),
    paragraph("B"),
    details(details_summary, details_body(paragraph("Body"))))
```

which is written:

```markdown
<details>
<summary>OuterA</summary>

<br />

</details>

B

<details>
<summary></summary>

Body

</details>
```

The toggle was split: the title kept `A`, the body is an empty paragraph, `B`
landed between, and the old body now lives in a second toggle with an empty
title. A Markdown list pasted as plain text does the same after being parsed
(`- x`/`- y` leaves the list between two toggles). A Markdown table parses with
a filled body row and is left between two toggles as well; an HTML `<table>`
with only a header row is parsed by ProseMirror as an empty paragraph, whose
paste splits the toggle too. The same holds in a toggle heading's title, where
the second toggle has an empty heading.

### Gap 2 — a selection across a toggle leaves an empty toggle ahead of the paste

With `<details><summary>Outer</summary><div data-details-body><p>Body</p></div></details>`
followed by `After`, selecting from the start of `Outer` through `After` and
pasting a toggle leaves:

```text
doc(details(details_summary, details_body(paragraph)),
    details(details_summary("Title"), details_body(paragraph("Inside"))))
```

an empty-title, empty-body toggle ahead of the pasted one. The deletion removes
the old toggle, so the title paste path has nowhere to write (it correctly falls
back to ProseMirror's own paste), and ProseMirror fits the pasted block at the
position the old title held, minting an empty toggle first. A mid-title start
(`Ou|ter` … `After`) behaves differently again, and a paste that came from
inside a toggle's body can add an empty-title, empty-body toggle of its own.

The artefact is not the pasted toggle's alone. Over the same selection, a
Markdown list (`- x\n- y`), a Markdown heading (`# H` + a paragraph) and an HTML
table each leave the same empty-title toggle ahead of the paste, because none of
them opens with a paragraph that ProseMirror can run into the title. A
single paragraph is fitted into the title instead (a toggle with that title and
an empty body), and an HTML list's first item is taken the same way. So the fix
covers every paste over this selection, not only one that holds a toggle.

### Evidence

- Unit reproduction (temporary file, not committed): `npx vitest run --config
  vitest.config.ts tests/unit/zz-repro-a.test.ts`, through the rendered editor
  (`createMarkdownEditor`, the same helpers `tests/unit/editor-paste-details.test.ts`
  uses). The structures above are its output. A follow-up probe of the same
  crossing selection with a Markdown list, a Markdown heading and an HTML table
  (also temporary) showed the same empty-toggle structure for each.
- Real app, `four-a-before` worktree at `origin/main` (`8a780e27`):
  `KM_E2E_PORT=3201 KM_E2E_TEAMS_CLOSED_SERVER=false npx tsx
  scripts/test/e2e.ts tests/e2e/zz-temp-toggle-before.spec.ts` (temporary spec,
  not committed). It creates a note through the API, puts the caret in the
  title, writes a two-item `ClipboardItem`, presses `ControlOrMeta+V`, waits for
  autosave and exports the Markdown. The exported Markdown for gap 1 is the
  structure above; for gap 2 the exported Markdown is:

  ```markdown
  <details open>
  <summary></summary>

  <br />

  </details>

  <details open>
  <summary>Pasted toggle</summary>

  Pasted body.

  </details>
  ```

  Screenshots (desktop, 1100×800, the real editor):

  ![A multi-block paste splitting a toggle title](../../images/toggle-title-block-paste/multi-block-title-before.png)

  ![An empty toggle ahead of the pasted toggle after a title-through-toggle selection](../../images/toggle-title-block-paste/selection-across-toggle-before.png)

## Decisions

### 1. Markdown is parsed before the toggle plugin sees a plain-text paste

Load `markdownPastePlugins` before `detailsPlugins` in `editor-core.ts`. The
Markdown plugin already declines any clipboard that carries `text/html`, except
VS Code's source-in-colour HTML (`vscode-editor-data` with `mode: markdown`),
which it now claims before the toggle plugin does; that path's outcome is
unchanged (it parses and pastes the Markdown text). So the toggle plugin's
`handlePaste` sees every other HTML exactly as it does today. For plain text,
whichever plugin comes first in the plugin list wins `handlePaste`: today the
toggle plugin is first, which is why a withdrawn attempt could write the raw text
`- x` into a title before `markdownPaste` ever parsed it (`Outer- x` and
`\- y`). With the order flipped, `markdownPaste` parses first, and only a text it
declines reaches the toggle plugin. The withdrawn regression — `- x` and `- y`
written into a title as literal text, then escaped as Markdown — cannot occur:
every text that `MARKDOWN_SIGN` recognises (a heading, list, quote, fence, or a
table line with outer pipes; a GFM table without them is not recognised and is
not claimed) is parsed by `markdownPaste` before the fitter ever sees a slice.
`markdownPaste` then hands its parsed slice to the same title/body fitter
(decision 2), or to the crossing-selection replacement (decision 6), before its
own dispatch.

No second copy of `MARKDOWN_SIGN`, `codeAt`, or the cell/code checks is made in
`details-node.ts`; plugin order is the single source of truth.

### 2. One fitter handles every paste into a toggle's title

Export from `details-node.ts`:

```ts
export function pasteBlocksIntoTitle(view: EditorView, slice: Slice): boolean
```

It is called from `details-node.ts`'s `handlePaste` (HTML and the plain text
`markdownPaste` declined) and from `markdownPaste` after parsing, for both its
Markdown branch and its address/plain-lines branch. It closes the slice with
`closePastedToggles` (idempotent; `markdownPaste`'s parsed slice has not been
through `transformPasted`), so both callers see a slice closed at every toggle
that holds its title.

It returns **false** only when the paste is ProseMirror's own exactly as on
`main` (the one row of decision 2a's table: an unchanged open single paragraph
over a caret or a selection inside the title), when the selection is a crossing
one (decision 6 owns it), or when the caret is not in a title. It returns
**true** whenever it owns the paste, whether it dispatched a transaction or
deliberately swallowed the paste (decision 7). Its steps:

1. Require a `TextSelection` whose `$from` is in a toggle title
   (`toggleTitleDepth($from) !== null`) and that is not crossing (decision 6);
   otherwise return false.
2. The selection's deletion is `deleteSelectionInTitle` (decision 2b), never
   ProseMirror's `deleteSelection` across the title's end: it keeps the toggle
   whatever the selection's end, so there is always a title to write at. (The
   withdrawn guard "if the deletion takes the toggle, decline" is gone: a
   selection from the title's start into the body no longer reaches
   ProseMirror's own paste, which joined the rest of the body block into the
   title.)
3. `closed = prepareSlice(slice)` (decision 2c): `closePastedToggles`
   (idempotent; `markdownPaste`'s parsed slice has not been through
   `transformPasted`), then a table the copy began inside is flattened, then
   empty paragraphs at either end are dropped. Compute `depth =
   cutDepth(closed.content, closed.openStart)` and `cut =
   cutHead(closed.content, depth)` (decision 3).
4. `head = cut?.head ?? null`; `rest = cut ? cut.rest : closed.openStart > 0 ?
   dropEmptyHead(closed.content) : closed.content`.
5. If `cut` is null, try `cutNestedToggleTitle(closed.content)` (decision 5): a
   copy that began at a toggle inside a list item arrives as a list whose first
   item holds that toggle, which no list item can keep. Its title text becomes
   `head` (a paragraph of the text for a toggle list, the heading node for a
   toggle heading) and its body, plus whatever followed it, becomes `rest`; the
   list wrapper is dropped. `cutNestedToggleTitle` descends through
   `bullet_list`, `ordered_list` and `list_item` only. A toggle at the slice
   root and a toggle inside a quote return null: a whole pasted toggle or quote
   stays one and goes to the body.
6. If the destination title is a toggle list's (`$from.parent.type.name ===
   'details_summary'`) and `head` holds a `wiki_link`, move the whole textblock
   to the front of `rest` as a paragraph and set `head = null` (a summary is
   `text*`, and holds the `link` mark only — 2026-12-08 toggle title link spec;
   `[[…]]` written as text in `<summary>` is no link and would lose the
   edge). The title's own text is not rewritten, though a selected range is
   still replaced by the paste's deletion.
7. `blocks = fillClosedEnds(asBodyBlocks(rest, schema))`; `line = head ?
   inlineLine(Fragment.from(head), schema, $from.parent) : []`. `$from.parent`
   is the destination title node (`details_summary` or `heading`), not the
   `details` node.
8. If `line` is empty and `blocks` is empty, the paste carries nothing. For a
   caret, return true without dispatching, so an empty `<p>` cannot split the
   toggle. For a non-empty selection, dispatch `deleteSelectionInTitle` alone as
   one undo step — pasting empty content deletes the selection, as ProseMirror
   does, without inserting a block at a title position.
9. If the prepared slice is a single textblock (`rest` has no blocks and
   `depth === 0`), it is **inline content for the title**, whatever its
   `openStart`/`openEnd`: a closed `<p data-pm-slice="0 0 []">` is the same
   paste as an open one. Decision 2a's table says who writes it; only one row
   returns false.
10. Otherwise build one transaction:
    - `deleteSelectionInTitle` (decision 2b; a caret deletes nothing);
    - write `line` at the caret when it is non-empty;
    - `const at = toggleTitleDepth(tr.selection.$from); if (at === null) return
      null;` — defensive only: decision 2b never takes the toggle;
    - `start = tr.selection.$from.before(at)`, `toggle = tr.doc.nodeAt(start)!`
      — re-fetched after the title insertion, so its first child is the title
      with its new size — and `bodyStart = start + 1 +
      toggle.firstChild!.nodeSize + 1`;
    - insert `blocks` at `bodyStart` (the first block of the body, ahead of the
      existing body) and set `open: true` only when `blocks` is non-empty;
    - when the selection ended inside the body and its deletion left that body
      block empty, and `blocks` is non-empty, that emptied block is removed (it
      held only selected text; the pasted blocks take its place);
    - when `blocks` is non-empty, put the selection after the inserted blocks, as
      today; when it is empty (a single heading/list/quote/code block whose text
      became the title), leave the caret after the title's inserted text.
11. `dispatchIfValid` builds and `doc.check()`s the preferred transaction; if it
    throws or is invalid, it tries the body-only fallback (the same deletion,
    the whole `closed.content` through `asBodyBlocks` + `fillClosedEnds` at the
    body's head, no title text), and if that too fails, dispatches nothing. The
    caller still returns true, so the paste is swallowed rather than left to
    ProseMirror's own paste, which is the split (decision 7).

### 2a. Who writes a single textblock into a title

The prepared slice of step 9 is one textblock. Over a caret or a selection that
stays inside the title (`selection.to <= $from.end()`):

| The single textblock | Slice as it reached the fitter | Who writes it | Result |
| --- | --- | --- | --- |
| paragraph of text and marks (a `wiki_link` only into a toggle heading's title) | open at both ends (`openStart > 0`, `openEnd > 0`) and unchanged by `prepareSlice` | ProseMirror's own paste, or `markdownPaste`'s `replaceSelection` for parsed text (return false), as on `main` | runs in at the caret |
| the same paragraph | closed (`0 0`, e.g. `<p data-pm-slice="0 0 []">`), open at one end only, or changed by `prepareSlice` (a trailing newline's empty paragraph dropped; a table cell's paragraph unwrapped) | the fitter: `replaceSelection` of the paragraph's inline nodes (marks filtered by the title's allowed marks), one paste transaction | runs in at the caret, whitespace kept, no block made |
| paragraph holding a hard break or an image | any | the fitter, through `inlineLine` | runs in; the break a space, the image its alt text |
| paragraph holding a `wiki_link`, into a toggle list's title | any | the fitter (step 6) | the paragraph goes to the body's head; the title is unchanged |
| heading or code block | any | the fitter, through `inlineLine` | its text runs in; a code block's newlines are spaces |
| an empty paragraph | any | the fitter (step 8) | nothing over a caret; the selection deleted over a selection |

When the selection ends in the body (decision 2b), every row is the fitter's:
the default paste over that selection would join the rest of the body block
into the title.

The rule is the reviewer's: **a slice whose prepared content is a single
textblock is inline content for a title, regardless of `openStart`.** Only the
first row is left to ProseMirror, because there ProseMirror already does exactly
that and its whitespace and caret-mark handling are `main`'s.

### 2b. The deletion keeps the toggle: `deleteSelectionInTitle`

Exported from `details-node.ts` as `deleteSelectionInTitle(state):
Transaction`, for a `TextSelection` whose `$from` is in a title and which is not
crossing:

- A caret, or a selection that ends in the same title (`selection.to <=
  $from.end()`): `tr.deleteSelection()`, as before.
- A selection that ends inside the same toggle's body: first
  `tr.delete(bodyContentStart, selection.to)` (the body's selected part, from
  the body's first position), then `tr.delete($from.pos, $from.end())` (the
  title from the caret to its end), and the caret is put at `$from.pos`. The
  title keeps its text before the selection (possibly none), the body keeps its
  text after the selection, as its own block (the remainder of the block the
  selection ended in, with that block's type), and the toggle is never taken.
- When the fitter then inserts blocks at the body's head, the block the
  selection ended in, if the deletion emptied it, gives way to them: the first
  textblock found down that block's first children is empty, so it is removed
  together with every wrapper that held only it (a list item; then its list or
  quote, if that was all the list or quote held). A selection to the end of
  `one` in `- one\n- two` leaves `- two`, not an empty bullet ahead of it. The
  removal is skipped when the parent could not lose that node (a list item's
  empty first paragraph followed by a nested list stays, since a list item
  starts with a paragraph).

ProseMirror's `deleteSelection` joined the two ends into the title: `Ou|ter` …
`Bo|dy` became the title `Oudy`, so the blocks pasted at the body's head came
*after* `dy` (the reorder), and a selection ending in a code block in the body
put the rest of the code, newline included, into the title. Neither can happen
now: nothing below the title is ever joined into it.

### 2c. Preparing the slice: `prepareSlice`

Both the fitter and the crossing path (decision 6) see the same prepared slice:

1. `closePastedToggles(slice)`.
2. **A table the copy began inside is flattened.** Walking the start path while
   the slice is open through it (`depth < openStart`), the first `table` found is
   replaced by its cells' blocks, row by row and left to right; a cell's empty
   textblocks are dropped. Only the editor's own copy produces such a slice (a
   copy that began inside a cell): its HTML carries `data-pm-slice` with the
   table as context, and ProseMirror re-wraps the slice in it. Clipboard HTML
   from elsewhere is closed at the table, which is isolating, so a whole pasted
   table stays one. A slice of a single cell's text (the in-cell copy) is
   therefore one paragraph and runs in (decision 2a); a copy from a cell through
   later rows or past the table becomes paragraphs of each cell's text, so no
   text is lost and no half table (which `fillClosedEnds` cannot give a header)
   is pasted. `openStart`/`openEnd` are re-measured along the new edges, capped
   at their old values.
3. **Empty paragraphs at either end are dropped**, when the slice holds more
   than one top-level block: they are the line end of a copy or of plain text
   (`foo\n` arrives as `p("foo") p()`), not blocks. A slice that is only an empty
   paragraph is left as it is (step 8 handles it).

`prepareSlice` returns the slice itself when none of these changed it, which is
what decision 2a's first row tests.

The existing toggle-holding paste path is this fitter with `head` and `rest`
computed from the same rules; it is removed from `handlePaste` rather than kept
beside it, so there is one implementation. A block-range selection is untouched:
its `$from` is a block boundary, not inside a title, so the fitter declines and
`markdownPaste`'s `pasteOverBlockRange` path runs as it does today. The
table-cell path stays as it is and keeps its `containsToggle` guard: a paste
with no toggle in a cell is ProseMirror's own and must remain so.

### 3. Which textblock may become the title's text

`cutDepth(content, openStart)` is a new walk beside `cutHead`. It counts the
container levels from the slice root down to the first textblock, and stops
before a level it must not cut:

`cutDepth` runs on the prepared slice (decision 2c), so a table the copy began
inside has already been flattened to its cells' paragraphs; the tables it meets
are whole ones (closed at their start).

```ts
const TABLE_PARTS = new Set(["table", "table_row", "table_header_row", "table_cell", "table_header"]);
function cutDepth(content: Fragment, openStart: number): number {
  let depth = 0;
  let node = content.firstChild;
  while (node && !node.isLeaf && !node.isTextblock) {
    if (TABLE_PARTS.has(node.type.name)) break;
    const first = node.firstChild?.type.name;
    // A toggle that arrived with its title is context only when the slice is open through it.
    if (node.type.name === "details" && (first === "details_summary" || first === "details_heading") && depth >= openStart) break;
    depth += 1;
    node = node.firstChild;
  }
  return depth;
}
```

- **A table, a table row, or a table cell is never cut.** A table's content is
  `table_header_row table_row+`; taking the first header cell's text out leaves
  a row/table the schema rejects, and `refill` would then drop the table (the
  106-of-5000 failure of the withdrawn attempt). The whole table goes to the
  body and `fillClosedEnds` completes a table that was cut after its header row.
  This is the one place where the first textblock does not become title text: a
  table cannot give up its first cell without losing its header row and columns,
  so its text stays in the table or nothing does.
- **A toggle that arrived with its title is never cut**, unless the slice is
  open through it (`depth < openStart`): a slice open through a title is a copy
  that began inside that title, and its text is the copy's context, as today. A
  whole toggle pasted as a block keeps its title and goes to the body.
- A **toggle context** (a `details` whose first child is `details_body`, a copy
  from inside a body) is cut like any other container.
- Lists, list items, quotes, and other non-isolating containers are walked
  whether or not `openStart` records it. This is the one deliberate difference
  from today: `markdownPaste` builds a parsed list's slice with `openStart: 0`
  (only a leading paragraph gets 1), so a plain-text `- x\n- y` would otherwise
  have no textblock to take. Walking costs nothing for HTML, where `openStart`
  already names the same depth, and it is what makes Markdown behave like HTML.

`cutHead` is then called with that depth. Its existing recursion and `refill`
are unchanged: what remains of a list item that lost its paragraph (a nested
list) is lifted out, and what remains of a quote is refilled. A first item that
was empty is dropped by the existing `dropEmptyHead` path, so no invalid item is
inserted.

`cutNestedToggleTitle` is the second cut, tried only when `cutHead` takes
nothing. It descends through `bullet_list`, `ordered_list` and `list_item` and
stops at the innermost list item's first block. If that block is a `details`
with a title (`details_summary`/`details_heading`) and a `details_body`, it
returns the title as the head — a paragraph of its text for a toggle list, the
`heading` node itself for a toggle heading — and the body's blocks plus whatever
followed the toggle as the rest; the list wrapper is dropped, because a
`list_item` starts with a paragraph and cannot keep the toggle as its first
block. It returns null for a toggle at the slice root (a whole pasted toggle
stays one and goes to the body) and for one inside a quote (a quote is not a
list part; the whole quote stays one). This is what makes a copy that began at a
toggle in a list item paste without an invalid item.

Concretely, a copy cut after a table's header row (one that began *before* the
table) arrives as `table(table_header_row)`. `fillClosedEnds` matches the
table's content expression (`table_header_row table_row+`) and appends the row
the schema needs before anything is dispatched; the saved Markdown writes that
row (one empty cell per column), the table reads back whole, and `doc.check()`
passes. A copy that begins *inside* a table (in one cell, or from a cell through
later cells, rows or blocks after the table) is not a table here: decision 2c
flattens it to the cells' paragraphs, so its first cell's text is the head and
the other cells' text, then what followed the table, go to the body as
paragraphs. (An earlier draft kept it as a table whose first copied row the
HTML transform made the header row; that was swallowed whole when the copy
stayed inside one cell, since ProseMirror re-wraps that slice in a
`table > table_row > table_cell` context that has no header row and cannot be
completed. Flattening is one rule for both.) A slice whose first block is a
headerless `table` node closed at its start (no HTML transform; a real copy
does not produce one) cannot be completed — `fillClosedEnds` cannot prepend a
header, so both builds fail `doc.check()` and the paste is swallowed. That shape
is out of scope; the table plugin never sees it.

Examples (the destination title is either kind; its own text stays before and
after what `inlineLine` writes at the caret):

| Paste's first block | Title text | Top of the body |
| --- | --- | --- |
| paragraph `A` | `A` | the blocks after it (`B`, …) |
| heading `H` | `H` | the blocks after it |
| `- a` / `- b` | `a` | `- b` |
| `- a` with a nested list | `a` | the nested list, then the list's next items |
| quote `q`, then `p` | `q` | `p` |
| code block `l1\nl2` | `l1 l2` | the blocks after it |
| table | unchanged | the whole table |
| toggle with a title | unchanged | the whole toggle |
| a copy inside one table cell | the cell's copied text (runs in, decision 2a) | unchanged |
| a copy from a cell through later cells/rows, or past the table | the first copied cell's text | each further cell's text as a paragraph, then the blocks after the table |
| a copy at a toggle in a list item | the toggle's title text | the toggle's body, then what followed it |
| plain text `foo\n` (trailing newline) | `foo` (runs in) | unchanged: no empty paragraph is made |

### 4. Title text and body filling

- **Only the first textblock becomes title text.** It is the first textblock on
  the slice's first-block path, whatever holds it (a paragraph, a heading, a
  list item's paragraph, a quote's paragraph, a code block). It is written at
  the caret with `inlineLine`, whose existing rules are kept: blocks joined by a
  space, a hard break or a newline in code written as a space, an image as its
  alt text, and leading/trailing whitespace trimmed.
- **A toggle heading's title** (`details_heading` around a `heading`) keeps the
  inline marks and the `wiki_link` node: `inlineLine` filters marks through the
  heading's allowed marks, so `[[Page]]` stays an edge of the link index. The
  pasted heading's own level is discarded; the title keeps its level.
- **A toggle list's title** (`details_summary`, `text*`, the `link` mark only —
  2026-12-08 toggle title link spec) gets text and a representable link. Every
  other mark is dropped; a link whose href `summaryHrefAllowed` refuses is
  written as text. A first textblock that holds a `wiki_link` does not
  go into the title at all: it goes whole to the body as a paragraph, link and
  marks intact, and the title is left as it was (today's rule).
- **The remaining blocks go to the top of the body, in order**, ahead of the
  body's existing first block, through `asBodyBlocks` and `fillClosedEnds`. A
  toggle among them stays a toggle; a nested list stays a list; a table is
  completed at its end if the copy cut it; a stray row or a loose title is
  lifted out as paragraphs (existing `asBodyBlocks`).
- **The toggle is never split and the body is never replaced**: the title is
  edited in place and blocks are inserted at the body's head. No text is
  dropped (the seeded run checks every character, decision 7); the structural
  losses are wrappers that could not survive: an emptied list item, the list
  items that followed a toggle copy (they become paragraphs), and the table
  around a copy that began inside it (decision 2c). Decision 7's fallbacks are
  the net when even that cannot be built.

### 5. Single-block pastes keep their behaviour

- A single paragraph with content runs into the title, open or closed, when its
  inline content can run into a one-line title: text and marks, and a
  `wiki_link` only into a toggle heading's title. Decision 2a's table says who
  writes it: ProseMirror (or `markdownPaste`'s `replaceSelection`) for an
  unchanged open paragraph over a selection inside the title, as today; the
  fitter for a closed one, one that lost a trailing empty paragraph or a table
  cell around it, and any paste over a selection that ends in the body. A
  selection that crosses the toggle is decision 6. Marks at the caret still
  apply on ProseMirror's path; a toggle list still strips them. The exceptions
  are routed:
  - a paragraph holding a `wiki_link` into a toggle list's title: a summary
    cannot hold the node, so the paragraph goes to the body (decision 4) and the
    title is unchanged;
  - a paragraph holding a hard break or an image: `inlineLine` writes the break
    as a space and the image as its alt text (decision 4), which the default
    paste cannot do without splitting the toggle or leaving a break/image in a
    heading title.
- A single empty paragraph (`<p></p>`, and the empty paragraph ProseMirror's
  HTML parser makes of `<table><tr><th>h</th></tr></table>`) is swallowed over a
  caret: the document is unchanged. The default paste would insert an empty
  block at the title position and split the toggle. Over a selection, it deletes
  the selection only (decision 2, step 8).
- A single heading, list, quote or code block with no blocks after it is routed:
  its first textblock becomes the title's text. These blocks cannot run into a
  one-line title, and the default paste splits the toggle around them.
- A single table or a single toggle is routed whole to the top of the body; the
  title is unchanged.
- A copy that began at a toggle inside a list item is routed by
  `cutNestedToggleTitle` (decision 3): its title text becomes the destination
  title's text (a paragraph of the text for a toggle list, the heading node for
  a toggle heading), its body's blocks go to the body, and the list item wrapper
  is gone. If the copy also held the list's later items, they survive as their
  text but become paragraphs (lifted by `asBodyBlocks`), not list items: the
  structure is lost, the text is kept. A whole toggle at the slice root or
  inside a quote is not cut: it stays one and goes to the body.
- A copy that began inside a table cell is flattened (decision 2c). Inside one
  cell it is that cell's text and runs into the title; from a cell onward it is
  the first cell's text in the title and the other cells' text, then what
  followed the table, as paragraphs at the body's head. It is never pasted as
  table structure and never swallowed. A headerless `table` node closed at its
  start with no HTML transform (a shape a real copy does not produce) cannot be
  completed and is swallowed; that is out of scope.
- **Recorded behavior (unchanged).** A copy that began inside a toggle list's
  title arrives as a whole partial toggle, not a bare `details_summary`
  (`closePastedToggles` closes the slice at it). `cutHead` takes no textblock
  from it, so the whole toggle goes to the body, its title text does not join
  the destination title, and the destination title is unchanged. This matches
  `main`. There is no branch that looks for a bare `details_summary` as the
  slice's first child: that shape never reaches the fitter.
- None of these is left to ProseMirror's own paste, which splits the title and,
  for the list-item copy, leaves an empty title. If the lifted content is still
  invalid, the paste is swallowed by decision 7 rather than allowed to split.

### 6. A selection that starts in a title and ends outside its toggle

`handlePaste` detects this before the fitter (`toggleCrossing(state)`, below):
the selection is a non-empty `TextSelection`, `$from` is in a title, and either
`selection.to >= detailsPos + details.nodeSize` (the selection reaches the
toggle's end or past it), or the selection starts at the title's start, ends
past the title (`selection.to > $from.end()`), and no inline content lies
between `selection.to` and the toggle's end (the selection holds the **whole
toggle**, ending at the end of its body's last textblock, as a drag or
`Shift+Down` to the end of the body makes). A selection of the title's text
alone is never the whole toggle, even when the body holds nothing inline (a new
toggle's empty paragraph, or only a rule): it is the title's (decision 2), the
paste replaces the title and the toggle stays, as on `main`. The whole-toggle case is
crossing too, with its range extended to the toggle's end: the user selected
all of the toggle, so the paste replaces it, rather than leaving a toggle whose
title the selection emptied. The deletion therefore takes the toggle's title
with it, and there is no title left to write at.

For **any** slice, one transaction does:

1. `titleDepth = toggleTitleDepth($from)`, `detailsPos = $from.before(titleDepth)`.
2. `closed = prepareSlice(slice)` (decision 2c). If it is empty (nothing to
   paste), replace the crossing range `[detailsPos, to)` with the prefix block
   (step 3) or with nothing, as one undo step: pasting nothing deletes the
   selection. When the document would then hold no block there (a range that
   was its only content), an empty paragraph takes its place. Not
   `tr.deleteSelection()`: ProseMirror's deletion joins the title's remains
   with the block after the selection and can leave an empty title (a later
   toggle's) at the join.
3. `prefix`: the title's inline content before the selection's start. For a
   `details_summary` it is its inline content filtered to a paragraph's allowed
   marks, so a link survives as a paragraph (2026-12-08 toggle title link spec);
   for a `details_heading` it is
   `$from.parent.content.cut(0, $from.parentOffset)` with its marks and
   `wiki_link`s. If it is whitespace-only or empty, there is no prefix block.
4. `blocks = fillClosedEnds(asBodyBlocks(closed.content, schema))`. The open
   context a copy carries is resolved here exactly as for a toggle's body, so
   nothing open is pasted as structure it did not have and nothing is lost:
   - an open **list** or **quote** (a copy from inside one) stays that list or
     quote, its copied items/paragraphs whole: their structure is the copy's
     and a block position can hold them;
   - an open **table** (a copy from inside a cell) was already flattened to its
     cells' paragraphs by `prepareSlice`;
   - an open **toggle context** (a copy from inside a toggle's body, a
     `details` with no title) is replaced by its body's blocks (`asBodyBlocks`),
     so no empty-title toggle is pasted;
   - a stray title or row is lifted out as paragraphs (`asBodyBlocks`).
   A slice that starts with an open paragraph is inserted as a whole paragraph
   (its inline marks kept), not run into a title.
5. Replace `[detailsPos, selection.to)` with the prefix as a block — a
   paragraph for a toggle list, a heading of the same level for a toggle
   heading — followed by `blocks`. Inserting at `detailsPos` (the toggle's block
   boundary) rather than at the old title position is what prevents an empty
   toggle: no content is ever fitted into a `summary`/`heading` that is being
   deleted.
6. Dispatch once with `uiEvent: 'paste'`, so one undo restores the document
   (heading `id` aside) and one redo re-applies it.

**The ends are never merged (prefix and suffix).**

- *Prefix*: the title's text before the selection is its own block ahead of
  the paste (a paragraph, or a heading of the title's level), never joined to
  the first pasted block, even when that block is an open paragraph.
- *Suffix*: what follows `selection.to` in the block the selection ended in
  (`Aft|er` leaves `er`) stays in that block, which keeps its own type and
  stays after the paste; it is never joined to the last pasted block, even when
  that block is an open paragraph. When the selection ends exactly at the start
  of a block (or at the toggle's end), there is no suffix and that block is
  untouched. When the selection ends inside a nested block after the toggle (an
  item of a following list), ProseMirror's replace keeps the rest of that
  structure after the paste; `doc.check()` decides as always.
- So the text order is always: prefix, the pasted blocks in their own order,
  suffix, then what followed — with no block boundary removed or added inside
  the pasted text.

The pasted-toggle case is the reported one, but the same path is right for a
list, a heading, a table or several paragraphs: the user selected the toggle
away, so the clipboard replaces it as blocks at the toggle's boundary. This is
also why the path is not conditioned on `containsToggle`. A single paragraph
therefore becomes a paragraph where the toggle was, not a new toggle carrying
that paragraph as its title and an empty body.

`pasteAcrossToggleTitle(view, slice)` and the crossing predicate are exported
from `details-node.ts` and consulted by both entry points before their own
dispatch: `details-node.ts`'s `handlePaste` for HTML and the plain text
`markdownPaste` declined, and `markdownPaste` after parsing a plain-text slice.
The predicate does not look at the slice. `toggleCrossing(state)` returns the
range to replace, or `null`; `selectionCrossesToggleTitle(state)` is
`toggleCrossing(state) !== null`:

```ts
const titleDepth = toggleTitleDepth($from);                    // null: not crossing
const detailsPos = $from.before(titleDepth);                   // the toggle's start
const end = detailsPos + $from.node(titleDepth).nodeSize;      // the toggle's end
if (to >= end) return { from: detailsPos, to };
// The whole toggle: from the title's start, past the title, to the end of its body's last textblock.
if ($from.parentOffset === 0 && to > $from.end() && !hasInlineContent(doc, to, end)) return { from: detailsPos, to: end };
return null;
```

So a toggle, a list, a heading, a table or paragraphs pasted as Markdown text
over such a selection all take this path.

A lone address pasted as plain text over such a selection is decision 10's,
not this path's: the link paste links the selection as on `main`.

Text order is the selection's: the prefix stays before the paste (as its own
block, not merged into the pasted title), the paste keeps its own block order,
and anything after `selection.to` stays after. The withdrawn attempt reordered
text because it let ProseMirror fit the paste at the deleted title's position,
which pulled the following text into the title ahead of the paste. This one
never fits at a title position.

### 7. Invariant, fallbacks, and the net

**Invariant.** A paste never leaves a toggle with an empty title, with two
honest exceptions: a toggle that was already empty in the document or arrived
empty on the clipboard; and a title the user's own selection emptied, when the
paste itself writes only blocks.

On every routed paste:

1. Build the preferred transaction (title text + body blocks, or the
   crossing-selection replacement).
2. If it throws or `doc.check()` fails, build the **body-only fallback**: the
   same deletion/crossing replacement, but the whole prepared slice through
   `asBodyBlocks` + `fillClosedEnds` into the body (gap 1), leaving the title as
   the deletion left it; or (gap 2) the prefix plus the prepared slice's text
   only — every textblock as a paragraph of its inline content, a code block
   kept as a code block — so the crossing fallback can always be built with
   every character pasted.
3. If that also throws or fails `doc.check()`, dispatch nothing. `handlePaste`
   still returns true, so the paste is swallowed instead of falling through to
   ProseMirror's own paste, which would split the toggle. The document and the
   clipboard are untouched. This is `dispatchIfValid` extended to distinguish
   "no transaction" from "the default is the bug".

`doc.check()` remains the net under every decision: whatever the clipboard held,
a document the schema rejects is never dispatched. The seeded runs below are its
evidence: no case leaves an invalid document, every case that changed the
document undoes in one step and round-trips, every routed case keeps every
character and every wikilink, and no routed case that carries text is
swallowed. A case whose copied range was empty is allowed to change nothing
(there is nothing to paste).

### 8. Undo

Every routed paste is **one** transaction with `uiEvent: 'paste'`:
`deleteSelectionInTitle`, the title's inline insertion, `setNodeMarkup(open)`, and the
body insertion (or the crossing replacement) all in that one `tr`. The plugin's
`appendTransaction` still adds the list-loosening in the same history group, as
it does today (`appendAfterChange`), and `restoreToggleHeadingTitles` does not
run on history transactions. Tests dispatch `closeHistory(...)` before the
paste and assert one `undo` restores the original document (`id` aside) and one
`redo` re-applies the paste.

### 9. The two title kinds

| | Toggle list (`details_summary`) | Toggle heading (`details_heading`) |
| --- | --- | --- |
| Content | `text*`, the `link` mark only (toggle title link spec) | exactly one `heading`, level 1–3 |
| Title text | text; a representable link kept, other marks dropped | inline marks kept, `wiki_link` kept |
| A first textblock holding `[[…]]` | whole block to the body | link stays in the title |
| Written | `<summary>text</summary>`, escaped; a link as `<a href="…">text</a>` | Markdown heading between blank lines |
| Newline in the first textblock | a space | a space (the heading is one line) |
| Level | none | kept from the destination, never from the paste |

### 10. Plain text, a trailing newline, and an address over a selection

Plain text that `markdownPaste` declines (no Markdown sign; or a lone address)
reaches the toggle plugin as ProseMirror's own text slice, one paragraph per
line, and a trailing newline adds an empty paragraph (`foo\n` is
`p("foo") p()`). On `main` that pasted into a title split the toggle; a first
draft of this fix made the empty paragraph a body block.

- **A lone address keeps `main`'s link paste.** When the clipboard has no
  `text/html` and its trimmed `text/plain` is one `http(s)` address (the same
  test the link paste makes, `pastedUrl` in `paste-url.ts`), and the link paste
  would take it here (`urlPasteLinks`: at a caret, the title allows the `link`
  mark and no code mark is in force; over a selection, a textblock in it allows
  the mark), the toggle plugin declines the paste, before the crossing and
  fitter paths, and `selection-toolbar.ts`'s `pasteUrlOverSelection` runs as on
  `main`: it links the selected words (or, at a caret in a toggle heading's
  title, pastes the address as a link to itself). Both plugins read the two
  helpers from `paste-url.ts`, so they cannot disagree on what an address is.
  `urlPasteLinks` also requires the link paste to be loaded (its plugin state
  under `pasteUrlKey`): an editor built without the selection toolbar (a test
  harness, or any editor that does not load it) has no link paste to defer to, so the
  toggle plugin keeps the paste and the address is text. A trailing newline does not change this (the text is trimmed). A toggle
  list's title now allows the `link` mark, so the link paste links the words there too
  (2026-12-08 toggle title link spec, decision 6). The paragraph that follows records
  the behaviour before that change: the mark was refused and the address was pasted
  as text, replacing the selected words.
- **Otherwise plain text is inserted as text, with no block minted.** The
  trailing empty paragraph is dropped by `prepareSlice` (decision 2c), so a
  single line runs into the title (decision 2a, written by the fitter because the
  slice changed) and several lines are a head plus body paragraphs as in
  decision 2. No empty paragraph is ever added to the body by a newline.

## Rejected alternatives

1. **Take the plain-text clipboard in the toggle plugin and write text blocks
   into the title/body (the withdrawn attempt).** It bypassed `markdownPaste`,
   so `- x` + `- y` became `Outer- x` and `\- y`. Rejected; avoided by plugin
   order (decision 1): the Markdown plugin claims and parses every text it
   recognises before the toggle plugin runs, so raw Markdown can never reach a
   title.
2. **Cut the first textblock out of whatever block holds it, tables included
   (the 106-of-5000 failure).** A header-only table lost its header row and
   `doc.check()` threw. Rejected; the cut walk stops at the table family by
   construction and `fillClosedEnds` completes a table cut at its end.
3. **Apply the paste at the deleted title's position for the crossing selection
   (the withdrawn attempt).** ProseMirror pulled the trailing text into the title
   ahead of the paste (reordering) and a copy from inside a body added an
   empty-title, empty-body toggle. Rejected; this design replaces at the
   toggle's block boundary and keeps the prefix as its own block.
4. **Let `dispatchIfValid` fall back to ProseMirror's own paste on failure.**
   Correct for a toggle paste into a plain paragraph; wrong for a title, because
   the default is exactly the split. Rejected for the title/body and crossing
   paths; the body-only fallback runs first and a swallow is the last resort.
5. **Merge the prefix and the first pasted block into one block in the crossing
   case.** Looks Notion-like, but it re-opens the reordering the withdrawn
   attempt caused. Rejected; the prefix stays a separate block.
6. **Make a toggle list's summary accept marks or `wiki_link` nodes.** Would
   change the schema and the Markdown; a `<summary>` is text. Out of scope here;
   the block goes to the body instead. (The `link` mark alone was later allowed:
   `2026-12-08-toggle-title-link-paste-design.md`.)
7. **Duplicate `MARKDOWN_SIGN` and the code/cell checks in the toggle plugin
   instead of reordering plugins.** Two sources of truth would drift and the
   regression could return silently. Rejected; order plus one fitter.
8. **Leave the "nothing to take" slice to ProseMirror's own paste, as today.**
   That default is what splits the title and leaves an empty-title toggle for a
   copy that begins at a toggle in a list item (observed). Rejected; route it
   through `cutNestedToggleTitle`/`asBodyBlocks` and swallow if invalid.
9. **Keep ProseMirror's own paste over a crossing selection when the slice
   holds no toggle** (an earlier draft of this spec). A probe of `main` shows a
   Markdown list, a Markdown heading and an HTML table each leave the same
   empty-title toggle there, so the invariant would be false and the outcome
   would depend on the clipboard's format for no reason. Rejected; the crossing
   path takes every slice.
10. **Keep a copy that began inside a table as a table, completing it** (an
    earlier draft). The copy re-wrapped in its `table > table_row >
    table_cell` context has no header row; `fillClosedEnds` cannot prepend one,
    so an in-cell copy was swallowed in a title and over a crossing selection.
    Rejected; decision 2c flattens it, which keeps every character.
11. **Leave a single textblock to ProseMirror whenever it is one paragraph**
    (an earlier draft keyed on the paragraph alone). A closed paragraph
    (`data-pm-slice="0 0"`) is a block to ProseMirror and split the toggle, with
    an empty-title toggle after it. Rejected; decision 2a keys on the prepared
    slice being one textblock, and only the unchanged open paragraph is
    ProseMirror's.
12. **Let ProseMirror's `deleteSelection` join a selection that ends in the
    body.** It joined the rest of the body block into the title, so the pasted
    blocks came after that text (reorder) and a code block's rest, newline
    included, landed in a title. Rejected; decision 2b.

## Tests

### `tests/unit/editor-paste-details.test.ts`

Gap 1 (HTML, into a toggle list's title and a toggle heading's title):

- two paragraphs: one toggle, title `OuterA`, body first block `B`, then the old
  body; `doc.check()`, no empty title, round-trips.
- a heading, a list, a quote, a nested list, an ordered list, a task list, a
  code block with a newline, a paragraph with a hard break, and several blocks
  first — each puts only the first textblock's text in the title and the rest,
  in order, at the body's head. A table first is the exception decision 3
  records: the whole table goes to the body and the title is unchanged.
- a first textblock holding a `wiki_link`: the toggle heading keeps it; the
  toggle list moves the block to the body and keeps the link an edge
  (`extractDocumentLinks`).
- a table cut to its header row at the end of a copied slice (the existing
  `copyRange` helper), pasted after a text head into a title: `doc.check()`
  passes and the body's table has its row.
- a selection inside the title replaced by the head, remainder at the body head.
- a single heading / list / quote / code block with no tail becomes the title's
  text; a single paragraph still runs in; a single paragraph holding a
  `wiki_link` into a toggle list's title goes to the body instead; a single
  empty paragraph changes nothing; a single table and a single toggle go whole
  to the body.
- a single paragraph holding a hard break (`<p>a<br>b</p>`) and one holding an
  image (`<p><img alt="alt"></p>`), into both title kinds: the break becomes a
  space and the image its alt text, in the title, and no toggle is split
  (decision 5).
- swallowing never happens for these: assert the Markdown changed and the
  document is valid.

Copies from a wrapper (decision 5):

- a copy that began at a toggle inside a list item: `cutNestedToggleTitle` takes
  the toggle's title as the destination title's text and its body's blocks go to
  the body; no list item without a paragraph is inserted, no empty title is
  created, and the document round-trips.
- the same copy extended to the list's next item(s): the text survives but the
  following items become paragraphs (lifted by `asBodyBlocks`), not list items;
  pin that structure loss and the round-trip.
- a copy of a whole toggle at the slice root and one inside a quote: neither is
  cut; each stays whole at the body's head.
- a copy that began inside a toggle list's title: it is a whole partial toggle,
  so the whole toggle goes to the body, its title text does not join the
  destination title, and the destination title is unchanged (the recorded
  behavior in decision 5).
- a copy inside one table cell (the editor's own copy, re-wrapped in its table
  context), into both title kinds: the cell's text runs into the title at the
  caret, the body is unchanged, nothing is swallowed and no table is pasted
  (decision 2c).
- a copy from a table cell through the next row and into the paragraph after
  the table: the first cell's text is in the title, every other cell's text and
  the paragraph's are at the body's head as paragraphs, in order; no character
  is lost.
- a closed single paragraph (`<p data-pm-slice="0 0 []">`), into both title
  kinds: it runs in at the caret; one toggle, no empty title (decision 2a).
- a constructed headerless `table` slice handed straight to
  `pasteBlocksIntoTitle` (no HTML transform): both builds fail `doc.check()`, the
  paste is swallowed, and the document is unchanged (the out-of-scope guard).

Gap 2:

- selection from the title's start through the toggle and past it, pasted over
  with a toggle: exactly one toggle (the pasted one), no empty title, no empty
  body, `doc.check()`, round-trips; one undo restores the original, one redo the
  paste.
- the same from mid-title: prefix paragraph (or heading of the same level for a
  toggle heading) ahead of the pasted toggle; order preserved; no trailing empty
  paragraph; one undo. These replace the two old tests in
  `pasting a toggle over a selection that starts in a toggle's title`: the
  mid-title result is now `["Ou", "Title", "Inside"]`, not
  `["Ou", "Title", "Inside", ""]`, and the old second test's "falls through to
  the default paste" case is gone (the title-start case is handled by the
  crossing path and ends with exactly the pasted toggle).
- the selection ending exactly at the toggle's end: select to the **start of the
  following block** (an inline endpoint at or past the toggle's end), not the
  toggle's block-boundary end position, so ProseMirror does not log
  "TextSelection endpoint not pointing into a node with inline content (doc)"
  and mask a real failure.
- a selection from the middle of a title into its body (not to or past the
  toggle's end): `deleteSelectionInTitle` leaves the title prefix and the
  body's rest (decision 2b), and the fitter routes the paste — head into the
  title, the rest at the body's head, then the body's rest — no split, text in
  selection order (`Ou|ter` … `Bo|dy` with `A`,`B` gives the title `OuA`, then
  `B`, `dy`).
- a selection from the title's start ending inside the body: the same path. The
  title is the head's text only (the selection emptied it; the paste writes it
  again), the toggle is kept, and the body's rest follows the pasted blocks
  (`A`,`B` from the title's start to `Bo|dy` gives the title `A`, then `B`,
  `dy`, `After`). A body block the selection emptied is removed. Nothing is
  split or swallowed.
- a selection from the title's start to the end of the body's last textblock
  (the whole toggle, decision 6): it is crossing, so the paste replaces the
  toggle (`A`,`B` gives `A`, `B`, `After`, no toggle), and an empty paste
  deletes the toggle with no empty title left. The same from the title's start
  into an empty body paragraph replaces the toggle too.
- the title's whole text selected, in a toggle whose body holds nothing inline
  (an empty paragraph, as a new toggle has; only a rule) and in a toggle
  heading with an empty body, pasted over with plain text, a paragraph, two
  paragraphs and an empty paragraph: the title is replaced (or emptied, for
  the empty paste), the toggle stays, one undo restores it.
- a selection from mid-title to the end of a body list item's text, pasted over
  with two paragraphs: the emptied item is removed (`- one\n- two` keeps
  `- two` only); a list's or a quote's only item emptied this way goes with
  its list or quote; an emptied item that still holds a nested list stays and
  the document is valid. A
  single paragraph pasted there runs into the title and the body keeps its rest
  as its own block (`Tail para` gives the title `OuTail para` and the body `dy`,
  not the title `OuTail parady`).
- a selection from mid-title into a code block in the body, pasted over with a
  paragraph: no newline of the code's rest reaches the title; the rest stays a
  code block in the body.
- a copy from inside a toggle's body pasted over the crossing selection: no
  empty-title, empty-body toggle is added.
- open slices over the crossing selection (decision 6, step 4): a copy from
  inside a list (two items' text) stays a list of those items, a copy from
  inside a quote stays a quote, a copy inside one table cell is a paragraph of
  the cell's text, a copy from a cell past the table is paragraphs of every
  cell's text (the test's table has two body rows: a copy from the only body
  row's cell past the table is dropped by ProseMirror's clipboard parse in any
  context, the related gap recorded below); each with the prefix before and the suffix after as their own
  blocks (`Ou`, …, `er`), no character lost, one undo.
- a Markdown list, a Markdown heading and an HTML table over the same
  selection: each replaces the toggle with those blocks, no empty title, order
  kept, one undo (these leave an empty title on `main`).
- an empty paste over the selection deletes it only, in one undo step.

Regression cases for decision 10 live in `editor-markdown-paste.test.ts` (it
loads the selection toolbar, whose link paste they exercise); see below.

Seeded run: "copy and paste over random toggle documents", fixed seeds
`20261205`, `4242` and `777`, 250 cases each.

**Generator.** Each case builds a document of 2–4 random blocks: paragraphs
(some holding a `wiki_link`), headings of level 1–3 (some holding a
`wiki_link`), two-item bullet lists, two-paragraph quotes, code blocks of two
lines, tables (a header row and one or two body rows of two cells), and toggles
of both kinds whose bodies hold one or two of the same blocks, or, one time in
four, nothing inline (an empty paragraph or a rule). It then picks
the clipboard in one of four ways:

- **an editor copy** of a random range between two inline positions (as today):
  this covers in-cell copies, copies from a cell through rows or past a table,
  whole and partial tables, code blocks and their tails, and open slices from
  inside a list, a quote or a toggle's body;
- **the same copy closed**: its `data-pm-slice` rewritten to `"0 0 []"`, so
  every structure in it arrives closed with no context (a closed single
  paragraph included);
- **plain text without a trailing newline**: one to three lines of random
  words (no Markdown sign, no address, no `[[`), no `text/html`;
- **the same plain text with a trailing newline**.

The paste target is, one time in five where a title has text, one title's
whole text; otherwise a random selection (a caret or a range) whose ends are
outside tables: a paste into a cell is the table plugin's own and no toggle
path sees it; copies still come from anywhere, tables included.

What a copy pastes is measured from the slice ProseMirror's clipboard parser
makes of it at the target (`__parseFromClipboard`), not from the copied range:
that slice is what the toggle paths are given, and the table plugin's copy and
the parse of a closed partial table can hold less than the range.

Each of the four ways must be routed more than 5 times per seed, and more than
5 cases per seed must be crossing, and more than 5 whole-title selections, so a
generator change cannot quietly stop
exercising a path.

**Criteria**, after `closeHistory` and the paste:

1. `doc.check()` passes and `toggleHeadingLevelsValid`; no `</summary>` runs
   into text in the saved Markdown; the paste throws nothing. One exception,
   for unrouted pastes only: ProseMirror's own paste of a slice open through a
   table into a textblock outside one can throw in its `replaceRange` and
   change nothing, as on `main` (recorded below).
2. If the paste dispatched a change (the document is a new object), one undo
   restores it exactly (`id` aside) and one redo re-applies it. The redo is
   compared only when the pasted document holds no table cut across its rows
   (`fixTables` would change nothing): the table plugin completes such a table
   on the change that follows, so its redo gives the completed table (the
   toggle heading spec's recorded "Redo of a paste that holds a table cut
   across its rows").
3. **No toggle is lost** unless the selection took it: for every paste, the
   number of toggles after it is at least the number before, unless the
   selection contains a toggle's start or end, or starts in a title and ends
   past that title. Judged from the selection, not from `toggleCrossing`, so a
   wrong crossing rule cannot excuse itself (this is the check that catches a
   whole-title selection taken as the whole toggle).
4. For **routed** pastes (`toggleTitleDepth(selection.$from) !== null`: every
   selection that starts in a title; decision 2b keeps the toggle for all of
   them):
   - **empty titles**: `emptyTitles(doc) <= emptyTitles(deletionDoc) +
     clipboardEmptyTitles(html)`, where `deletionDoc` is the crossing range
     `[detailsPos, selection.to)` deleted for a crossing selection and
     `deleteSelectionInTitle(state).doc` otherwise, plus, for a closed copy,
     one per `<details>` without a `<summary>` in its HTML (a copy of a
     toggle's body context, closed: ProseMirror gives it the empty title the
     schema requires, so it arrives as the clipboard's own empty-title toggle);
   - **wikilinks preserved**: the multiset of `wiki_link` `raw` values after the
     paste equals that of the document with `[from, to)` deleted plus that of
     the copied range (no link lost, none duplicated);
   - **text preserved**: the multiset of non-whitespace characters after the
     paste equals that of the document outside `[from, to)` plus that of the
     pasted content (the copied range's text, or the plain text), and the pasted
     characters appear in the result in their order (a subsequence). Nothing is
     swallowed by design in this generator: whitespace is the only text a
     routed paste may drop or add (`inlineLine` trims and turns line breaks
     into spaces; an image's alt text, which would add characters, is not
     generated);
   - **swallow bound**: a routed paste whose content holds any non-whitespace
     character always changes the document. The bound is zero: a swallow
     (decision 7's last resort) never happens in the generated cases. Copies
     whose range was empty may change nothing.

Keep the run's time budget (the 15 s guard for three seeds).

### `tests/unit/editor-markdown-paste.test.ts`

The parse-first contract:

- `- x\n- y` into either title kind: the list is a list, the title is `Outerx`,
  the body's head is `- y`, the document holds one toggle and no empty title;
  assert the title does not contain `- x` (the withdrawn regression).
- `1. a\n2. b`, `> q\n> r`, `# h` + a paragraph, a fenced block, a Markdown
  table, `[[Page]]` first, and `**bold**` first.
- Markdown that parses to a toggle (`# x` + `<details>…`) takes the toggle path:
  `x` in the title, the pasted toggle at the body's head; the same Markdown over
  a title-through-toggle crossing selection takes the crossing path (one toggle,
  no empty one, one undo).
- plain text with no Markdown sign (`A\n\nB`) puts `A` in the title and `B` at
  the body's head; a single line still runs into the title; a line holding a
  `[[wikilink]]` into a toggle list's title goes to the body and keeps its edge.
- VS Code's `mode: markdown` HTML with a list.

Decision 10 (with the selection toolbar loaded, as in the app):

- `https://example.com` and `https://example.com\n` as plain text over a
  selection in a toggle heading's title: the selected words are linked to the
  address and stay; no block is added (as on `main` without the newline).
- the same address over a crossing selection: the link paste links the
  selection; the toggle stays, as on `main`.
- the same address at a caret in a toggle heading's title: a link to itself,
  no block added.
- the same address with a trailing newline over a selection in a toggle list's
  title: the address replaces the words as text; one toggle, no block added.
- `foo\n` at a caret and over a selection in either title kind: `foo` runs in,
  the body is unchanged (no empty paragraph), one toggle.

### `tests/e2e/zz-toggle-title-paste.spec.ts` (new)

A writer makes a note, pastes `<p>A</p><p>B</p>` at the end of a toggle list's
title and asserts one `details` with both paragraphs' text and no empty summary;
pastes a Markdown list as plain text and asserts the list and title; selects from
the start of a title through the toggle and past it (a DOM `Range`, then a
dispatched `selectionchange` and a task's wait so ProseMirror adopts it, as a
drag would make), pastes a toggle, and asserts one toggle, no empty summary; then
presses `ControlOrMeta+Z` once, waits for autosave, and asserts the exported
Markdown is the original (and one redo brings the paste back). It also selects
the text of one table cell, copies it with `ControlOrMeta+C` (reading the
editor's clipboard data as the copy event bubbles, so no clipboard permission
is needed), pastes that data into a toggle's title (the cell's text runs in;
one toggle, no table added); selects the whole title of a toggle whose body is
an empty paragraph and pastes plain text over it (the title is replaced, the
toggle stays); and pastes a
closed single paragraph (`<p data-pm-slice="0 0 []">`) into a title (it runs
in). Screenshots are not committed by this spec; the before images above are
the evidence for this PR.

### Manual verification

In `make dev`, paste a list/two paragraphs into a toggle list's and a toggle
heading's title at the start, middle and end of the title; select across a
toggle and paste a toggle; press undo once. The outline and the reader's
disclosure must show the same document, and a saved document must reopen with
the same Markdown.

## Out of scope, recorded

- A first textblock that holds only an image: it is written as its alt text, as
  today; keeping the image node in a toggle heading's title is not taken.
- Making a toggle list's summary hold marks or a `wiki_link` (rejected above).
- Changing any Markdown, the schema, the storage model, or the reader. Empty
  titles remain legal and are still written `<summary></summary>`.
- The composer's loading preview (`MarkdownBase` without the subset), which
  still shows `<details>` as text.
- A slice whose first block is already a headerless `table` node, with no HTML
  transform (a real copy does not produce one): `fillClosedEnds` cannot prepend
  a header, both builds fail `doc.check()`, and the paste is swallowed — not
  dispatched. The table plugin only owns a table that already exists in a
  document; it never sees this slice.

### Related gaps recorded (not this spec)

- **A link pasted or typed over a selection in a toggle list's title loses the
  selected words.** On `main`, selecting `words` in
  `<summary>Outer words</summary>` and pasting a URL replaces the selection with
  the bare address (`<summary>https://example.com</summary>`). The same paste in
  a paragraph, a table cell and a toggle heading's title writes
  `[words](https://example.com)` and keeps the words. `Mod-k` over a selection
  in the same title falls through to the palette. Root cause: `details_summary`
  was `text*` with `marks: ''` (`details-node.ts`), so the link path was skipped
  and ProseMirror's default text paste replaced the selection; the summary
  writer only escaped `textContent`. **Closed by
  `2026-12-08-toggle-title-link-paste-design.md`**, which allows the `link` mark
  and writes a link as raw `<a href="…">words</a>` inside `<summary>` (not
  `[words](url)`, which GitHub draws literally). This work must not change the
  normal in-title path.
- **A copy from the only body row's cell past its table pastes nothing.** For a
  table of a header row and one body row, a copy from inside that row's cell to
  the paragraph after the table is written as a table holding the header row
  only once the table plugin's `transformPastedHTML` has run, and ProseMirror's
  clipboard parse yields an empty slice for it, in any context (a plain
  paragraph as much as a title). No toggle code is involved; a table with two
  body rows pastes as expected. Not fixed here.
- **ProseMirror's paste of a slice open through a table into a textblock outside
  one can throw.** In `replaceRange`, with nothing changed, as on `main`; seen
  with a heading as the target. The toggle paths do not route these pastes.
  Not fixed here.

## Migration and back-compatibility

No migration. The schema, the Markdown dialect, the link index, the reader and
the stored revision format are untouched. A document written by the previous
behaviour (including one with an empty-title toggle that a paste created) opens
and saves as it did. The observable changes are the decisions above: a
multi-block paste into a title keeps one toggle, a heading/list/quote pasted
first becomes the title's text instead of splitting the toggle, and a
title-through-toggle selection is replaced at the toggle's boundary instead of
leaving an empty one. The old body's blocks keep their order under the same
toggle. A copy from inside a table pastes its cells' text, not a table, into a
title or over a crossing selection; a trailing newline in plain text no longer
adds a block; and a selection from a title into its body keeps the toggle and
the body's rest.

## Files expected to change, and the implementation plan

- `src/components/knowledge/editor/editor-core.ts` — load `markdownPastePlugins`
  before `detailsPlugins` (decision 1).
- `src/components/knowledge/editor/details-node.ts` — add `cutDepth`,
  `cutNestedToggleTitle` and `prepareSlice` (closing, table flattening, end
  empties); export `selectionCrossesToggleTitle`, `deleteSelectionInTitle`,
  `pasteBlocksIntoTitle` and `pasteAcrossToggleTitle`; extend `dispatchIfValid`
  with the body-only fallback; restructure `handlePaste`, which declines a lone
  address the link paste takes (decisions 2, 2a–2c, 3, 5, 6, 7, 10).
- `src/components/knowledge/editor/paste-url.ts` (new) — `pastedUrl` and
  `urlPasteLinks`, read by both the toggle plugin and
  `selection-toolbar.ts`'s `pasteUrlOverSelection` (decision 10).
- `src/components/knowledge/editor/selection-toolbar.ts` — the link paste reads
  those two helpers; its behaviour is unchanged.
- `src/components/knowledge/editor/markdown-paste.ts` — call
  `pasteAcrossToggleTitle` for a crossing selection, and `pasteBlocksIntoTitle`
  otherwise, with the parsed slice in the Markdown branch and with the paragraph
  slice in the address/plain-lines branch, before
  `pasteOverBlockRange`/`replaceSelection` (decisions 2 and 6).
- `tests/unit/editor-paste-details.test.ts` — the cases above, including:
  replace the two old tests in
  `pasting a toggle over a selection that starts in a toggle's title` with the
  crossing suite (mid-title now `["Ou", "Title", "Inside"]` with no trailing
  empty paragraph; the "falls through to the default paste" test is gone); add
  the single-paragraph hard-break/image cases; the list-item/following-item/
  root/quote copies and the recorded-behavior case for a copy from inside a
  toggle list's title; the selection-into-the-body cases of decision 2b; the
  exact-end case with an inline endpoint; the in-cell and past-the-table copies
  (decision 2c); the closed single paragraph (decision 2a); the open-slice
  crossing cases; the headerless-table swallow guard; and the seeded run above.
  Update the two "pasting with no toggle into a toggle's title" expectations
  (the Markdown list now stays in the toggle; the header-only HTML table changes
  nothing).
- `tests/unit/editor-markdown-paste.test.ts` — the parse-first cases above.
- `tests/e2e/zz-toggle-title-paste.spec.ts` — new.
- `docs/superpowers/specs/2026-12-05-toggle-heading-design.md` — point the two
  out-of-scope bullets here, and amend in place, with a pointer here, the
  statements this spec supersedes (Follow-up fix 4's "a paste with no toggle …
  goes the way it does on `main`", "if deleting the selection takes the toggle
  … the paste is ProseMirror's own", "nothing is dispatched and the paste is
  ProseMirror's own", "Plain-text and Markdown paste are unchanged", and the
  Verification line "a paste with no toggle into a title, which stays
  ProseMirror's own").
- `docs/images/toggle-title-block-paste/*.png` — committed with this spec, not
  with the implementation.

Order (test first, each step red then green):

1. In `editor-paste-details.test.ts`, write the gap 1 two-paragraph case for
   both title kinds; watch it fail with the split structure above.
2. Add `cutDepth`, route the HTML slice through `pasteBlocksIntoTitle`, remove
   the `containsToggle` early return for titles; make the case green.
3. Add the first-block table cases (including the header-row cut at a slice's
   end and the constructed headerless-table swallow guard) and the single-block
   cases, including the hard-break and image paragraphs that must be routed;
   make them green. If a case would be swallowed, fix the fitter rather than
   loosening the assertion.
4. Add `cutNestedToggleTitle`; add the list-item, following-item, root-toggle
   and quote-wrapped copy tests, and the recorded-behavior test for a copy from
   inside a toggle list's title (the whole toggle goes to the body); make them
   green.
5. Add the gap 2 cases, watch the empty-toggle structure, add
   `pasteAcrossToggleTitle`, replace the two old title-crossing tests, add the
   mid-title→body fitter case and use an inline endpoint at the start of the
   following block for the exact-end case, and make them green with one undo.
6. Reorder the plugins, call the crossing/fitter helpers from
   `markdown-paste.ts`, add the Markdown cases; watch the `- x`/`- y` case fail
   with the raw text before the reorder and pass after.
7. Extend the seeded run (three fixed seeds, the generator and the four
   criteria above: validity, exact undo/redo, wikilinks, text with a zero
   swallow bound), run it red then green.
8. Add the e2e spec; run it; run `make verify`.
9. Update the two old-spec bullets and the superseded unit expectations (the two
   "pasting with no toggle" tests and the two old title-crossing tests) in the
   same change.
10. Review follow-up (decisions 2a–2c, 10 and the open-slice part of 6): add
    each regression case red first — the in-cell copy, the past-the-table copy,
    the open list/quote/table copies over a crossing selection, the closed
    single paragraph, `foo\n` and the address with a trailing newline, the
    selection into the body (reorder) and into a code block (newline) — then
    `prepareSlice`, `deleteSelectionInTitle` and the address decline; then the
    strengthened seeded run.

## Verification

- `npx vitest run --config vitest.config.ts tests/unit/editor-paste-details.test.ts`
- `npx vitest run --config vitest.config.ts tests/unit/editor-markdown-paste.test.ts`
- `npx vitest run --config vitest.config.ts tests/unit/toggle-heading.test.ts`
  (the level guard and the existing title restore)
- `make test-e2e` for `tests/e2e/zz-toggle-title-paste.spec.ts` (isolated DB,
  production build), or directly
  `KM_E2E_PORT=3201 KM_E2E_TEAMS_CLOSED_SERVER=false npx tsx
  scripts/test/e2e.ts tests/e2e/zz-toggle-title-paste.spec.ts`
- `make verify`.
