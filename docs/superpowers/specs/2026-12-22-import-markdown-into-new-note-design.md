# Import a Markdown file into a new note

| | |
|---|---|
| Date | 2026-12-22 |
| Status | Implemented |
| Amends | `2026-09-16-phase-5-human-authoring-design.md` (upload), `2026-09-28-document-composer-design.md` (upload lived only on the creation form) |
| Contract | `frontend-design-language.md` |

> **Amended (2026-12-27):** a page with a title and no text takes a file too, and keeps its title (`2026-12-27-new-document-titles-and-places-design.md` §9).

## Why

Someone who already has a `.md` file should see, at the moment they create a note, that they can bring it in and go on editing it in the Hub.

Single-file upload exists, but only at the bottom of the `?compose` form. "Create document" creates an empty note at once and opens the editor, so the normal path never shows it. Folder import is a different thing: a sync whose content is read-only in the Hub.

## Approaches

| | Trade-off |
|---|---|
| **A. In the empty note (chosen)** | Seen by everyone who creates a note, whichever entry or shortcut they used. The file must fill a note that already exists, so the update API needs an import form. |
| B. Beside "Create document" | Reuses today's upload unchanged. Missed by anyone who presses Create or `C`, and easily confused with folder import. |

Rejected within A: creating a second document from the file and archiving the empty one. It leaves an archived "Untitled" behind for every import and changes the document's identity under the reader.

## Behaviour

```text
Untitled
Write here…

↑ Import Markdown file
▤ Start from a template
x Cancel empty note
```

The ways to start are one list: ghost buttons of one size, each led by a 14px glyph on the text's left edge, 4rem below the top of the prompt. The first build used an outlined small button with the extensions beside it, 12rem down; it read as a stray control among two other styles. The file picker already filters by extension.

Start from a template was a disclosure holding outlined buttons and a second disclosure with a form, which pushed Cancel down as it opened. It is a menu now, as Notion and Linear offer templates: the three built-in ones, the reader's own, New template… in a dialog, and Remove template in a submenu with Undo. Where templates are kept (this browser, per workspace) and how one is inserted did not change. A new template may no longer take a built-in one's name, since the menu would show two alike.

- The button shows only in a writable note, in the rendered editor, whose content is empty and whose title is empty or "Untitled". Typing either hides it. A note started from a broken link has a title, so it does not show there.
- It opens the browser's file picker: one file, `.md` or `.markdown`.
- The file fills **this** note: same document, same folder, same address. No other document is made.
- Title: frontmatter `title`, then first H1, then file name. Frontmatter is taken out of the text and stored as the revision's metadata. This is the upload parser, not a second one, so recovery files (`.kh-recovery.md`) work too.
- While it runs the button reads "Importing…" and the note takes no typing.
- On success the writer is in the editor, with the caret at the start of the content.
- On failure the reason appears under the button and the note stays empty and editable: not UTF-8, too large (the 3.5 MB document limit), unreadable frontmatter, locked, network. A note changed elsewhere is no longer empty, so its new text appears and a toast says the file was not imported.
- The import is an ordinary saved version, not an autosave, so the text as imported stays in History.

## API

`PATCH /api/documents/:documentId` accepts a second body form:

```json
{ "filename": "notes.md", "markdown": "…", "expectedCurrentRevisionId": "…" }
```

- Exactly one of `title` and `filename`. `autosave` and `updateMetadataTitle` are refused with `filename`.
- The answer is the usual saved revision plus `title`, `markdown` and `metadata` as stored, because the server resolved them.
- Refused with `INVALID_REQUEST` when the expected revision's content is not empty: an import never overwrites text, whatever the page showed. A stale expected revision is `REVISION_CONFLICT`, as for any save.
- The file's metadata replaces the empty revision's.
- It writes through `createRevision`, so authorization, page lock, source ownership, link index and audit are those of any save. No migration and no new permission.

## Non-goals

Drag and drop, several files at once, uploading images the file refers to, importing into a note that has content, and removing the upload on the `?compose` form (still the way out when creation fails).

## Tests

- Unit: the body form, title precedence, metadata, the non-empty refusal, conflicts; the button's visibility rule and each failure message.
- End to end: Create document → import a file with frontmatter, a wikilink and a table → the same address shows its title and content, a reload keeps them, one more edit saves, and the wikilink is still a link in the saved Markdown (the rendered-editor rule in `CLAUDE.md`).
