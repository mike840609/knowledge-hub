# Contextual actions implementation plan

**Goal** Give each object in the [approved design](../specs/2026-12-31-contextual-actions-design.md) consistent mouse, keyboard and touch actions.

**Architecture** Use the existing Base UI primitives and action registry in React. In the Milkdown editor, keep grips with their imperative menus and route image edits through ProseMirror. No changes to storage, grants or URL routing.

## Global Constraints

Use the original target and keep the native menu outside that target. Preserve modified clicks, valid list and SVG markup, language tokens, compact paths, permitted actions and existing confirmation dialogs. Work on a feature branch. Test against isolated data.

### Task 1: Editing handles

- [x] Prove that right-click and Shift+F10 on the block, row and column grips fail to open their actions in Playwright.
- [x] Share the existing open path in block-gutter.ts and table-actions.ts, keeping drag, range and dismissal semantics.
- [x] Run the new tests and existing navigation and drag coverage before committing.

### Task 2: Inline images

- [x] Reproduce the floating text toolbar and missing image actions with uploaded images.
- [x] Use a single occurrence in the rendered editor, a visible menu and an accessible alt text field. Replace via the existing use-image-upload.tsx pipeline. Check the edit target at completion and support undo.
- [x] Verify cancellation, stale targets, same-source occurrences, saving, focus mode, mobile, and native right-click.

### Task 3: Document rows and graph

- [x] Exercise search, archive scope, Insights, both links panels, and graph nodes and rows in Playwright.
- [x] Extract reading actions from action-registry.ts. Reuse the favorite store and runner. Keep preview support scoped to active documents.
- [x] Connect search, Insights, backlinks, inspector, Graph list and SVG. Keep the graph lightweight, including on large sets. Verify the context target and ordinary navigation.

### Task 4: Management and review

- [x] Cover row-specific source, share and comment actions and browser exceptions in Playwright.
- [x] Share each existing menu with its context target. Keep permissions, original links, clipboard handling and confirmations.
- [x] Verify sync eligibility, narrow screens, comment authorisation and keyboard focus.

### Task 5: Verification and review

- [x] Run unit, type, lint, build, database and browser checks. Inspect the UI in both themes at desktop and phone widths.
- [x] Review the branch against the design in a fresh context. Reproduce and fix confirmed problems, then verify the final branch.

## Verification

- Independent review found three high-priority risks. Regression tests now cover a block menu during an upload, a keyboard-selected image under pointer movement and a source confirmation after its state changes.
- All 8,678 unit tests and 1,474 MariaDB integration tests passed, including the opt-in performance checks. Type checking, lint, production builds and project checks passed.
- The local four-group browser run discovered 965 tests. It passed 956 without retries and skipped nine. Separate compact URL and editor benchmark runs passed eight of those nine by test ID. Only the manual user-guide screenshot generator remained skipped.
- Chromium covered both themes at desktop and phone widths. Targeted Firefox and WebKit checks included keyboard controls, preview focus and image changes. Touch and Control-click were simulated.
