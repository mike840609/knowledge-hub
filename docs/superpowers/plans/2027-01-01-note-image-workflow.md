# Note image workflow implementation plan

**Goal** Deliver the [seven selected improvements](../specs/2027-01-01-note-image-workflow-design.md) using the existing Markdown, editor, reader and upload boundaries.

## 1. Caption storage and display

- [x] Add failing Markdown round trip, reader, clipboard, hostile text and source insertion cases.
- [x] Extend the shared image comment, editor schema and MarkdownImage. Run the focused Vitest suites.

## 2. Author controls and preview

- [x] Reproduce missing caption editing, quick alignment and zoom in Playwright.
- [x] Reuse the reader preview and the editor's image targeting, placement, history and menu. Verify keyboard, pointer, touch, resizing and persistence.

## 3. Moving an image

- [x] Test position mapping, refusal and undo, and exercise real dragging and the insertion indicator.
- [x] Share the upload hit test and draw the line outside the editor. Move one existing node in a single transaction. Verify drags never post an image and text drags still work.

## 4. Browser file preparation

- [x] Test file validation, resizing, cancellation and compression limits before implementation.
- [x] Add a bounded file preparation step to the common upload path. Verify a large photo through the real server and recheck server validation.

## 5. Batch recovery

- [ ] Reproduce a failed middle file, mixed formats, individual retry, cancellation, stale targets and replacement.
- [ ] Adapt the upload hook and insertion anchors for successful subsets and ordered retries. Verify in both Markdown and rendered modes.

## 6. Image slash command

- [ ] Cover matching, chooser activation, cancel, inline insertion and undo.
- [ ] Wire the existing picker into the rendered editor's command list for both note entry points. Recheck slash navigation.

## 7. Review and verification

- [ ] Update both feature guides and the design language. Inspect desktop and touch layouts and cross-browser behavior.
- [ ] Review the entire branch independently. Reproduce and fix material findings with regression tests.
- [ ] Run type, lint, unit, integration, build, browser and project checks. Record verification.
