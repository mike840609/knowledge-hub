# Creating a document: the Notion page habit

A new note is already created and opened in the editor as soon as it is asked
for (`new-note-starter.tsx`). A 2026-11-17 audit pressed Create the way a Notion
writer does and found five places where it still answers differently. This spec
decides each and amends the design-language contract. Nothing stored changes.

> **Amended (2026-12-27):** the starter has the document page's own frame and prompt, a document a broken link names starts in
> its text, a refused folder can be left out, and the hover `+` reads "Create document here" (`2026-12-27-new-document-titles-and-places-design.md`).

## Decisions

1. **The Notes source's `+` is always in sight.** Notion's new-page button does
   not wait for a hover, so this one no longer does either. The folder button
   beside it still shows on hover (`.kh-row-action`).
2. **A folder row has its own `+`, on hover.** It runs the folder's existing
   **New document here** action. Its accessible name is
   "New document in ‹folder›". It takes no tab stop, because the row's menu
   already offers the action to the keyboard.
3. **What is typed straight after Create becomes the title.** Two moments have
   no field with focus: the new-note page is still loading, and the editor is
   still mounting. Keys typed in either were lost, which kept only the tail of
   the title, such as "iately" from "Typed immediately".

   - **The buffer.** `typing-ahead.ts` keeps what is typed where no field has
     focus from the press until the starter's fields take over: plain
     characters, spaces, Enter (which ends the title and starts the body) and
     Backspace, with the title capped at 512 characters. Every entry starts it:
     the sidebar `+`, Home's button and its `C` key, and the action runner,
     which covers the palette, row menus and the folder `+`. A field that
     still has focus as it starts, such as the palette's search while the
     palette closes, loses it (the starter's own fields keep it, so an IME
     goes on composing there), and a closing dialog hands focus back to no
     field. Keys typed into another field or a contenteditable are that
     field's. Untaken after ten seconds, it stops and forgets what it kept.
   - **The starter page.** While the note is being made, the title and body
     accept edits. Enter in the title moves focus to the body. The buffer
     keeps both fields through the gaps where neither has focus.
   - **On arrival.** The editor takes the title and body, puts the caret after
     the text in the active field, and autosaves. An active composition in
     the starter finishes before the page opens the editor. When navigation
     has already started, the editor keeps the last visible composition text.
   - **A menu closing as the page arrives (2026-12-26).** A row's menu hands
     focus back to its button just after the starter or the editor has put
     the caret in the active field, when both happen in one commit. The arriving
     field takes it back at once (`arrival-focus.ts`).
   - **On failure.** Both fields remain visible and editable. Retry opens the
     same draft after creation succeeds. The new-document form can also
     open it as a separate draft in the current tab.
   - **Separate visits.** Each visit starts a create request. Replaying the
     effect on a mounted starter keeps the same request.
   - **A plain click only.** A modified click (a new tab or window) starts
     nothing, so the tab left behind keeps its keys.
   - **Not kept, recorded.** An IME composes only into a focused field. In
     the gaps with no field (before the starter draws, and between it and the
     editor's title) nothing composes, and an IME layout's raw keys may be
     kept as Latin letters.
4. **A saved title names the document in the tree at once.** A save that
   changes the title fires `kh:document-renamed` on `window`, and the tree
   shows the new label over its server items until the next server tree
   replaces them. Before, it waited for the 30-second metadata refresh, so the
   tree said "Untitled" after the title had been typed and saved. This makes
   no refetch: an inline save stays free of page traffic
   (`zz-inline-editing.spec.ts`). The breadcrumb and the tab follow on the
   usual refresh.
   - **Amended 2026-12-28.** The label was held by the tree component, which
     lost it when a source was closed and opened again, and the Favorites and
     Recent menus never had it. A save now writes its title into the sidebar's
     trees (`renameInSourceTrees` in `source-tree-cache.ts`), and every list
     drawn from them has it. There is no `kh:document-renamed` event any more.
   - **A page that is left.** A save that ended after the page was left told
     nobody, and leaving cancelled the 30-second refresh: the sidebar and
     Home's Recent kept the old title until a reload. The title is now written
     into the trees then, too, and the page the reader went to is refreshed
     once, after the last save and once the page's recovery draft is cleared:
     Home lists a page that has a draft under Drafts, not in Recent, and a
     refresh sent beside the clearing now and then found it there. Only a title that the rest of the Hub has not
     shown yet causes this; leaving after writing makes no extra request.
5. **One name, one hint.**
   - **The button.** Home's button reads **Create document**, the name the
     sidebar, the palette and the `C` key already use. It used to read
     "New note".
   - **The empty-document hint.** An empty document now reads "Write, or
     press / for commands". The old hint, "Write here. Start with # to name
     the document.", came from before the title field existed.

## Out of scope, recorded

- An empty note left behind stays, as an empty Notion page does. Removing it is
  a delete, and documents are never deleted (CLAUDE.md, lifecycle).
- A keyboard shortcut beyond `C` on Home and the palette's Create document:
  browsers keep `Mod-n` for a new window.

## Verification

- `tests/unit/typing-ahead.test.ts` covers the buffer: characters, Backspace,
  modifiers, fields, Enter, and the new-note address.
- `tests/e2e/zz-creation-flow.spec.ts` covers:
  - the `+` drawn at rest;
  - a title typed straight after the press, a trailing space kept, and one
    typed after Create document in the palette;
  - Enter during the hand-over landing the caret in the body;
  - the tree naming the document right after the save;
  - the folder `+`;
  - the empty-document hint.
- The existing keyboard-shortcut, authoring, row-action, explorer and organize
  e2e specs.
