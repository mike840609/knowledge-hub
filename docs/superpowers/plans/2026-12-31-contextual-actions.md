# Contextual actions implementation plan

**Goal** Give each object in the [approved design](../specs/2026-12-31-contextual-actions-design.md) consistent mouse, keyboard and touch actions.

**Architecture** Use the existing Base UI primitives and action registry in React. In the Milkdown editor, keep grips with their imperative menus and route image edits through ProseMirror. No changes to storage, grants or URL routing.

## Global Constraints

Use the original target and keep the native menu outside that target. Preserve modified clicks, valid list and SVG markup, language tokens, compact paths, permitted actions and existing confirmation dialogs. Work on a feature branch. Test against isolated data.

### Task 1: Editing handles

- [ ] Prove that right-click and Shift+F10 on the block, row and column grips fail to open their actions in Playwright.
- [ ] Share the existing open path in block-gutter.ts and table-actions.ts, keeping drag, range and dismissal semantics.
- [ ] Run the new tests and existing navigation and drag coverage before committing.

### Task 2: Inline images

- [ ] Reproduce the floating text toolbar and missing image actions with uploaded images.
- [ ] Use a single occurrence in the rendered editor, a visible menu and an accessible alt text field. Replace via the existing use-image-upload.tsx pipeline. Check the edit target at completion and support undo.
- [ ] Verify cancellation, stale targets, same-source occurrences, saving, focus mode, mobile, and native right-click.

### Task 3: Document rows and graph

- [ ] Exercise search, archive scope, Insights, both links panels, and graph nodes and rows in Playwright.
- [ ] Extract reading actions from action-registry.ts. Reuse the favorite store and runner. Keep preview support scoped to active documents.
- [ ] Connect search, Insights, backlinks, inspector, Graph list and SVG. Keep the graph lightweight, including on large sets. Verify the context target and ordinary navigation.

### Task 4: Management and review

- [ ] Cover row-specific source, share and comment actions and browser exceptions in Playwright.
- [ ] Share each existing menu with its context target. Keep permissions, original links, clipboard handling and confirmations.
- [ ] Verify sync eligibility, narrow screens, comment authorisation and keyboard focus.

### Task 5: Verification and review

- [ ] Run unit, type, lint, build, database and browser checks. Inspect the UI in both themes at desktop and phone widths.
- [ ] Review the branch against the design in a fresh context. Reproduce and fix confirmed problems, then verify the final branch.
