# Import Markdown Into a New Note Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An empty new note offers "Import Markdown file", which fills that same note and leaves the writer editing it.

**Architecture:** `PATCH /api/documents/:id` gains a `filename` body form that runs the existing upload parser and saves through `createRevision`. A small client component picks and reads the file; `EditableDocument` owns the save, because it owns the autosave writer, and adopts the stored result.

**Tech Stack:** Next.js 15 route handlers, TypeScript, React, Milkdown, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-import-markdown-into-new-note-design.md`

## Global Constraints

- Same document, folder and address; no second document, no migration, no new permission, no new dependency.
- Title precedence is the upload parser's: frontmatter → first H1 → file name. Do not write a second parser.
- An import never overwrites text: the server refuses a non-empty current revision.
- Copy, exactly: button `Import Markdown file`, busy `Importing…`. (The `.md, .markdown` hint was removed in the visual polish; see the spec.)
- Visible only when the note is writable, the rendered editor is ready, nothing is recovering, content is empty, and the title is empty or `Untitled`.
- Design tokens only (`frontend-design-language.md`); Tailwind's default type, radius and shadow names compile to nothing.

## Review Focus

1. A request that saved but whose answer was lost: importing the same file again succeeds rather than reporting a conflict (Task 1).
2. A file with frontmatter `title`: later autosaves keep that title and the other metadata (Tasks 1, 3).
3. The note was changed in another tab: the import is refused, the other text survives and appears (Tasks 1, 2).
4. A failed import leaves an editable note, and choosing the same file again works (Task 2).
5. An empty file, or one holding only frontmatter: it imports with the title from frontmatter or file name (Task 1).

---

### Task 1: The import form of PATCH

**Files:**
- Modify: `src/server/authoring-input.ts`, `src/app/api/documents/[documentId]/route.ts`
- Test: `tests/unit/phase5-authoring-input.test.ts`, `tests/unit/phase5-update-route.test.ts`

**Interfaces:**
- Produces: `parseImportDocumentInput(body: unknown): { title: string; markdown: string; metadata: KnowledgeMetadata; expectedCurrentRevisionId: string }`
- Produces: the PATCH answer for a `filename` body: `SavedRevision & { title: string; markdown: string; metadata: Record<string, unknown> }`

- [x] **Step 1: Write failing parser tests**

```ts
describe("parseImportDocumentInput", () => {
  const base = { filename: "notes.md", expectedCurrentRevisionId: "rev-1" };
  it("takes frontmatter, then H1, then the file name as the title", () => {
    expect(parseImportDocumentInput({ ...base, markdown: "---\ntitle: Front\nowner: hr\n---\n# Heading\n" }))
      .toMatchObject({ title: "Front", metadata: { title: "Front", owner: "hr" }, expectedCurrentRevisionId: "rev-1" });
    expect(parseImportDocumentInput({ ...base, markdown: "# Heading\n" }).title).toBe("Heading");
    expect(parseImportDocumentInput({ ...base, markdown: "" })).toMatchObject({ title: "notes", markdown: "" });
  });
  it.each([{ title: "T" }, { autosave: true }, { updateMetadataTitle: true }, { parentId: null }])("refuses %o beside filename", extra => {
    expect(() => parseImportDocumentInput({ ...base, markdown: "x", ...extra })).toThrow(DomainError);
  });
});
```

- [x] **Step 2: Run** `npx vitest run --config vitest.config.ts tests/unit/phase5-authoring-input.test.ts`. Expected: FAIL, `parseImportDocumentInput` is not exported.

- [x] **Step 3: Implement `parseImportDocumentInput`.** Move the upload half of `parseCreateDocumentInput` into a private `parseUploadedMarkdown(record): { title; markdown; metadata }` and call it from both. Refuse the four extra fields with `invalid(...)`.

- [x] **Step 4: Write failing route tests**, with the file's `fakeServices` and `createRevisionMock`:

```ts
it("imports a file into an empty revision, replacing its metadata, as an ordinary save", async () => {
  // current: id rev-1, metadata { keep: "me" }, markdown ""
  // body: { filename: "n.md", markdown: "---\ntitle: F\n---\nBody", expectedCurrentRevisionId: "rev-1" }
  expect(response.status).toBe(200);
  expect(input).toMatchObject({ title: "F", markdown: "Body", metadata: { title: "F" }, expectedCurrentRevisionId: "rev-1" });
  expect(input).not.toHaveProperty("saveMode");
  expect(input.metadata).not.toHaveProperty("keep");
});
it("answers with the title, Markdown and metadata as stored"); // second getCurrentRevision returns id rev-2; the body carries its three values
it("refuses to import over text: 400, createRevision not called"); // current markdown "Mine", id = expected
it("leaves a stale expected revision to createRevision"); // current id rev-9 with text, expected rev-1: createRevision IS called, so a repeated import is its no-op and anything else its conflict
```

- [x] **Step 5: Implement the route branch** when the body is an object with a `filename` key. Read the current revision (`includeArchived: true`, as today); if its `id` equals the expected one and its `markdown` is non-empty, throw `DomainError("INVALID_REQUEST", "This note already has content. Create a new note to import the file.")`. Save without `saveMode`. Read the current revision again and answer with its values if its id is `saved.revisionId`, otherwise the parsed ones (an `AGENT_DOCUMENTS` save adds `metadata.title`).

- [x] **Step 6: Run both test files.** Expected: PASS, existing cases included.

- [x] **Step 7: Commit** `feat(api): import a Markdown file into an empty document`.

### Task 2: The button

**Files:**
- Create: `src/components/knowledge/import-markdown.tsx`
- Test: `tests/unit/import-markdown.test.tsx` (jsdom, set up as in `new-note-arrival.test.tsx`)

**Interfaces:**
- Produces: `canImportInto(content: { title: string; markdown: string }): boolean`
- Produces: `ImportMarkdown({ onImport }: { onImport: (file: { filename: string; markdown: string }) => Promise<void> })`

- [x] **Step 1: Write failing tests**

```ts
it.each([["", "", true], ["Untitled", "", true], [" ", "", true], ["Plan", "", false], ["Untitled", "x", false]])(
  "title %j, content %j → %s", (title, markdown, shown) => expect(canImportInto({ title, markdown })).toBe(shown));
