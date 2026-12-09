# A code block edited where it stands

In the rendered editor a code block has two states. Shown, it is the reader's block
(`InlineCodePreview`): coloured, with the language and Copy in its corner, and not
editable. Pressed (or its `Edit code` button), that block is hidden and the raw
`<pre><code>` takes its place: no colour, the `Language` select under it, and a
`Done editing code` button to go back. Notion has one state: the block is always the
code, coloured while it is typed, with the language and Copy over it. The swap is what
reads as "not like Notion": the block jumps when it is pressed, loses its colour while it
is edited, and asks to be closed again.

The two states were deliberate (`2026-10-20-reader-measure-and-heading-scale-design.md`
§5; `2026-11-15-editor-notion-parity-design.md`, "Not in scope"; 
`2026-11-17-editor-notion-gaps-design.md`, decision 4). This spec replaces them for every
block but a diagram, and is delivered in three parts, each its own pull request.

## Part 1 — one state, coloured while edited

1. **A code block is its code.** Outside a diagram (below), the editor shows the code
   block's own editable `<pre><code>` at all times. There is no rendered copy in its place,
   no `Edit code` and no `Done editing code`; a press puts the caret where it was pressed,
   as in any other block. A long block is shown whole while it is edited, as Notion's is:
   the reader's fold (`Show all N lines`) is for reading, and stays the reader's.
2. **It is coloured as it is typed.** The colour is the reader's: the same highlighter
   (`code-highlight.ts`, lowlight with `HIGHLIGHT_LANGUAGES`), the same `hljs-*` classes and
   so the same `--kh-syntax-*` colours. It is applied as ProseMirror inline decorations,
   which add `class` to spans around the text the document already holds; nothing the
   author wrote becomes markup, and the document and its Markdown are unchanged by it.
   The reader's limits hold: a block over `MAX_HIGHLIGHT_CHARS`, a document past
   `MAX_HIGHLIGHT_DOCUMENT_CHARS`, output nested past `MAX_HIGHLIGHT_DEPTH`, a language the
   highlighter does not have or a grammar that throws leaves the block plain. The budget is
   spent as the reader spends it: a block passed by for its language or its size costs
   nothing, and a block's cost counts the newline Markdown puts after its code. Only a block
   whose text or language changed is coloured again; the rest reuse what they had. A block
   being typed in keeps its colour, moved with the edit, and is coloured again once typing
   pauses (150 ms) and no input method is composing, so no keystroke waits on the highlighter.
3. **The highlighter is still loaded only when it is needed.** It is the same lazy module
   as before (`inline-code-preview.tsx`, loaded once the document holds a fence). Until it
   arrives the code is plain, and it is coloured when it does; typing is never held for it.
4. **The corner is the reader's corner.** The language field and Copy sit over the block's
   top right corner, where the reader shows the language and Copy, so the editor's page
   stays the page it saves (reader-measure spec §5). Notion puts the language at the top
   left; the reader's corner is kept instead, a recorded deviation. Copy copies the code
   as written, without the newline Markdown puts after it, as the reader's does. The corner
   sits over the first line, so while the caret is on that line it steps aside (fades out)
   and comes back when it is pointed at or holds the focus; the caret is never under it, and
   the block keeps the reader's height.
