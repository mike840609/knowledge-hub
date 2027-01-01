# Image rows and viewer implementation plan

**Goal** Implement [image rows, the stepping viewer, its gestures and the picture's sheet on a phone](../specs/2027-01-01-image-rows-and-viewer-design.md).

**Approach** One recogniser for the row comment feeds the reader and the editor. The editor keeps an ordinary paragraph with one attribute, so existing block code carries it. The viewer and the sheet are new files with plain inputs. Shared files get small edits only. Each step starts with a failing test.

## 1. The comment and the reader

- [ ] `src/shared/markdown/image-row.ts` with its type, the fit rule and the remark plugin. Unit tests for every accepted and refused form, hostile text included.
- [ ] Reader: plugin order in `markdown-base.tsx`, the `span`, CSS with the container query. Tests through `MarkdownRenderer` for lists, to-dos, quotes, toggles, block links, links, blocked pictures and review paths.
- [ ] Server side unchanged: unit tests for `projectReviewBlocks` and `extractRevisionReferences`, and one MariaDB test that a saved row records every picture.

## 2. The editor

- [ ] Paragraph attribute, parsing and writing, in `block-links.ts`. Round trips in the rendered editor: no drift with rows, no change without them.
- [ ] `editor/image-row.ts`: the normaliser, the selection rule, typing, input methods, Enter, arrows, Backspace and Delete.
- [ ] Insertion, paste and file drop beside a row, in the rendered editor and in Markdown mode. Turn into keeps the row. Clipboard from the editor and the reader.
- [ ] Row actions and their place in the picture's menu.
- [ ] Browser tests with measured rectangles: editor and reader agree at three column widths, editing keys, Undo, autosave and reopen, a shared page, an input method.

## 3. The viewer

- [ ] Move the viewer to `image-viewer.tsx`, keep its names and behaviour, collect the article's pictures when it opens.
- [ ] Stepping, count, neighbours, focus return, unloaded pictures.
- [ ] `image-gestures.ts` with unit tests, then the stage: pinch, pan, double tap, swipe, cancel, wheel.
- [ ] Browser tests with two real touch points, and the keyboard path on a desktop.

## 4. The sheet

- [ ] `components/ui/bottom-sheet.tsx`, one list of actions for the menu and the sheet, both edits inside the sheet.
- [ ] Browser tests on a phone: every action, closing in each way, focus return, the on-screen keyboard.

## 5. Documents and release checks

- [ ] Design language, image layout spec, maintainer tables, both feature guides, the in-app guide in both languages, changelog.
- [ ] Look at desktop and phone in both themes and fix what looks wrong.
- [ ] Full unit suite, types, lint, build, project check, image integration and browser tests. Record the results in the [verification](../verification/2027-01-01-image-rows-and-viewer.md).
