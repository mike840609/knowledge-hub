# Editor: a formatting bar above the phone keyboard

On a phone Notion puts a row of buttons on top of the on-screen keyboard while a page is being written: the block
menu, bold, italic, lists, to-do, indent and outdent, undo and redo, and a button that puts the keyboard away. A
phone keyboard has no Tab, no ⌘ and no Shift-Tab, so without that row the commands the rendered editor binds to keys
cannot be reached. This spec adds that row to the rendered editor. No command is new: each button runs a function
the editor already runs for a key, the selection toolbar or the `/` list. Nothing stored changes, and the Markdown a
saved document holds is what the same command writes from the keyboard.

## What a phone writer has today

Measured on 2026-12-05 in the real app, Playwright's `Pixel 7` descriptor (Chromium, 412 × 839 CSS px, `hasTouch`,
`isMobile`), on a document page in My Space holding a paragraph and a two-item list:

- `(hover: none) and (pointer: coarse)` matches, and `window.visualViewport` exists. (Emulation has no on-screen
  keyboard: `visualViewport.height` equals `innerHeight`, 839.)
- **Block controls.** A tap in the text focuses the editor ("Content") and the block gutter shows `+` (Add block
  below) and the grip (Move block) beside the caret's block, at 24 × 24 px: `block-gutter.ts` already does this for
  touch (`usesTouch()`, decisions of the 2026-10-14 block controls). `+` inserts an empty line below with the `/`
  list open; the grip opens Turn into, Duplicate, Delete, Move up/down.
- **A caret gives no formatting at all.** With the caret in text (no selection) no toolbar shows. The only toolbar on
  the page is the selection toolbar (`role="toolbar"`, "Formatting"), and it needs selected text.
- **A selection gives the selection toolbar**, floated under the selection at 40 px targets: Turn into, Bold,
  Italic, Strikethrough, Inline code, Link, Clear formatting, Comment. It is drawn over the next lines of text.
- **No indent or outdent.** Tab and Shift-Tab are the only way to nest or un-nest a list item (Milkdown's list
  keymap); a phone keyboard has neither. Nothing on screen offers them.
- **No undo or redo.** ⌘Z / ⌘⇧Z only. (iOS's shake-to-undo does not reach ProseMirror's history.)
- **Lists and to-dos** are reachable only by typing `- `, `1. `, `[] ` at a line's start, by `/` on an empty line,
  or through the grip's Turn into; none of them toggles the item the caret is in off again.
- **Putting the keyboard away** means tapping outside the text.

So the real gaps are: marks with a caret (to type bold next), list toggles at the caret, indent/outdent, undo/redo,
the `/` list from any line, and a way to finish. Add block below, Turn into, Duplicate, Delete and Move are already
on the gutter, and Link, Clear formatting and Comment are on the selection toolbar whenever there is a selection; the
bar does not repeat them.

## Decisions

1. **When it shows.** Only where `(hover: none) and (pointer: coarse)` matches (the gutter's `usesTouch()`, now one
   shared function), and only while the rendered editor is editable and has focus. It is gone on blur, when the
   editor becomes read-only, and in the Markdown source view (the rendered editor is then hidden and blurred, or
   read-only). A desktop, a laptop with a touch screen and a mouse, and a tablet with a hover-capable pointer never
   see it. Built from the DOM inside a ProseMirror plugin, like the selection toolbar, appended to `<body>`.
2. **Where it sits.** Fixed, full width, at the bottom of the *visual* viewport: its top is
   `visualViewport.offsetTop + visualViewport.height − barHeight` (`formatBarTop`, a pure function), recomputed on
   `visualViewport` `resize` and `scroll` and on window resize. When the on-screen keyboard opens, the visual viewport
   shrinks and the bar rides on top of the keyboard; without `visualViewport` it falls back to `innerHeight`. It is
   moved by `top` without a transition, so there is nothing for reduced motion to stop; it fades in with the shared
   `kh-fade-in`, which the global reduced-motion rule already shortens.
