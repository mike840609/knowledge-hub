# Reader Typography (Notion Reading Rhythm) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give rendered documents a Notion reading rhythm: body 16/26, 4px block rhythm, a 30/24/20/17/16 heading scale, a 40/700 page title, quotes in the text colour and prose links in the text colour.

**Architecture:** Almost everything is one shared class string, `MARKDOWN_PROSE`, plus the type tokens in `tailwind.config.ts`; the reader, the rendered editor, the stand-in and the shared page all wear it, so each change lands on all four. The editor's own rules in `src/app/globals.css` (opening H1, links, to-do box) are changed in step with it.

**Tech Stack:** Next.js 15, Tailwind CSS 3 (replaced scales), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-reader-typography-notion-design.md`

## Global Constraints

- Tailwind's `fontSize`, `margin` and `padding` scales are **replaced**. Margin steps are `0`, `px`, `0.5`–`6` (max 24px); `mt-7`/`mt-8` compile to nothing. `design/contract` (ESLint) forbids arbitrary `text-[…]`, `m*-[…]`, `p*-[…]`; arbitrary geometry (`border-l-[3px]`, `top-[6px]`) is allowed.
- Colour only from CSS variables (`kh-*` utilities); no new colour token.
- The reader must never pass HTML through; no change here touches rendering logic, only classes.
- Shell: `unset -f node npm npx pnpm; export PATH="$HOME/.nvm/versions/node/v24.6.0/bin:$PWD/node_modules/.bin:$PATH"`. The worktree starts without `node_modules`: run `npm ci` once. Print exit codes explicitly (`; echo EXIT=$?`), never trust a piped exit code.
- Unit: `npx vitest run --config vitest.config.ts <file>`. Typecheck: `node node_modules/typescript/bin/tsc --noEmit`. Lint: `npm run lint`. E2E: `make test-e2e` (or `npx playwright test <spec>` against its provisioned DB); `make browsers` once.
- Commit messages end with `Claude-Session: https://claude.ai/code/session_01N59NaiPmSUienLJWYmELy1`.

## Review Focus

1. **Callouts in the editor are `blockquote[data-callout]`.** The new quote rule must not give them a 3px text-coloured rule; they keep their 2px kind-coloured one. Pinned in Task 3.
2. **The stand-in → editor handoff must move nothing** (2026-11-25 decision 1). Margins collapse differently in ProseMirror if any rule lands on only one side; the existing handoff e2e (`zz-editor-blocks`) is re-run in Task 5.
3. **A to-do's box is placed for a 28px line.** At 26px it sits 1px low unless moved. Pinned in Task 1.
4. **An emptied opening H1** (`#` alone) must not keep the title scale in a way that breaks the meta line (2026-11-25 review fixes). Re-run `zz-meta-single` in Task 5.
5. **A link inside bold text** must stay bold after `font-medium` goes. Pinned in Task 4.

---

### Task 1: Body, block rhythm and heading scale

**Files:**
- Modify: `tailwind.config.ts:41-48` (fontSize)
- Modify: `src/components/knowledge/markdown-prose.ts:14`
- Modify: `src/app/globals.css` (`.kh-editor li[data-item-type="task"]::before` `top: 7px` → `6px`; `::after` `top: 9px` → `8px`)
- Test: `tests/unit/markdown-prose.test.ts`, `tests/unit/design-tokens.test.ts`, `tests/e2e/zz-reader-measure.spec.ts`

