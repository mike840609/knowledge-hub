# Editor: indenting a range of list items inside a quote, callout or toggle

A run of list items inside a quote, a callout or a toggle body could not be
indented together: the grip menu never offered Indent or Outdent for it. This
spec closes that gap without changing what is stored. Every action still writes
Markdown through the rendered editor, and a wikilink is still written back as a
wikilink.

**Decision recorded with it: the block menu keys do not change.** The block
actions menu is opened by `Alt+F10` (and the searchable list by `Mod-Shift-K`,
`2026-12-05-editor-block-search-design.md`), as before. `Cmd/Ctrl+/` stays the
page-level Markdown source toggle everywhere, as
`2026-11-18-editor-source-and-title-design.md` and the design-language contract
say. An earlier draft of this change also bound `Mod-/` to the block menu in the
rendered editor; it was withdrawn because it split one learned shortcut into
two meanings by focus.

## 1. Batch indent and outdent inside a quote or a toggle body

`changeListRangeIndent` (#418) already moves a run of sibling list items one
level in one undo step, keeping their contents and checked states. It reads the
same sequence `sequenceOf` gives for any nested list, and it works on a quote's
or a toggle body's items. What failed was keeping the range: the range plugin
anchored on the block Escape would choose, and `selectedBlockPos` deliberately
refuses a list item inside a quote, callout or toggle (`isBlockItem`: "there the
container is the block"). The range was therefore cleared on the transaction
that followed it, so the grip menu never saw a group and never offered Indent or
Outdent.

Decision:

1. **A range's anchor may be a list item of a nested sequence.** `chosenBlock`
   (`block-range.ts`) accepts a node-chosen list item that `sequenceOf` returns,
   even when an ancestor is a quote, callout or toggle. Escape still chooses the
   container there; the range is made by Shift-clicking the grips (mouse
   block-range spec) or by the range's own keys once an item is chosen.
2. **The gutter acts on the block `chosenBlock` names, whatever the range's
   size.** `selectedBlock` (`block-gutter.ts`) takes `chosenBlock` instead of
   `selectedBlockPos`, so the grip menu, its live region and Indent/Outdent act
   on every item of the run. It must not depend on the range having two or more
   blocks: after Shift-ArrowUp then Shift-ArrowDown the range is one item again,
   the item is still node-selected, and Delete, Duplicate and Turn into act on
   that item, not on the quote, callout or toggle around it.
3. **Nothing changes for top-level lists.** A whole list still cannot be
   indented (there is no previous sibling to sink under), Outdent at the
   outermost level is still disabled (it would unwrap the items into
   paragraphs), and adjacent lists of different kinds still refuse the range.
   Indent and Outdent remain one undo step each and keep task checked states.

Rejected: making every list item inside a quote a block of its own for Escape
too. That would change what Escape selects in a quote, a callout and a toggle's
body, which the block-unit spec records as deliberate ("the container is the
block"). The range is a narrower permission: it only exists while an item is
node-selected.

## Test plan

- Unit (`tests/unit/editor-block-gutter.test.ts`): a quote's list range indents
  and outdents, one undo step each, with the range kept and the selected item
  unchanged; a reversed task range inside a toggle body indents, keeps checked
  states, and undoes in one step; top-level behavior, adjacent lists of
  different kinds and outer-level Outdent are unchanged. A range widened over a
  quote's list and narrowed back to one item (`Before / > Intro / > - A / > - B /
  After`, B chosen, Shift-ArrowUp, Shift-ArrowDown): the menu's Delete,
  Duplicate and Turn into act on B only.
- E2E (`tests/e2e/zz-editor-nested-list-indent.spec.ts`): the same indent and
  undo in a real document, read back as Markdown; and the narrowed range with
  `Alt+F10`, Move block, Delete leaves the quote with Intro and A, and Before
  and After.
- Screenshots under `docs/images/editor-nested-list-range-indent/`: a quote's
  list before and after batch indent (range selected).
