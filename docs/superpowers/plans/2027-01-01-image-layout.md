# Image layout implementation plan

**Goal** Implement [resizing and alignment](../specs/2027-01-01-image-layout-design.md) for each image in an editable note.

**Approach** One validated Markdown extension for both React Markdown and Milkdown. Reuse the editor's image target, transaction, history and autosave paths. Keep the existing URL and asset policy.

## 1. Document model and reader

- [x] Exercise valid and malformed markers, Markdown round trips, clipboard, wiki links, same-file occurrences, asset references and source insertion.
- [x] Extend the editor image schema and the reader in markdown-base and markdown-image with shared parsing and sizing. Cover linked images, old notes and the shared image URL policy.
- [x] Run focused Vitest checks for parsing, editing and rendering.

## 2. Author controls

- [x] Reproduce the missing controls with Playwright against the baseline.
- [x] Add keyboard and touch friendly size presets, slider, alignment and reset to Image actions. Preserve existing image commands and focus.
- [x] Show two pointer grips, bounded proportional preview, cancellation and one undo step. Reject stale edits.
- [x] Exercise autosave, reopen, undo, replacement, source mode, narrow screens, actual reader and shared and historical content.

## 3. Review and release checks

- [x] Update both feature guides. Inspect at phone and desktop sizes in both themes.
- [x] Review the branch independently against the design, reproduce issues and verify fixes.
- [x] Run unit, integration, browser, type, lint and project checks and record the results.

## Verification

- Independent review found five issues of medium severity and one of low severity. Regression tests cover reader clipboard data, Markdown drop positions, cell widths, scrolling, undo after a title edit and controls on small or tall images. All six were fixed. The full browser run also caught a regression in the maximum width of table text. Full cell width now applies only to paragraphs with a saved or previewed image layout.
- All 8,717 unit tests and 1,478 MariaDB integration tests passed, including the opt-in benchmarks. Type checking, lint, the offline production build and project checks passed.
- Four local CI groups verified 984 distinct browser test IDs. 975 passed without retries and nine were skipped by default. Separate runs covered five compact URL tests, three editor benchmarks and the share section of the manual screenshot generator. Full guide capture exposed an unrelated stale source count and label. A separate test-only patch produced all 24 screenshots in an isolated copy.
- The 19 image layout tests passed on both Chromium and WebKit. Firefox passed the 16 desktop cases. Touch was emulated. Native menus on physical mobile devices were not verified.