**Interfaces:**
- Produces: font size tokens `reading` = `["16px", { lineHeight: "26px", letterSpacing: "-0.011em" }]`, `display-lg` = `["30px", { lineHeight: "38px", letterSpacing: "-0.02em" }]`. `subheading`, `display`, `heading` unchanged.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/markdown-prose.test.ts`, replacing the "heading scale" `it.each`, the semibold `it.each`, "tells h3 from h2…" and "has a 17px heading step…":

```ts
it.each([
  ["h1", "text-display-lg", "mt-6"], ["h2", "text-display", "mt-6"], ["h3", "text-heading", "mt-5"],
  ["h4", "text-subheading", "mt-4"], ["h5", "text-reading", "mt-4"], ["h6", "text-reading", "mt-4"],
])("sets %s in %s with %s above and mb-1 below, semibold", (level, size, above) => {
  expect(classes).toEqual(expect.arrayContaining([`[&_${level}]:${size}`, `[&_${level}]:${above}`, `[&_${level}]:mb-1`, `[&_${level}]:font-semibold`]));
});
it("no longer sets h3 medium", () => expect(classes).not.toContain("[&_h3]:font-medium"));
it("keeps 4px between blocks of text", () => {
  for (const tag of ["p", "ul", "ol"]) expect(classes).toContain(`[&_${tag}]:my-1`);
  expect(classes).not.toContain("[&_p]:my-3");
});
it("sets body text 16 on 26", () => expect(fontSize.reading).toEqual(["16px", expect.objectContaining({ lineHeight: "26px" })]));
it("has a 30px h1 step on the 2px grid", () => expect(fontSize["display-lg"]).toEqual(["30px", expect.objectContaining({ lineHeight: "38px" })]));
it("centres a to-do's native box on a 26px line", () => expect(classes).toContain("[&_li.task-list-item_input]:top-[6px]"));
```

Keep "sets no heading in a UI size smaller than body text" and the replaced-scale test as they are. In `design-tokens.test.ts`, nothing names font sizes beyond the canary; leave it.

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run --config vitest.config.ts tests/unit/markdown-prose.test.ts; echo EXIT=$?`
Expected: failures on the new cases, `EXIT=1`.

- [ ] **Step 3: Implement**
  - `tailwind.config.ts`: `reading` → 16/26; add `display-lg` beside `display` with a one-line comment (`// h1 in a document: Notion's 30px (reader typography spec §3)`); update the `subheading` comment (now `h4`).
  - `markdown-prose.ts`: headings per the table above (`[&_h1]:text-display-lg`, `[&_h1]:mt-6`, `[&_h1]:mb-1`, … all `font-semibold`; drop `[&_h3]:font-medium`, `[&_h4]:text-reading`); `[&_p]:my-1`, `[&_ul]:my-1`, `[&_ol]:my-1`; `[&_li.task-list-item_input]:top-[6px]`.
  - `globals.css`: the editor's drawn box `top: 6px`, check mark `top: 8px` (centred on 26px: (26−14)/2, (26−10)/2).

- [ ] **Step 4: Run, expect PASS**

Run: `npx vitest run --config vitest.config.ts tests/unit/markdown-prose.test.ts tests/unit/design-tokens.test.ts; echo EXIT=$?`
Expected: `EXIT=0`.

- [ ] **Step 5: Update the e2e** `tests/e2e/zz-reader-measure.spec.ts`: add `"# One", "", LONG, ""` after the opening paragraph of `MARKDOWN` (not first, so it is not the title), measure `h1` too, and assert `sizes` `{ h1: 30, h2: 24, h3: 20, h4: 17, h5: 16, h6: 16 }`, `body` 16, and the body `lineHeight` 26. Add a rhythm check: for `h2`, `nextElementSibling.top − h2.bottom` < `h2.top − previousElementSibling.bottom`.

- [ ] **Step 6: Run it**

Run: `npx playwright test tests/e2e/zz-reader-measure.spec.ts; echo EXIT=$?`
Expected: `EXIT=0` in the editor, the revision reader and the shared page at 1440 and 1920.

- [ ] **Step 7: Commit** `Reader: body 16/26, 4px block rhythm, a 30/24/20/17/16 heading scale`

---

### Task 2: The page's own title, 40/700

**Files:**
- Modify: `tailwind.config.ts` (add `document-title`)
- Modify: `src/components/knowledge/document-header.tsx:173`, `editable-document.tsx:705`, `document-composer.tsx:702,708`, `new-note-starter.tsx:149`, `shared-reading.tsx:44`
- Modify: `src/app/globals.css:302-311` (opening-H1 rule)
- Test: `tests/unit/design-tokens.test.ts`, `tests/e2e/document-composer.spec.ts:28`, `tests/e2e/zz-reader-measure.spec.ts`

**Interfaces:**
- Consumes: Task 1's tokens.
- Produces: token `document-title` = `["40px", { lineHeight: "48px", letterSpacing: "-0.02em" }]`; every listed title uses `text-page-title sm:text-document-title font-bold` (replacing `font-semibold`).