5. **A diagram keeps its two states.** A `mermaid` block cannot be drawn while it is typed
   (it is drawn by the reader's queue, as an image). It is shown drawn, pressing it or its
   `Edit code` opens its code with the corner, and `Done editing code` or Escape closes it,
   exactly as today. A block whose language is changed to or from `mermaid` follows the
   rule for its new language. `Done editing code` does not depend on the corner: where the
   corner's module has not loaded, or cannot, it stands alone in the corner's place.
6. **Escape is unchanged.** In the code, Escape selects the block; on the selected block it
   puts the caret back in it.
7. **The visible block is the code's `<pre>`.** A comment's block handle and the review
   paths take the code's own `pre`, as they did while it was edited; a diagram's drawn copy
   is handled as before.

## Part 2 — the language field and the new-note composer

8. **The language is typed.** The field is a text input with the highlighter's languages as
   suggestions (`<input list>` with a `<datalist>`: the browser filters them as the name is
   typed). It shows the fence's word, or `Plain text` when there is none. A value is taken
   on Enter, on picking a suggestion, or when the field is left. It must be a fence's info
   word — letters, digits and `+ # . _ -`, at most 32 characters — and is written after the
   backticks as typed (a language the highlighter lacks is allowed and stays plain, as in the
   reader). An empty field or `Plain text` writes a fence with none. Anything else is not
   written and the field shows the language again. Escape in the field puts the language
   back and returns to the code. Where the document cannot be written (locked, or not yet
   allowed) the field only reads.
9. **The new-note composer has the same block.** It is given the same code rendering as the
   document page: corner, colour, and a diagram's two states. It loads the module only once
   its draft holds a fence, so a composer opened on a note without code still does not load
   the highlighter.

## Part 3 — keys

10. **Three backticks and Enter make a code block.** In a paragraph holding nothing but
    ` ``` ` and an optional language word, with the caret at its end, Enter turns the paragraph
    into a code block of that language and puts the caret in it. ` ``` ` followed by a space
    already does this (Milkdown's input rule) and is unchanged. Not in a list item's first
    paragraph, where a code block cannot stand in its place: there Enter is the list's Enter,
    as ` ``` ` and a space leaves it.
11. **Select all starts with the code.** `Mod-a` in a code block selects that block's code. A
    second `Mod-a`, with all of it selected, selects the document as before. This already holds
    (`selectAllInSteps` takes a code block as the textblock it is); part 3 adds the test that
    keeps it.
12. **Backspace at the start of an empty code block makes it a paragraph.** With the caret in
    an empty code block, Backspace turns it into an empty paragraph, as it does an empty
    heading. In a code block that holds code, Backspace at its start does not pour the code
    into the block before it: nothing happens, and the code stays a code block.

## Part 4 — code pasted from VS Code, and the last language

13. **Code copied in VS Code pastes as a code block.** VS Code puts the editor's language on
    the clipboard (`vscode-editor-data`, its `mode`). Text copied there that spans more than
    one line, pasted where a block can go (not inside a code block, not in a table cell),
    becomes one code block holding the text exactly as copied, less one trailing newline.
    Its language is the mode's fence word: `typescriptreact` is `tsx`, `javascriptreact` is
    `jsx`, `shellscript` is `bash`, `jsonc` is `json`, `plaintext` is none, and any other mode
    is itself when it is a fence word (decision 8) and none when it is not. It lands as the
    Markdown paste's blocks land (an empty line it is pasted into is replaced; a line with
    text is split). `markdown` is unchanged: it is the Markdown paste (2026-11-19 paste spec).
    A single line is pasted as text, as today, and so is anything pasted inside a code block.
    Notion does the same with code from VS Code.
14. **A new code block takes the last language chosen.** The language last picked or typed in
    a block's field (decision 8), `Plain text` included, or typed after the backticks
    (` ```py ` and Enter or a space), is remembered in this browser (`localStorage`, read
    only if it is a fence word), for this reader alone. A code block the writer makes empty
    and with no language, and is then typing in (` ``` ` and Enter or a space, the slash
    menu), takes it. Nothing else does: a document as opened, a paste, a block moved or
    restored by undo, and a block turned into code with text in it keep the language they
    have. It is remembered nowhere else, and is never written to a document except as that
    new block's fence word. Notion starts a new block in the language used last.

## Not in scope

- Wrapping long lines and a caption: Markdown has no place to keep either.
- A diagram's split view (code and drawing side by side).

## Superseded

- `2026-10-20-reader-measure-and-heading-scale-design.md` §5, "Edit code under each code
  block": now only for a diagram (decision 5).
- `2026-11-15-editor-notion-parity-design.md`, "Not in scope", "`Edit code` before an
  existing code block becomes editable": withdrawn, except for a diagram.
- `2026-11-17-editor-notion-gaps-design.md`, decision 4: now only for a diagram.
- `frontend-design-language.md`, "Editor" (the code block paragraph and the 2026-11-17
  amendment), amended in place to match.
