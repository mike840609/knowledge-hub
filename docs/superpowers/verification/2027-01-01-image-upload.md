# Image uploads: what was run and what it showed

Covers [Image upload](../specs/2027-01-01-image-upload-design.md): large pictures made smaller in the browser, HEIC photos, a card for each picture on its way, Retry for one that failed, and Take photo. Everything ran on one Linux machine with four cores, Node 22, MariaDB 10.11 and Chromium 159. All pictures are synthetic.

## The HEIC decoder under the production policy

This was the one open question, so it was settled before the design was written, with `next build` and `next start`. `next dev` allows `unsafe-eval` and would prove nothing.

| Question | Answer |
| --- | --- |
| May the page run WebAssembly? | No. `WebAssembly.compile` is refused by `script-src`, which did not change. |
| May a worker from the same origin? | Yes. It follows the policy of its own file, and static files carry only `img-src` and `media-src`. |
| Does `libheif-js` decode there? | Yes: a plain HEIC, a turned one, one whose second picture is the primary one, one in Display P3 and one of tiles, which is how an iPhone stores a photo. |
| What does the build make of the library? | Two static files: `libheif.*.wasm`, 1,456,884 bytes and identical to the package's, and a loader of 88,107 bytes, which the build minifies. `next.config.ts` did not change. |
| When are they fetched? | For the first HEIC. Neither opening the editor nor uploading another format asks for them. |
| Does Chromium decode HEIC by itself? | No, so these runs went through the library. |

`tests/e2e/zz-image-prepare.spec.ts` holds both halves, the refusal in the page and the conversion on the same page, against the production build.

From choosing a file to the first byte sent:

| Picture | Time |
| --- | ---: |
| HEIC, 4,032 × 3,024, 4.2 MB | 3.6 s |
| HEIC, 8,064 × 6,048, 16.9 MB | 12.3 s |
| JPEG, 6,000 × 4,500, 2.7 MB | 1.0 s |

## Checks

These results are for this branch alone, on top of `712b5b92`. The branch that joins it with the other image work is checked again separately.

The code was last changed in `b7240899`. Its parent `4d595386` differs in one thing, the line that shows where a dropped image will go.

| Check | Commit | Result |
| --- | --- | --- |
| Unit tests, with a limit of 20 seconds a test | `b7240899` | 8,947 passed, 3 skipped |
| `npm run build` | `b7240899` | Passed |
| The five browser specs about images | `b7240899` | 63 passed |
| Those and five more: format bar, phone, Markdown import, leaving a new note, typing speed | `4d595386` | 96 passed, 2 failed (below) |
| Four MariaDB files about images | `4d595386` | 32 passed |
| Types, lint and project checks of the whole repository | `4d595386` | Passed. Types and the changed files were checked again for `b7240899`. |

- **The two browser failures.** One was the drop line in the table below. In the other, `zz-image-layout.spec.ts` presses Home in the same moment as its click, and the editor put the cursor back. `tests/e2e/fixtures/editor-caret.ts` already describes that race. Both passed on `b7240899`. The layout test itself did not change, so it can happen again on a busy machine.
- **The limit of 20 seconds.** With the usual 5, one test failed in an earlier run, while others used the machine: `markdown-editor.test.ts`, "keeps cold and replaced long notes byte-identical". Alone and in turns, it took 5.4 seconds on average on `712b5b92` and 5.0 here.

Typing, from the key to the next frame, 95th percentile of 40 keys. The spec allows 50 and 100 ms.

| Paragraphs | `zz-editor-latency.spec.ts` | No cards, three notes | Three cards on screen, three notes |
| ---: | ---: | ---: | ---: |
| 1,000 | 15.4 ms | 16.1 to 17.6 ms | 16.9 to 17.5 ms |
| 10,000 | 48.2 ms | 39.2 to 42.8 ms | 29.3 to 39.1 ms |

The last two columns leave out the first keys. In a note of 10,000 paragraphs the very first took about 0.8 seconds, with cards or without, because `review-paths.ts` takes its comment marks off every block. This change does not touch that code, and it was left alone.

## Found while looking at it

The tests that existed passed before each of these. Every one now has a test that failed first.

| Finding | Correction | Test |
| --- | --- | --- |
| In the Markdown field the key that deleted a card's place was lost: React put the old text back between two listeners of one event. | Tell a lost place in a task of its own, after the edit. | `source-image-insertion.test.ts` |
| A keyboard user who cancelled a card and typed on replaced the whole paragraph, because Escape had selected it. | Put the cursor where the card was. | `pending-images.test.ts` |
| A card in a table cell left the table's add-row bar 101 pixels inside the table. | The bars follow the table's own size. | `editor-table-actions.test.ts`, `zz-image-upload.spec.ts` |
| A failed Replace image, carried to the Markdown view, could be retried there and put the new picture beside the old one. | It loses its place there and says that nothing was replaced. | `use-image-upload.test.tsx` |
| Whether a browser's own decoder turned a HEIC is read from the sides it swapped, and a square has none to swap. | Such a file goes to `libheif-js`, as a half turn already did. | `inspect-image.test.ts` |
| The line that shows where a dropped image will go vanished when the tree beside the text scrolled to the open note. Older than this change; a fuller tree in the browser tests brought it out. | Only a scroll that moves the text takes the line away. | `use-image-drop-line.test.tsx` |

Two screenshots showed a picture in the middle of a word. In 54 runs the card stood where the page showed the cursor every time. The script had pressed End in the same moment as its click, and ProseMirror puts its own selection back just after it gets the focus. The browser tests wait for that now.

## By eye

[Three pictures on their way](../../images/2027-01-01-image-upload/desktop-uploading.png), [one that failed above one that went in](../../images/2027-01-01-image-upload/desktop-one-failed.png) and [the same on a phone](../../images/2027-01-01-image-upload/phone-one-failed.png). Also looked at: the dark theme, the list above the Markdown field, a card in a table, a failed Replace beside the picture it leaves, a refused file, the bar of a picture that is being prepared with and without reduced motion, and the phone's menu with Take photo.

## Not verified

- **One existing browser test needs new words.** `zz-checked-input.spec.ts` was not among the specs that ran. It pastes and drops a PDF and looks for "PNG, JPEG or WebP", and the message now says "PNG, JPEG, WebP or HEIC". That test will fail, and the next one, which checks that no such message appears, no longer checks anything, until both say the new words.
- The other browser specs that cover files this change touches: table controls and dragging, the outline, comments and the user guide. Their unit tests passed.
- Safari and Firefox. Only Chromium ran here. Safari's own HEIC decoder, its JPEG fallback for WebP and the JPEG an iPhone hands to a page were covered with stand-ins at most.
- A real phone. Its camera was played by a file chooser with the events a phone sends when another app covers the page. Time and memory for large photos there are unknown.
- Photos from real iPhones. The fixtures were drawn for the tests and encoded with `heif-enc`. They have what such a photo has: tiles put together by a grid, a turning, and Display P3, each in a file of its own.
- Real screen readers. Names, roles, the live region and the focus were checked in the page.
- A hosted deployment. Vercel serves static files with the headers of `next.config.ts`, which is what the local production server did.