3. **The caret is never under it.** After every update that moves the selection or changes the document, and after
   the viewport moves, the caret's rectangle is compared with the bar's top (`caretClearance`, a pure function: the
   pixels the caret's bottom plus an 8 px gap reaches below the bar's top, else 0) and the editor's nearest scrolling
   ancestor (or the page) is scrolled by that much. While the bar shows, the editor carries `data-format-bar`, and a
   bottom margin as tall as the bar, so the last line can always be scrolled above it; that margin and its variable are
   removed again when the bar hides, not only when the editor is destroyed. The selection toolbar (z-index 20, under the
   bar's 30) keeps clear of it too: while the bar shows, its flip and shift middleware carry as bottom padding the
   distance from the *visual viewport's bottom to the bar's own top* (`barInset` in `selection-toolbar.ts`, which reads
   the bar's `getBoundingClientRect().top` rather than its height), so Turn into, Link and Comment are never beneath it,
   and a bar that the visual viewport clamps to its own top is cleared only by whatever room is left, which may be none.
   The bar is placed in the same update that shows it, so that top exists when the toolbar asks. It reads the bar that
   shows (`.kh-format-bar:not([hidden])`), since two editors may each mount a bar.
4. **The buttons, in order.** Each runs an existing command, and nothing else:

   | Button (accessible name) | Runs | Pressed / disabled |
   | --- | --- | --- |
   | Block commands (`/`) | `openBlockListAtCaret` in `slash-commands.ts`: on an empty line the very `openBlockList` the gutter's `+` runs (it writes a plain `/`, whatever marks were stored on the line, as a marked `/` opens no list); after text, writes ` /` (a space first unless one is there) so the inline `/` list opens as when typed (keys spec, decision 7) | disabled with a selection, where `/` opens no list (a heading, a code block, inline code, a link, a line's start before text) |
   | Block actions (grip) | Dispatches `kh:block-actions` on the editor; the block gutter's plugin opens its grip menu for the caret's block (Turn into, Duplicate, Delete, Copy link, Comment, Move up/down) | — |
   | Bold, Italic, Strikethrough, Inline code | `toggleStrongCommand`, `toggleEmphasisCommand`, `toggleStrikethroughCommand`, `toggleInlineCodeCommand`, as the selection toolbar's buttons. At a caret Inline code stores the `inlineCode` mark itself (Milkdown's command does nothing without a range), and holds that mode while typing continues on the line, since code is not an inclusive mark; the mode ends when the caret moves or leaves the line, on Undo or Redo, on blur, and when `/` writes its own `/` on an empty line (which would otherwise be stored as code and close the list) | `aria-pressed` from the selection toolbar's own `markActive` (stored marks at a caret); Inline code is disabled where the caret's block takes no `inlineCode` mark (a code block) |
   | Bulleted list, Numbered list, To-do list | `toggleList` from `notion-keys.ts` (`Mod-Shift-8/7/9`) | `aria-pressed` when the caret's item is that kind (`listKindAt`); pressing again lifts it |
   | Outdent, Indent | Milkdown's `liftListItemCommand` / `sinkListItemCommand` (its Shift-Tab / Tab in a list) | disabled where `liftListItem` / `sinkListItem` would refuse |
   | Undo, Redo | Milkdown's `undoCommand` / `redoCommand` (⌘Z / ⌘⇧Z) | disabled at `undoDepth` / `redoDepth` 0 |
   | Hide keyboard | blurs the text itself, and anything that took the focus instead (the bar's own button after a hardware Tab, a control a node view drew in the text), which hides the bar | — |

   Ruling: Link, Clear formatting, Turn into and Comment stay on the selection toolbar, and Add block below and the
   block menu on the gutter; Indent and Outdent act on list items only (Tab in code and in a table keep their keys).
   Why: those are reached by touch today and two copies of one control on one screen is noise. Cost if wrong: a
   writer who wants a link with a caret selects a word first, as they do now. **2026-12-06:** on a coarse pointer the
   fixed gutter is not drawn (its 50px overlay covered the first characters of every line); Block actions in this bar
   is the same menu at a 44px target. On desktop the gutter is unchanged.
5. **Taps keep the keyboard and the selection.** Every button cancels `pointerdown` and `mousedown`, so focus and the
   ProseMirror selection stay in the text, and runs on `click`. Buttons are `type="button"` (the composer is a form).
   After a command the editor is refocused only if it lost focus.
6. **Accessibility.** `role="toolbar"`, `aria-label="Text formatting"`; every button has an `aria-label` and a
   `title`, and an icon (`aria-hidden`). Mark and list toggles carry `aria-pressed`. The buttons never take focus from
   a tap. The bar is the toolbar pattern: **one tab stop** (a roving `tabindex`: 0 on one enabled button, -1 on the
   rest), Left / Right (wrapping), Home and End move between enabled buttons (a disabled one cannot take focus and is
   skipped), and Escape returns to the text. The bar is appended to the end of `<body>`, so Tab reaches it after the
   rest of the page, not from the text: there is no key from the text to the bar (Alt+F10 is the block actions'). Where
   focus is on a button, the bar stays; a button that becomes disabled under focus hands it back to the text. A
   keyboard press leaves focus on the button (the text is refocused only when nothing in the bar or the text has it).
   This is a way in for a hardware keyboard or switch user on a touch device, not a keyboard shortcut for the editor.
   Each button is 44 × 44 px.
7. **Layout.** Wraps onto a second row when the phone cannot hold every 44px control; nothing is hidden off the
   right edge. Separators stay in the accessibility tree but are drawn away (`width: 0; opacity: 0`) so a rule can
   never stand alone at a row's end. The editor's bottom margin reads the bar's measured height
   (`--kh-format-bar-height`), so the caret can always be scrolled clear of one or two rows. Surface `bg-kh-bg-raised`, a top border `border-kh-border`,
   pressed state `bg-kh-bg-selected text-kh-text`, hover `bg-kh-bg-hover`, all CSS variables from `globals.css`,
   so light and dark both resolve. `z-index: 30`, under the `/` list, the emoji and `@` lists and menus (50), which
   may be drawn over it.

### Amended 2027-01-01: Insert image

A writer with the keyboard open had no way to add a picture: the menu that offers it is above the page. The bar gets
one button more, **Insert image**, after the to-do list. It opens the file picker of the page that hosts the editor,
which on a phone offers the library and the camera. It is one of the frequent buttons, so a narrow phone shows it too,
and it is disabled where the caret's block takes no picture (a code block). It is the one button that runs no command
of the editor: the page owns uploads, so the press is handed to it as `kh:insert-image`, as Block actions is handed to
the gutter. The two rows at 412 px are now full, so the next button has to replace one
([image upload](2027-01-01-image-upload-design.md)).

### Ruling: 44 px targets

The control ladder is 24 / 32 / 40 and the coarse-pointer rule lifts controls to 40 px. The bar's buttons are 44 ×
44 px (`size-11`): the reference's fourth measured button height (§1a), and the size a keyboard accessory row uses on
phones, where every button sits edge to edge and is pressed with a thumb while typing. It is not a new `ControlSize`:
no other control takes it. Cost if wrong: four pixels of height on one surface.

### Ruling: the gutter's 24 px buttons stay as they are (superseded 2026-12-06)

The probe found `+` and the grip at 24 × 24 px on a phone. That is below the coarse-pointer 40 px, but it is a
separate surface with its own layout constraints (it hangs in the text's left margin), and this spec is the bar.
Recorded here as an open item rather than changed. **Superseded:** the review found the 50px fixed gutter at 390
covered the paragraph's first characters and took their taps (`elementFromPoint` on the first letter returned
"Add block below"). On a coarse pointer the gutter is no longer drawn; the bar's Block actions button opens the
same menu at 44px. Block commands is the `/` list, which still inserts a block below when a block is chosen; the
old `+` add-block gesture is not a separate touch control. The desktop gutter and its 24px controls are unchanged.

## Tests

- `tests/unit/mobile-format-bar.test.ts` (jsdom): the bar mounts only with touch + focus + editable; it is gone on
  blur and when read-only, and absent without touch; each button runs its command (bold at a caret stores the mark
  and the next typed text is bold, a list toggles on and off, indent and outdent nest and un-nest, undo and redo,
  `/` opens the list on an empty line and after text, and a plain `/` after Bold on an empty line; Inline code at a
  caret makes the keys typed after it code, and ends when the caret moves, on Undo and on blur; `/` after Inline code on an empty line opens the list with a plain query; Inline code is disabled in a code block); `aria-pressed` follows marks and lists;
  `pointerdown` is cancelled; the roving tab stop, arrow keys, Home, End and Escape; that a press which finds focus
  outside the text returns it except for the two buttons that hand it away (Block actions, Hide keyboard); that Hide
  keyboard blurs the text itself when a hardware Tab parked the focus on the bar, and that hiding takes the editor's
  `--kh-format-bar-height` room away; `formatBarTop`, `caretClearance` and `barInset` as pure functions (the inset
  measured from the bar's top against a fake visual viewport that differs from `innerHeight`, the clamped and
  below-the-viewport cases included), the inset reading the visible bar's top when two are mounted, and `place()` against
  a fake `visualViewport` that differs from the window (it is placed in the update that shows it, follows the viewport's
  bottom, falls back to `innerHeight` without one, and scrolls a covered caret clear by exactly `caretClearance`).
- `tests/e2e/zz-mobile-format-bar.spec.ts`, in a `Pixel 7` context: the bar shows on focus at the bottom of the
  visual viewport and sets its top and the editor's room in the same task that shows it, before any frame, and follows
  a visual viewport that differs from `innerHeight` (emulation has no keyboard, so the test substitutes
  `window.visualViewport`); Bold, Inline code, Bulleted list, Indent and `/` work and the saved Markdown reads them
  back; Hide keyboard removes it; it is absent at a desktop viewport without touch.
