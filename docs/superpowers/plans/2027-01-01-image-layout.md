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
- [ ] Run unit, integration, browser, type, lint and project checks and record the results.