it("passes the file's name and text on"); // onImport called with { filename: "a.md", markdown: "# 標題" }
it("names a file that is not UTF-8 and does not import"); // bytes ff fe fa → "This file is not valid UTF-8 text and cannot be imported."
it("names a file over the limit and does not import"); // "This file is too large (4.0 MB). The limit is 3.5 MB."
it("shows a failed import's reason, and the same file can be chosen again"); // onImport rejects once; role="alert" text; the input's value is "" ; second choice calls onImport again
it("reads Importing… and is disabled while it runs");
```

- [x] **Step 2: Run** `npx vitest run --config vitest.config.ts tests/unit/import-markdown.test.tsx`. Expected: FAIL, module not found.

- [x] **Step 3: Implement.** A `Button` (`variant="secondary" size="sm"`, lucide `Upload` icon) opens a hidden `<input type="file" accept=".md,.markdown">`, as `new-document-form.tsx` does. Decode with `TextDecoder("utf-8", { fatal: true })`. Check size with `markdownTooLarge`/`formatBytes`, skipping recovery files (`isRecoveryFilename`), whose limit the server owns. Show errors with `GovernanceError`. Set no state after unmount.

- [x] **Step 4: Run it again.** Expected: PASS.

- [x] **Step 5: Commit** `feat(editor): add the Markdown file picker for empty notes`.

### Task 3: Fill the open note

**Files:**
- Modify: `src/components/knowledge/editable-document.tsx`, `src/components/help/user-guide-content.ts`, `docs/development/maintainers.md`, `docs/development/maintainers.zh-TW.md`, the spec's Status
- Create: `tests/e2e/zz-import-markdown-note.spec.ts`

**Interfaces:**
- Consumes: Task 1's PATCH answer; Task 2's `ImportMarkdown` and `canImportInto`

- [x] **Step 1: Write the failing end-to-end tests**, opening `/w/<personal>/knowledge/new` and choosing files with `setInputFiles`:

```ts
const FILE = "---\ntitle: Imported plan\nowner: hr\n---\nSee [[Target note]].\n\n| A | B |\n| - | - |\n| 1 | 2 |\n";
test("a new note imports a file and goes on being edited");
// wait for "Cancel empty note"; remember the URL; import FILE
// Title has value "Imported plan"; Content contains "See" and a table; URL unchanged; the button is gone
// type " More" at the end; autosave status "saved"; reload: title, table and "More" remain
// GET /api/documents/<id>/peek: title "Imported plan", markdown contains "[[Target note]]" and not "\\[\\["
test("the button goes when a title or text is typed");
test("a note changed elsewhere refuses the import and shows the other text");
// save text with page.request PATCH after the page opened, then import: an alert shows, and Content comes to hold the other text
```

- [x] **Step 2: Run** `npx playwright test tests/e2e/zz-import-markdown-note.spec.ts --trace off` in the environment `make test-e2e` provisions. Expected: FAIL, no such button.

- [x] **Step 3: Implement `importFile(file: { filename: string; markdown: string }): Promise<void>` in `CurrentDocument`**, in this order:
  1. `flushEditor()`; throw unless `editable`, not composing, and `canImportInto(writer.current)`.
  2. Set an `importing` state that makes `editable` false, then `expected = await writer.saveCurrent()` (a cleared title may be unsaved).
  3. PATCH `{ filename, markdown, expectedCurrentRevisionId: expected }` with `{ notifyMutation: false }`; call `rememberReplacement(expected, saved.revisionId)` even if unmounted, and stop there if `!alive.current`.
  4. Set `currentMetadata.current = saved.metadata`, then `writer.adopt({ title, markdown }, saved.revisionId)`, then `editor.current.replaceMarkdown(markdown)`, with `setFailed(true)` if it throws, as elsewhere.
  5. Do the bookkeeping the writer's `saved` callback does (acknowledged number, saved revision, title and rename event, saved time, local revisions, broadcast, `metadataDirty`). Extract that part of the callback as a function both call, rather than copying it. Then `refreshMetadata()`.
  6. In `finally`, clear `importing`; on success `editor.current.focusStart()` once the editor is editable again.
  7. On `REVISION_CONFLICT`, `router.refresh()` before rethrowing, so the idle editor adopts the newer text.

- [x] **Step 4: Render** `<ImportMarkdown onImport={importFile} />` just above `NoteTemplates`, under the same condition plus `canImportInto(content)`. Keep it mounted while `importing`, although `editable` is false then, or its busy state is lost.

- [x] **Step 5: Run the new spec, then** `zz-reading-writing-flow`, `phase5-authoring` and `zz-wikilinks-composer`. Expected: PASS.

- [x] **Step 6: Document.** Add one line to each language's user guide beside the template line, and this spec and plan to the maintainer guide's canonical table in both languages. Set the spec's Status to Implemented.

- [x] **Step 7: Run** `make verify`. Expected: unit, typecheck, lint and build all pass.

- [x] **Step 8: Commit** `feat(editor): import a Markdown file into a new note`.
