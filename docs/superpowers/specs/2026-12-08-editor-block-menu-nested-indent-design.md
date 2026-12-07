# Editor: block actions on Mod-/ and list ranges inside quotes and toggles

Two gaps left by the block-unit work. A run of list items inside a quote or a
toggle body cannot be indented together, and the block actions menu is reachable
from the keyboard only through `Alt+F10` and two menus (or `Mod-Shift-K` for the
searchable list). This spec closes both without changing what is stored: every
action still writes Markdown through the rendered editor, and a wikilink is
still written back as a wikilink.

This spec amends:

- the "Out of scope, recorded" entry on `Mod-/` in
  `2026-11-20-multi-block-selection-design.md`;
- `2026-12-05-editor-block-search-design.md` (it recorded `Mod-/` as the source
  toggle and chose `Mod-Shift-K` instead);
- the design-language contract's block-controls and Markdown-source sections;
- `2026-11-18-editor-source-and-title-design.md`'s tooltip sentence.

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
   accepts a node-chosen list item that `sequenceOf` returns, even when an
   ancestor is a quote, callout or toggle. Escape still chooses the container
   there; the range is made by Shift-clicking the grips (mouse block-range spec)
   or by the range's own keys once an item is chosen.
2. **The gutter acts on that range.** `selectedBlock` takes the range's anchor
   when the selection already is one of the range's blocks, so the grip menu,
   its live region and Indent/Outdent act on every item of the run.
3. **Nothing changes for top-level lists.** A whole list still cannot be
   indented (there is no previous sibling to sink under), Outdent at the
   outermost level is still disabled (it would unwrap the items into
   paragraphs), and adjacent lists of different kinds still refuse the range.
   Indent and Outdent remain one undo step each and keep task checked states.

Rejected: making every list item inside a quote a block of its own for Escape
too. That would change what Escape selects in a quote, a callout and a toggle's
body, which the block-unit spec records as deliberate ("the container is the
block"). The range is a narrower permission: it only exists while it is drawn.

## 2. `Mod-/` opens the block actions menu in the rendered editor

Ruling: while the rendered editor has focus, `Mod-/` (`Meta+/` or `Control+/`)
opens the block actions menu at the caret — the same menu the grip opens and
`Alt+F10` reaches: Turn into, Duplicate, Delete, Copy link, Comment, Move, and
Indent/Outdent for a list range. `Alt+F10` and `Mod-Shift-K` keep their
meanings.

The shortcut is focus-dependent, because `Mod-/` is also the Markdown source
toggle on the document page:

- **Rendered editor focused and writable, on the document page:** the page-level
  listener and the press-area capture listener let the key through; the block
  gutter's `handleKeyDown` claims it, opens the menu, and prevents the `/`
  character from being typed.
- **Markdown source field focused:** the page-level listener lets the field
  keep the key, and the press-area listener still toggles back to the rendered
  editor. `tests/e2e/zz-inline-editing.spec.ts` holds this.
- **Focus on the page, outside the editor** (for example `<article>`, where a
  click can leave focus): the page-level handler still toggles source, as
  before.
- **Read-only rendered editor:** the gutter does not claim the key; the page's
  existing behavior stands.
- **In a table cell:** `Mod-/` defers to the table's controls, exactly as
  `Alt+F10` does there; the block actions menu does not open. This is a
  deliberate difference from a paragraph, matching the table rule, and a unit
  test holds it.
- **The new-document composer:** the menu key is opt-in per editor
  (`RenderedEditor.blockMenuKey`, default false, passed by
  `editable-document.tsx` only). The composer never sets it, so its form-level
  `Mod-/` still switches rendered ⇄ source through `useFormKeys`, and its
  button still advertises the key. A test opens `/knowledge/new?compose`,
  focuses the rendered editor and presses `Mod-/`, expecting the Markdown
  field.

While the block menu (or the gutter's `role="group"`) has focus, `Mod-/` is
the menu's: the page-level handler lets the key through instead of switching to
the source behind it.

Rejected: rebinding the Markdown source toggle to another key (for example
`Mod-Shift-M`). `Mod-/` is the source switch's learned shortcut, the toolbar
button needs a key a keyboard user can learn, and the composer keeps `Mod-/` for
its own rendered/source switch. Making the key focus-dependent keeps the
shortcut on the surface where each meaning is unambiguous: the source field and
the page keep the toggle, the rendered text gets the block menu. The toolbar
button remains the pointer's way to the source, and its tooltip shows `⌘/` only
while the source field is open.

## Accessibility

- The editor's `aria-keyshortcuts` becomes
  `Alt+F10 Meta+/ Control+/ Meta+Shift+K Control+Shift+K`; its
  `aria-description` says "Press Alt+F10 or Control+/ for block actions, or
  Control+Shift+K to search them." (it names Control on every platform, as the
  existing description does).
- The menu is the existing `role="menu"` with `aria-label` "Block actions", its
  items `role="menuitem"`, and focus lands on Turn into. Escape closes it and
  returns to the text; Arrow keys move between items; the live region reports
  the action as it already does.
- The gutter's add and grip titles name `Ctrl+/` beside `Alt+F10`.
- The source toggle carries `aria-keyshortcuts` and the `⌘/` tooltip only while
  the source is open, so it never promises a key that now opens another menu.

## Test plan

- Unit (`tests/unit/editor-block-gutter.test.ts`): a quote's list range indents
  and outdents, one undo step each, with the range kept and the selected item
  unchanged; a reversed task range inside a toggle body indents, keeps checked
  states, and undoes in one step; top-level behavior, adjacent lists of
  different kinds and outer-level Outdent are unchanged; `Mod-/` opens the menu
  at the caret, prevents the slash, focuses Turn into, does nothing in a
  read-only editor, does not open over the slash list, and does not open in a
  table cell.
- Unit (`tests/unit/editor-block-search.test.ts`): the editor advertises the
  new shortcut and description.
- E2E (`tests/e2e/zz-editor-notion-keys.spec.ts`): `Control+/` in the rendered
  editor opens the block menu; the toolbar button still opens the source.
  `tests/e2e/zz-inline-editing.spec.ts` continues to prove `ControlOrMeta+/`
  still toggles source from the source field and the page.
  `tests/e2e/document-composer.spec.ts` proves the new-document composer keeps
  `Mod-/` for its own rendered/source switch, and that the inline page's source
  button plus the source field's key still round-trip.
- Screenshots under `docs/images/editor-block-menu-nested-indent/`: a quote's
  list before and after batch indent (range selected), and the caret in a
  paragraph before (source) and after (`Mod-/` opening Block actions).
