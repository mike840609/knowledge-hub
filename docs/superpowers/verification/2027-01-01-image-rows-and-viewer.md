# Image rows, the stepping viewer and the phone sheet: verification

What was run for [the design](../specs/2027-01-01-image-rows-and-viewer-design.md) and [its plan](../plans/2027-01-01-image-rows-and-viewer.md), and what it showed. Node.js 22, MariaDB 10.11 and Chromium on one Linux machine with four cores. Every browser run has a database of its own.

This is the branch by itself, on `712b5b92`. The branch that joins it with the other image work is checked again separately, and these results do not stand for it.

## The Markdown form, before anything was built on it

| Question | How it was checked | Result |
| --- | --- | --- |
| Does another Markdown reader still show every picture? | The same paragraph through `remark-parse`, `remark-gfm` and `remark-rehype`, without this product's plugins. | Ordinary images in one paragraph, and a comment that shows nothing. |
| Does a comment on a later block still land on that block? | The paths `projectReviewBlocks` makes on the server and the paths the reader writes, for the same documents. | The same path in both, with and without rows, in lists, quotes and toggles. |
| Does the revision record every picture? | `extractRevisionReferences`, and [`image-rows.test.ts`](../../../tests/integration/image-rows.test.ts) against MariaDB, read back through a share link. | All of them, linked ones too. One that is taken out of the document is no longer served. |
| Does a document change by being opened? | The rendered editor opens and saves every form in [`editor-image-rows.test.ts`](../../../tests/unit/editor-image-rows.test.ts). | No change, with rows or without. |

## Automated tests

| Part | Tests |
| --- | --- |
| The comment, the reader and the server's reading | `tests/unit/image-row-markdown.test.tsx`, `tests/integration/image-rows.test.ts` |
| Rows in the editor | `tests/unit/editor-image-rows.test.ts`, `editor-image-row-editing.test.ts`, `editor-image-row-actions.test.ts`, `source-image-row.test.ts`, `tests/e2e/zz-image-rows.spec.ts` |
| The viewer and its gestures | `tests/unit/image-viewer.test.tsx`, `image-gestures.test.ts`, `tests/e2e/zz-image-viewer.spec.ts` |
| The sheet | `tests/unit/bottom-sheet.test.tsx`, `tests/e2e/zz-image-sheet.spec.ts` |

The browser tests measure rectangles instead of comparing pictures: a row has the same column positions and sizes in the editor, in a past version and on a shared page, at a wide, a middle and a phone's column. The two-finger tests send two touch points to Chromium at the same time. Keyboard, mouse and a composed character go through the browser as well.

Two existing tests changed with the behaviour. `style-invalidation.test.ts` lists the selectors that hide the browser's caret, and the caret beside a row is a new one. `dialog-close-button.test.tsx` names the file of the viewer's own Close button, which moved from `markdown-image.tsx` to `image-viewer.tsx`.

## What the checks found, and what changed

| Found | Correction |
| --- | --- |
| The browser drew the caret before a row's first picture under that picture. | The stylesheet draws it beside the picture. |
| Chromium put the first composed character beside a row into the note twice. | The caret goes back into the new line before the editor reads it. |
| Two linked pictures with one address would be written as one link around both. | A space stays between them. |
| The viewer disappeared from a side peek, and the focus with it, when the page around the document was drawn again. | The reader keeps one picture component for as long as it shows a document. |
| At 200% a landscape photo was still a strip across a phone. | A double tap goes on until the picture fills the stage, at most to its own size. |
| A tap on a button within about 300ms of a swipe did nothing: nine of twelve on a test page. Chromium takes the swipe for a fling, and the tap for its end. | The stage takes the finger's movement for itself. None of twelve was lost afterwards. |

## Looked at

Rows, the picture's menu, the viewer and the sheet on a 1280px desktop and a 390px phone, in the light and the dark theme, in a built application with real uploads.

## Final run

Each command on the last source and tests, browser runs with one worker:

| Command | Result |
| --- | --- |
| `npm run test:unit` | 8,992 passed and 3 skipped in 569 files, with 20 seconds for each test (`-- --testTimeout=20000`). With the standard five seconds one test was too slow, see below. |
| `npm run typecheck`, `npm run lint` | No findings. |
| `npm run build` | Succeeded. |
| `node scripts/test/check-project.mjs` | Node pin, direct dependencies and local documentation links are in order. |
| `npm run test:integration -- tests/integration/image-rows.test.ts tests/integration/note-images.test.ts tests/integration/note-image-migration.test.ts tests/integration/note-image-upgrade-040-042.test.ts` | 27 passed in 4 files. |
| `npm run test:e2e --` with the three new specifications and `zz-image-layout`, `zz-image-actions`, `zz-note-images`, `zz-editor-blocks`, `zz-links-and-paste`, `zz-paste-and-links`, `zz-side-peek` | 99 of 99 passed, on a fresh build. |
| The three new specifications six times over on one build | 78 of 78 passed. |

Three tests that were there before failed in earlier runs, while other work used the machine. None of them is the change's:

- `markdown-editor.test.ts`, "keeps cold and replaced long notes byte-identical", took longer than its five seconds in two full runs while other work used the machine. It uses the same processor time on the base commit: 11.2s for the run there and 11.0s here, the mean of five each.
- `zz-image-layout.spec.ts`, "one undo reverses an entire panel edit", presses Home right after a click, and sometimes the key comes before the editor knows its caret. It failed 7 times in 40 on a build of the base commit and 3 times in 15 here. It passed in the final run.
- `zz-note-images.spec.ts`, "image drag shows the paragraph edge", looks at a line that leaves by itself after two seconds. It failed once, then passed 15 times in 15 and in the final run.

## Not verified

- No physical phone. Touch is Chromium's emulated multi-touch, so iOS Safari was not tried at all.
- Only Chromium ran. The on-screen keyboard is a visual viewport made smaller in the test, as a keyboard does it.
- A trackpad pinch in Safari is not read. The buttons and the double click work there.
