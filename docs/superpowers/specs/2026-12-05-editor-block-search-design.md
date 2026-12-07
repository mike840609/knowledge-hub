# Editor: search the block's actions

A Notion writer presses a key on a block, types a few letters of what they want ("dup", "head", "delete") and
presses Enter. The Hub has every one of those actions already in a block's grip menu, but only by pointer, or by
`Alt+F10` and arrowing through two menus (Turn into is a second level). This spec adds one flat, searchable list of
the same actions, reached from the keyboard. No action is new, and nothing stored changes: each entry runs the
function the grip menu runs.

Notion binds this to ⌘/. Here ⌘/ already toggles the Markdown source view (`editable-document.tsx`,
`document-composer.tsx`, `form-keys.ts`), with a tooltip, `aria-keyshortcuts` and tests. Taking it would break a
shortcut people use today, so the list opens on **Mod-Shift-K** instead (decision 1).
*(Amended 2026-12-08 by `2026-12-08-editor-block-menu-nested-indent-design.md`:
`Mod-/` in the rendered editor now opens the block actions menu; the search stays on Mod-Shift-K, and the
source toggle keeps `Mod-/` from the source field, from focus on the page, and on the toolbar button.)*

## Decisions

1. **Opening.** `Meta+Shift+K` or `Control+Shift+K`, with focus in the rendered editor, opens the list for the block
   the controls would act on: the one `Alt+F10` names (the chosen block, else the nearest list item, else the
   top-level block) or, when that block is part of a block range, every block of the range. The key is matched by
   `matchesShortcut`, which compares every modifier, so `Mod-K` (links, quick search) is not affected and this key
   is not seen as it. It is claimed only inside the editable rendered editor: the reader, the read-only stand-in
   and the Markdown source view never reach it. It does nothing while composing text (IME). Shift-K is
   not bound by the browsers or by macOS; Firefox's Web Console (`Ctrl+Shift+K` on Windows and Linux) loses it
   inside the editor, which is accepted.
2. **The list.** One popup in the block menu's look (`kh-block-move-menu`) with a search field above a listbox. It
   is drawn beside the block like the grip menu. The field is a combobox (`aria-label="Search block actions"`,
   `aria-controls`, `aria-activedescendant`); the list is a `listbox` of `option`s. Focus stays in the field.
3. **Entries.** The grip menu's actions as one list, in its order: Duplicate, Delete, Copy link to heading or Copy
   link to block, Comment, Move up, Move down, then one `Turn into <kind>` for each of Turn into's entries
   (`TURN_OPTIONS`: Text, Heading 1, …). An entry that is not possible is not listed, where the grip menu draws
   it disabled: Move up on the first block, a Turn into the block already is (or cannot take), Comment where there is
   no comment, no heading or block link where none is offered. For a range the same rules the range's menu has
   apply (Copy link to heading is not offered; Turn into is listed only when every block can take it).
4. **Filter.** The query is split on spaces; an entry is listed when every term is found in its label, ignoring
   case. An empty query lists everything. No fuzzy matching, no aliases: the labels are the vocabulary, and
   `Turn into Heading 1` is found by "head", "heading 1" or "turn 1". When nothing matches, the list says
   "No matching actions" (a polite live region) and Enter does nothing. The first entry is highlighted whenever
   the list changes.
5. **Keys.** ↓ / ↑ move the highlight, wrapping at the ends; Enter runs it; Escape closes the list and returns
   focus to the editor with the selection it had; Tab does the same (as the grip menu's Tab). A click on an entry runs it; a
   press outside the popup closes it. The shortcut again, with the list open, closes it.
6. **Running.** An entry runs the very function the grip menu's button runs (`runDuplicate`, `runDelete`,
   `runTurn`, `moveBy`, comment, copy link), so a range is acted on as a range, one undo step, and the live region
   reports it as it does for the menu ("Block duplicated", "3 blocks turned into heading 1"). The list closes first
   and the focus returns to the editor, where the action leaves it.
