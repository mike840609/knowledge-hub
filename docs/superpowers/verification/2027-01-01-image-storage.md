# Image storage verification

Checks of the [image storage design](../specs/2027-01-01-image-storage-design.md) on Node.js 22.24, MariaDB 10.11.14 and Chromium 159, in a production build unless a line says otherwise.

## Automated tests

| Check | Commit | Result |
|---|---|---|
| `npm run test:unit` | `91eed6f6` | 8,818 passed, 3 skipped, **8 failed** in 3 files |
| Those 3 files again | `1290b3a8` | 41 passed |
| `npm run typecheck`, `npm run lint` | `1290b3a8` | No findings |
| `npm run test:integration`, all 87 files | `13dcc0ec` | 1,381 passed |
| `npm run test:integration -- <file>` for the files below | see below | Passed |
| `npm run test:e2e -- <34 files> --trace off` | `1290b3a8` | 258 passed, 2 skipped, **2 failed** |

The branch that joins this with the other image changes gets a full run of its own. What is open until then:

**Unit.** The 8 failures were expectations that had not followed the change: a page asks for the sizes of its images, deleting images takes the exclusive Workspace lock, and the text search has a new pattern. `1290b3a8` corrects them and changes only tests and documents. The full suite was not repeated after it.

**Integration.** The full suite last ran when only the sizes were built, not after the library, the clean-up, the storage page and the export. Since then these files ran, with their number of tests:

| File | Tests | Server code it ran on |
|---|---|---|
| `image-cleanup` | 46 | The final code |
| `image-copies`, `make-image-copies`, `image-library`, `export-images` | 5, 1, 5, 4 | The final code |
| `note-images`, `personal-workspace-rollout` | 24, 4 | `7c38f3fb`, before the limit for keeping a copy went from 75% to 50% |
| `image-storage` | 2 | `c7a15b54`, before the page and the export |
| `image-storage-migration` | 1 | `798a6de2`; the migration has not changed since |

**Browser.** The 34 files are the 4 new ones and those that touch images, paste, downloads, sharing, navigation or the composer. Both applications the run builds, with and without SSO, were built without an error; `npm run build` was not run by itself. The two failures:

- `zz-note-images.spec.ts:222`, "image drag shows the paragraph edge…": the line that shows where the image will go had disappeared before its style was read (`toHaveCSS`, element not found). Repeated alone, the test passed 40 times out of 40. This change does not touch that line. Any scroll clears it, as it did before, and the page tree scrolls to the open note by itself. `b7240899`, which comes with the other image changes, fixes it.
- `zz-toggle-title-link.spec.ts:118`, "follows the link without toggling the disclosure…": it opens `https://example.com`, and the network of the machine it ran on refuses that host (403 from its proxy). The new tab opened and showed the browser's error page, `chrome-error://chromewebdata/`. What the test checks after that did not run.

The 2 skipped tests are both in `personal-workspace.spec.ts` and need `KM_E2E_COMPACT_URLS=true`. One of them downloads the My Space export, so that it has not been run against the streamed file. `zz-image-export.spec.ts` downloads and unpacks the same export.

## Sizes

16 photographs and 24 screenshots of this product, put through the upload pipeline of this branch:

| | Original | 320 | 1080 | 1680 | Added by the copies |
|---|---|---|---|---|---|
| Photographs, average | 338 KB | 9 KB | 49 KB | 101 KB | 42% |
| Screenshots, average | 42 KB | 4 KB | 14 KB (8 of 24 kept) | 31 KB (6 of 24 kept) | 38% |

What a shared page loads for an image in the column (`zz-image-sizes.spec.ts` reads `currentSrc` and the requests): 1080 on a desktop screen at 1x, 1680 at 2x, 1080 on a phone at 3x, and 320 for an image set to 25%. The original follows only when the image is opened.

## Unused images

Each rule was broken once in the code to see a test fail, then put back. At least one test failed every time:

- Saved versions no longer count (4 tests failed), or the last use (6).
- The search distinguishes upper and lower case (14), finds only the first id of a text (2), leaves out feedback reports or the metadata of a folder preview (2 each), or takes a text it cannot search for one without ids.
- The drafts of this browser are ignored (2).
- Showing an image leaves no mark of use (2), or waits for a lock.
- The drafts, the Sources or the Workspace are not locked, the drafts are locked after the Workspace, or the Workspace only shared.
- The search has no time limit, or a limit of 0 turns it off.
- A preview stops at 200 images that are all kept.

The races run on two MariaDB connections in both orders: a save that commits first keeps the image, and a save that comes later is refused because the image is gone.

Time, with 3,000 uploads, 2,030 documents and 100 MB of text, 90 MB of it in 30 documents full of addresses that look like an upload's:

| | |
|---|---|
| A page of the library, the first and the 62nd | 40 to 55 ms |
| Totals, as on Insights | 54 ms |
| Image storage page: totals and the ten largest documents | 115 ms |
| Preview of unused images | 1.0 to 1.3 s |
| Deleting 100 images, with the locks held | 1.1 s |

This check found a real fault. The first version of the search listed whole ids one after the other. Uploads of one time begin alike, so a 3 MB text of such addresses took 9 s for 500 ids, and the preview ran out of its 20 s. The pattern now spells out the shared beginnings once: 0.06 s for the same text.

## Downloads

- A My Space of 46 documents and 37 images gave a file of 15.3 MB. `unzip -t` and Python's `zipfile` found no error, and each of the 67 relative addresses led to a WebP file that exists. `zz-image-export.spec.ts` repeats this in a browser without a network: it opens the unpacked files and compares what is drawn.
- With the last image deleted from the database while the file was being sent, `curl` ended with error 18 (transfer closed), `unzip` reported a missing central directory and Python refused the file.
- The whole export runs on a pool of one connection (`export-images.test.ts`), which shows that none is held between two images.

## Screens

Library, Image storage, the confirmation, the document menu and Home's export menu were looked at in a desktop window and at the width of an iPhone 13, in the light theme, and the library and Image storage in the dark one as well.

## Not checked

- **Vercel.** The export is streamed, but no run on Vercel shows that its limits on a response and on running time let a large one through.
- **The container image.** There is no Docker daemon here. The script for older images was run as the bundle the image holds, not inside the image.
- **Safari and Firefox.** They load sizes from the list in `sizes`, which is tested as text, not in the browser. Safari on a phone sends no event before its own image menu, so that menu acts on the size on screen.
- **Unpacking on Windows and macOS.** Names are plain UTF-8, marked as such, and hold no character either of them refuses. Info-ZIP and Python read them.