- [ ] **Step 1: Failing tests.** `design-tokens.test.ts`: `expect(theme.fontSize["document-title"]).toEqual(["40px", expect.objectContaining({ lineHeight: "48px" })])`. `document-composer.spec.ts:28`: `toHaveCSS('font-size', '40px')` and `toHaveCSS('font-weight', '700')`. In `zz-reader-measure.spec.ts` add a test per viewport (1440 → 40px, 390 → 32px; weight 700 both) on the page title in the editor (opening `# Title`), the revision reader, and the shared page.

- [ ] **Step 2: Run, expect FAIL** (`vitest` on `design-tokens.test.ts`; the two e2e specs).

- [ ] **Step 3: Implement.** Add the token with comment `// The name of the page being read or written (reader typography spec §4); page-title stays for titles inside other pages.` Change the six class strings. In `globals.css` the opening-H1 rule keeps 32/40/−0.02em and gains `font-weight: 700`; add `@media (min-width: 640px) { … font-size: 40px; line-height: 48px; }` for the same three selectors. Leave `search-preview.tsx`, `inbox-discussion.tsx`, `shared-folder-page.tsx` on `page-title`.

- [ ] **Step 4: Run, expect PASS**, plus `npx playwright test tests/e2e/zz-reader-chrome-polish.spec.ts tests/e2e/zz-meta-single.spec.ts` (the meta line sits under the opening H1).

- [ ] **Step 5: Commit** `Reader: the page's title at 40/700 (32 under sm)`

---

### Task 3: Quotes in the text colour

**Files:**
- Modify: `src/components/knowledge/markdown-prose.ts:14`
- Test: `tests/unit/markdown-prose.test.ts`, `tests/e2e/zz-reader-measure.spec.ts`

**Interfaces:** none new.

- [ ] **Step 1: Failing unit test**