7. **Both ways in stay in step.** The grip menu and the list build from one set of action functions in
   `block-gutter.ts`; `tests/unit/editor-block-search.test.ts` asserts that every action the grip menu offers for a
   block is a list entry for it, so a new action cannot be added to one and not the other.
8. **Announcing it.** The editor's `aria-keyshortcuts` becomes `Alt+F10 Meta+Shift+K Control+Shift+K` and its
   `aria-description` "Press Alt+F10 for block actions, or Control+Shift+K to search them." (the second sentence
   names Control on every platform, as the description names no platform elsewhere).
   *(2026-12-08: it also names `Meta+/ Control+/`, which opens the menu itself; see
   `2026-12-08-editor-block-menu-nested-indent-design.md`.)*
9. **The pointer does not steer it.** While the list is open the pointer moving over other blocks, leaving the editor,
   or a pane resize neither moves the block the entries act on nor closes the list; focus leaving the controls
   (for example to the quick-search palette) closes it.
10. **Not over another list.** The list does not open while the slash list, the `[[` list, the `@` list or the emoji
   list is open: they keep their keys, and ⌘⇧K is ignored (not queued). The find bar takes focus out of the
   editor, so the key never reaches it.

## Out of scope, recorded

- Page-level actions (share, move, archive) and navigation: that is the command palette (`⌘K`).
- Recently used entries, fuzzy matching, aliases ("remove" for Delete) and nested menus.
- A block menu on touch: a device with no hover already gets the controls beside the focused block; this is a
  keyboard path.
- Changing ⌘/ (Markdown source). It keeps its key.
  *(2026-12-08: in the rendered editor it now opens the block actions menu; it still toggles the
  Markdown source from the source field, from focus on the page, and on the toolbar button. See
  `2026-12-08-editor-block-menu-nested-indent-design.md`.)*

## Verification

- Unit (jsdom, `tests/unit/editor-block-search.test.ts`): the key opens the list for the caret's block and for a
  range; the entries for a paragraph, a heading, the first block, a block with a comment hook and a link hook; the
  filter; ↑/↓ wrap; Enter runs Duplicate and Turn into; Escape and Tab return the focus; a no-match query; the key is
  ignored while composing and while another popup is open; read-only editors never open it; parity with the grip
  menu.
- E2E (`tests/e2e/zz-editor-notion-keys.spec.ts`): in a real document, `Control+Shift+K`, type "head", Enter turns
  the paragraph into a heading, and the saved Markdown has `#`. With the rendered editor focused, `Control+/` opens
  the block actions menu (2026-12-08); the toolbar button still shows the Markdown source, and
  `tests/e2e/zz-inline-editing.spec.ts` holds the source field's `⌘/`.

### Slash shortcut for Duplicate (2026-12-06)

The slash menu also offers Duplicate in an Actions group, searchable as
`/duplicate` or `/複製`. Choosing it duplicates the current paragraph or list
item using the grip's Duplicate action. Remove the command and its single
inline space separator before copying. Keep other text, marks and nested items.
The caret starts in the copy. One Undo removes the copy and leaves the clean
original. Dismissing the menu keeps the typed text under the usual slash rules.

### Slash shortcuts for Turn into (2026-12-06)

The slash menu's Actions group offers Turn into to-do, heading 1–3 and quote.
Type `/turn todo`, `/turn heading` or `/turn quote`, or use `/轉為待辦`,
`/轉為標題` or `/轉為引用`. Heading defaults to level 1. A level can be
specified with `/turn h2`, `/turn heading 2` or `/轉為標題2`.

Choosing an action anywhere in a paragraph converts it in place. In a list,
the same lossless conversions offered by the grip apply to the current item.
The action removes the query and its single inline separator and preserves
the inline content on both sides, including marks and links. The caret
stays at the command's offset in the converted text. One Undo restores the
clean original and its caret. Ordinary inline insertion commands such as
`/todo` continue to create a block below the current one.
