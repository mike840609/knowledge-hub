# Note image review and regression checks

The initial review covered the [editable note image design](../specs/2026-12-30-note-images-design.md) on `492c306`. Three rounds identified 4 high, 13 medium and 2 low severity findings. All were addressed. No critical finding was identified. The integration with the newer personal workspace and named recipient model is covered separately below.

## High severity

| Failure | Correction | Regression evidence |
| --- | --- | --- |
| Revoked access could be combined with a later revision, folder move or image publication. | Read the grant, membership, document scope, revision and bytes in one read-only snapshot. Use the normal writer transaction for the view counter. | `tests/integration/note-images.test.ts` interleaves commits on two MariaDB connections. `pool-isolation.test.ts` verifies subsequent writes after commit and rollback. |
| Rich HTML transfers could persist a shared thumbnail URL or embedded bytes. | Reject those image sources during DOM parsing and retain surrounding content. | `tests/unit/markdown-editor.test.ts` and `tests/e2e/zz-note-images.spec.ts` cover rich paste and drop. |
| Native text paste or drop could insert the thumbnail grant even when the HTML image was rejected. | Check text and URI transfers before the browser inserts their contents. Keep file uploads on the bounded upload path. | `zz-note-images.spec.ts` uses Chromium's clipboard, checks the selected text, and exercises URI drops and ordinary paste. |
| Duplicating an H1 containing a code example could turn a private image reference into a shared picture. | Serialize the new title as text and carry forward only actual image nodes. | `tests/unit/duplicate-document.test.ts` and `tests/integration/note-images.test.ts` check that a real image remains accessible and a code example grants no access. |

## Medium severity

| Failure | Correction and verification |
| --- | --- |
| The draft source changed between upload and save. | Reject a displaced upload owned by the author in the same workspace. Integration tests cover rename, archival and retry without revealing anyone else's draft. |
| A delayed upload wrote into a newly adopted remote revision. | Invalidate the upload when adopting the revision. The browser test delays delivery of a real upload response until the editor refreshes. |
| A delayed upload wrote into replacement text. | Track edits on both sides of the caret and reject deleted anchors, including full replacement without a `beforeinput` event. |
| Markdown drops used the previous caret or broke an existing image. | Hit-test the drop and snap to the nearest image boundary. `source-image-insertion.test.ts` also covers reference images and a leading BOM. |
| A batch split a heading or table row. | Insert images inline and check that the content on each side stays in the same block or cell. |
| The renamed copy lost a picture from its opening H1. | Preserve original Markdown for real images and their enclosing link where applicable. Read the copied image through a new share link. |
| A rejected paste deleted selected text. | Ignore a transfer consisting of empty wrappers after image rejection. Verify both single and multiple wrappers. |
| Converting a paragraph to a code block or a disclosure dropped pictures. | Disable lossy actions and keep text-only conversions available. Verify paragraphs, lists, quotes and partial selections. |
| Shortcuts and automatic code formatting bypassed the menu checks. | Protect code conversions and inline serialization. Verify multi-block selections, fences and backticks. |
| Editor anchors omitted image alt text. | Include alt text in editor and outline lookups. Check repeated headings and pane-scoped navigation. |
| A mixed wikilink and image heading took a later heading's anchor. | Include the raw wikilink in both the editor decoration and its DOM fallback. |
| A queued request could validate content using the time before its grant expired. | Check expiry after loading the grant inside the snapshot. Tests advance a controlled clock while the read waits. |
| A snapshot fixture widened a literal option to a boolean. | Keep the option literal and verify with TypeScript. |

## Low severity and additional checks

Image extraction handles character references. Saving a revision and reindexing use the same document-link candidate rule. The composer reuses its existing CommonMark parser for cursor offsets and keeps the reader's Markdown stack out of the initial bundle.

This release stores normalized bytes in MariaDB. Removing the last image reference from a document's current revision ends shared access through that document. Retained history and unsaved drafts can still need the bytes. Automatic reclamation and bundling binaries in Markdown or ZIP exports are outside the design.

## Initial verification on the earlier workspace model

The test runs used Node.js 24.19.0, MariaDB 10.11, Chromium and the example configuration's `KM_IMPORT_MAX_MARKDOWN_FILE_BYTES=3670016`. The application and company SSO production builds succeeded. Test databases were isolated and cleaned up by the runners.

| Check | Result |
| --- | --- |
| TypeScript, ESLint and `git diff --check` | Passed |
| Unit tests | 4,020 passed in 333 files |
| MariaDB integration tests | 989 passed in 99 files |
| Four Team-enabled Playwright groups | 512 passed, 6 mode-specific skips, 0 failed, 0 flaky |
| Personal-only Playwright run | 16 passed, including the 5 personal-only cases and all 11 note image cases |
| User guide screenshot run | 1 passed with output in a temporary directory |

`scripts/test/verify-e2e-shards.mjs` verified the four discovery manifests and reports. Matching test IDs across all runs confirmed a pass for each of the 518 distinct browser cases. The personal-only and screenshot runs reused the local production build with separate databases and servers.

The SSO build still warns about `jose` using `CompressionStream` and `DecompressionStream` on the Edge Runtime. The local SSO identity and workspace governance tests passed. No hosted deployment was tested.

## Integration with personal workspaces

The port to `b29c7a1e` uses migration 042. Tests on MariaDB 10.11 covered fresh databases, upgrading from 041 with existing Folder Sync metadata and running migrations again. All 28 cases in `note-image-migration.test.ts`, `note-images.test.ts` and `pool-isolation.test.ts` passed together. They cover recipients removed during a read, all three share scopes, page locks acquired during decoding, renamed Notes, folder destinations, draft recovery and rollback.

The pre-merge review and browser checks added these regressions.

| Finding | Correction and coverage |
| --- | --- |
| A thumbnail grant could become part of a title or the temporary fields of a new note. | Reject sensitive text and URI transfers in those fields. Preserve ordinary URLs, literal percent signs and TypeScript annotations. |
| A URL beside Markdown image syntax could change whether the destination was actually an image. | Use the reader's GFM parser for clipboard and source positions. Check bare URLs, code, links and intervening edits. Load the parser separately from the initial composer bundle. |
| A sidebar link could silently cancel a pending insertion. | Keep the note open until the upload finishes or the writer cancels. Notify the writer if browser Back interrupts insertion. |
| Recovery into Notes could fail on an image from a different source. | Copy only the author's own images within the same workspace and remap actual destinations transactionally. An ordinary save still rejects displaced uploads. |
| A duplicate could lose live wiki links in its title. | Preserve the original heading markup where possible. Keep complete references below a shortened title. Verify literal examples stay inert. |
| The phone header lost space for the title. | Keep the file picker in Document actions on narrow screens. Keep the toolbar button in focus mode, which has no such menu. |

The [original editor](../../images/2026-12-31-note-images/editor-before.png) and [editor after upload and reload](../../images/2026-12-31-note-images/editor-after.png) show the same synthetic note in Chromium at 1320 × 930. The uploaded image is the repository's [sample workspace graph](../../../public/sample-wiki/tour/graph.png).