```ts
it("draws a quote with a text-coloured rule and unmuted text, and never a callout", () => {
  const quote = "[&_blockquote:not([data-callout])]";
  expect(classes).toEqual(expect.arrayContaining([`${quote}:border-l-[3px]`, `${quote}:border-current`, `${quote}:text-kh-text`]));
  expect(classes).not.toContain("[&_blockquote]:text-kh-text-muted");
  expect(classes).not.toContain("[&_blockquote]:border-kh-border");
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Replace `[&_blockquote]:border-l-2 [&_blockquote]:border-kh-border [&_blockquote]:text-kh-text-muted` with the three `[&_blockquote:not([data-callout])]` classes; keep `[&_blockquote]:pl-4`. A callout in the editor then has no `border-l` width from prose: add `.kh-editor blockquote[data-callout] { @apply border-l-2; }` to the existing rule at `globals.css:348` so it keeps 2px.
- [ ] **Step 4: Run, expect PASS.** Then e2e: add `"> A quote " + LONG, "", "> [!NOTE]", "> A callout.", ""` to `MARKDOWN` and assert in editor, reader and shared page: the quote's `borderLeftWidth` 3px and `borderLeftColor` === its `color` === a `p`'s `color`; the callout (`[data-callout]`) `borderLeftWidth` 2px. Run `zz-reader-measure` and `npx vitest run --config vitest.config.ts tests/unit/markdown-renderer-callouts.test.tsx tests/unit/callout-delete.test.ts`. The class-string unit test cannot tell whether Tailwind compiled the nested-bracket variant; the e2e can. If it did not compile, move the three declarations to a `.kh-markdown blockquote:not([data-callout])` rule in `globals.css` beside the editor's callout rules, and change the unit test to read that rule instead.
- [ ] **Step 5: Commit** `Reader: a quote in the text colour; callouts unchanged`

---

### Task 4: Links in prose in the text colour

**Files:**
- Modify: `src/components/knowledge/markdown-base.tsx:50-51, 180, 192`
- Modify: `src/app/globals.css:327-329` (`.kh-editor a:not(...)`)
- Test: `tests/unit/markdown-prose-links.test.tsx` (create), `tests/e2e/zz-reader-measure.spec.ts`

**Interfaces:**
- Produces: `export const PROSE_LINK_CLASS = "rounded-md text-inherit underline decoration-kh-text-muted underline-offset-2 hover:decoration-kh-text kh-focus-ring"` in `markdown-base.tsx`; `INTERNAL_LINK_CLASS` and both `<a>` in the plain anchor use it.

- [ ] **Step 1: Failing unit test** `tests/unit/markdown-prose-links.test.tsx`: render `MarkdownRenderer` (as `markdown-renderer-html-subset.test.tsx` does) with `[out](https://example.com)`, `[rel](./x.md)` and `**bold [in](https://example.com)**`; assert each `<a>` class equals `PROSE_LINK_CLASS` (the internal one via the anchor path the renderer takes without resolutions), contains no `text-kh-link` and no `font-medium`; the external one still contains the sr-only "(opens in a new tab)".
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Define `PROSE_LINK_CLASS`; set `INTERNAL_LINK_CLASS = PROSE_LINK_CLASS`; use it in both anchors. `globals.css`: `.kh-editor a:not([data-unresolved-link], [data-outline-link]) { @apply cursor-text text-inherit underline decoration-kh-text-muted underline-offset-2; }`. The external glyph rule (`::after`, `bg-current`) follows the text colour on its own.
- [ ] **Step 4: Run, expect PASS.** E2E: add `"A [linked word](https://example.com) and **bold [link](https://example.com)**.", ""` to `MARKDOWN`; assert in editor, reader and shared page that the link's `color` === the paragraph's, `textDecorationLine` includes `underline`, and the bold link's `fontWeight` ≥ 600. Re-run the wikilink suites: `npx vitest run --config vitest.config.ts tests/unit/editor-wikilinks.test.ts` and `npx playwright test tests/e2e/zz-wikilinks-composer.spec.ts` (an unresolved link must still be dashed).
- [ ] **Step 5: Commit** `Reader: links in prose take the text colour with a muted underline`

---

### Task 5: Contract, evidence, full gate

**Files:**
- Modify: `docs/superpowers/specs/frontend-design-language.md:105` (Type (document) row) and the colour section near line 384
- Modify: `docs/superpowers/specs/2026-10-20-reader-measure-and-heading-scale-design.md` (§2: one line "Superseded by `2026-12-10-reader-typography-notion-design.md` §3"), `docs/superpowers/specs/2026-11-25-editor-page-polish-design.md` (decision 4: same)
- Create: `docs/superpowers/verification/2026-12-10-reader-typography/` (screenshots)

- [ ] **Step 1: Contract.** Row 105: tokens `reading`, `subheading`, `display`, `display-lg`, `page-title`, `document-title`; the heading table's sizes, `mt-6/6/5/4/4/4` above and `mb-1` below, all semibold, `p`/`ul`/`ol` `my-1`; `document-title` (40/48, bold, 32 under `sm`) is the name of the page being read or written, `page-title` a title inside another page. After the "accent as text" paragraph: "A link in rendered prose is the text's colour and weight with a `text-muted` underline (`PROSE_LINK_CLASS`); the accent is for links in UI chrome."
- [ ] **Step 2: Screenshots** at 1440×900 and 390×844, before (checkout `main` build) and after, of a CJK note with quotes, a table and links, and of a Latin-only page; name `<page>-<width>-before|after.png`.
- [ ] **Step 3: Full gate**

Run: `npx vitest run --config vitest.config.ts; echo EXIT=$?`, `node node_modules/typescript/bin/tsc --noEmit; echo EXIT=$?`, `npm run lint; echo EXIT=$?`, `npm run build; echo EXIT=$?`, then `make test-e2e; echo EXIT=$?`.
Expected: all `EXIT=0`. In e2e, specifically: `zz-editor-blocks` (handoff moves nothing), `zz-toggle-heading`, `zz-editor-notion-blocks`, `zz-reader-chrome`, `zz-reader-chrome-polish`, `zz-page-chrome`, `zz-meta-single`. A failure in `composer-navigation:69/:89` or `sample-wiki-import:101`, or the two reading-links heading-navigation tests, is a known local-only flake: re-run once before investigating.

- [ ] **Step 4: Commit** `Contract: document typography follows the 2026-12-10 reader typography spec`
