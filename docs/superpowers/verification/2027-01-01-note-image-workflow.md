# Images in notes — review and verification

The [design](../specs/2027-01-01-note-image-workflow-design.md) extends the existing editor, reader and MariaDB upload path. The independent review covered `712b5b92..ee37d3f7`. The developer reproduced findings before fixing them and ran regression tests on the fixes.

## Findings

The reviewer identified one high, five medium and one minor issue, and asked for a check on cancelled slash commands in the new-note composer. The clipboard issue also lost layout on reopening, so it was treated as medium. The composer check independently reproduced stale account data and was also treated as medium.

| Severity | Symptom | Correction and evidence |
| --- | --- | --- |
| High | Dragging while replacing a photo could restore the old photo. | Cancel single-photo drags during upload and clear ProseMirror's native drag state. A held replacement returned three images in a two-photo note before the fix. `zz-image-actions.spec.ts` checks both occurrences and the saved result. |
| Medium | Adding a caption invalidated comments on neighboring words. | Keep captions outside the passage text used by the editor and reader. `review-block-anchor-editor.test.ts` and `review-selection.test.tsx` resolve both sides of the image. `find-heading.test.ts` also covers duplicate headings before the editor applies IDs. |
| Medium | A copied block link disappeared when its only photo was moved into text. | Transfer the ID to an eligible paragraph or suppress the move if that would lose a link. `markdown-editor.test.ts` covers conflicting IDs, paragraph edges, reopening and undo. |
| Medium | Markdown formatting became literal punctuation around a moved image. | Use the same delimiter checks for the indicator and drop. Reopen bold, italic and struck-through photos at a valid destination. |
| Medium | A retry could follow an identical image next to the original one. | Track the range occupied by successful uploads. `source-image-insertion.test.ts` covers deletion, replacement, adjacent edits and subsequent batches. |
| Medium | A retry could upload to a position that was now inside code. | Revalidate the intended slot both before the request and before insertion. `zz-image-uploads.spec.ts` counts requests. Unit tests cover both modes. |
| Medium | Unicode line separators pasted from HTML broke the caption and layout after saving. | Normalize pasted and typed captions consistently. Reopen pasted HTML in `markdown-editor.test.ts`. |
| Medium | Cancelling a picker could leave a previously saved `/image` in the account draft. | Flush the composer after invoking the picker. `zz-image-command.spec.ts` waits for the original account save, cancels, checks the account and reloads. |

A full unit run also exposed an upload cleanup effect tied to the identity of the toast callback. It repeatedly reset state when the callback was recreated. `image-upload-lifetime.test.tsx` verifies that a callback change retains the failed file and switching documents releases it. All three editable document suites then completed normally.

Additional browser checks caught a stale native drag after moving a photo, Firefox reporting the link as the source of a photo drag, and retries disrupted by unrelated uploads. The tests also cover a small touch viewport, the original browser menu, resizing and shortcut navigation.

## Upload limits

The server continues to validate files independently. Test uploads included a transparent PNG larger than 4 MiB and a rotated JPEG. Assertions check the real request size and inspect the stored WebP dimensions, alpha and metadata. For oversized originals, the browser inspects up to 1 MiB of headers before allocating a bitmap. An image with unusually large metadata may require a smaller copy.

## Verification

After review, Chromium passed all 32 cases in the image actions, slash commands, moves, tools and upload suites. WebKit and Firefox each passed the eight selected replacement, drag, draft and retry regressions. Touch checks used browser emulation. The [English guide](../../features.md) and [Traditional Chinese guide](../../features.zh-TW.md) include screenshots of the running application.
