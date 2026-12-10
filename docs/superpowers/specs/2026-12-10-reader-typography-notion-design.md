# Reader typography: a Notion reading rhythm

**Status:** Implemented. Amends `2026-10-20-reader-measure-and-heading-scale-design.md` §2 (heading scale),
`2026-11-25-editor-page-polish-design.md` decision 4 (H2/H3 told apart) and the frontend-design-language
contract's Type (document) row. Nothing stored changes; no route, service or authorization rule is touched.

## Problem

A document page reads loose and flat next to Notion: paragraphs drift apart, section headings sit
between two sections rather than on top of their own, and quotes look disabled. Measured on the
deployed site on 2026-12-10 (a 1,820-word CJK note, 1430×723 viewport, editor page, Full width off):

| | Now | Notion (web, default) |
| --- | --- | --- |
| Body | 15px / 28px (1.87), `p` margin 12px | 16px / 1.5, blocks ~2px apart plus 3px padding |
| Gap between two paragraphs' text | ~25px | ~14px |
| Page title | 32px / 600 | 40px / 700 |
| `##` | 20px / 600, 24px above, 12px below | H2 24px, more room above than below |
| `###` | 17px / 500 | H3 20px |
| Quote | 2px `border` rule, muted text | 3px rule in the text colour, normal text |
| Link in prose | `link` blue, medium weight, underline | text colour, faint underline |

The Notion values are its published defaults, not measured in this session.

A trial injected the proposed values into the live page (CSS only, then discarded). Findings:

- Tightening paragraph margins changed the page most: about two more lines per screen, and short
  label-like paragraphs ("產品名稱：…", "產品目標：…") stopped reading as separate sections.
- Section headings with more room above than below attach to their own section.
- Notion's 1.5 leading made two-line CJK paragraphs cramped. 16px on 26px (1.625) read well. This is the
  one Notion value deliberately not taken: CJK glyphs fill the em square and need more leading than
  Latin text, and this Hub's documents are mostly CJK.
- The quote with a text-coloured rule and normal text read as content; the muted version read as
  something switched off. In the measured note, the quotes held the document's key questions.

## Decisions

All of these change `MARKDOWN_PROSE` (`src/components/knowledge/markdown-prose.ts`), `tailwind.config.ts`
or the editor's matching rules in `src/app/globals.css`. The reader, the rendered editor, the stand-in
and the shared page share that class by contract, so each decision applies to all four at once.

### 1. Body text: 16 on 26

`reading` becomes `16px / 26px`; its tracking stays `-0.011em`. The measure stays `40rem` (640px). At
16px that is 40 CJK or about 80 Latin characters a line, still inside the comfortable range, so this spec
does not widen it.

### 2. Block rhythm

- `p`: `my-3` → `my-2` (8px).
- `ul`, `ol`: `my-3` → `my-2`.
- `li` keeps `my-1`; `hr` keeps `my-6`. Tables, code blocks and diagrams keep the margins their own
  components give them.
- **Amended after merge (2026-12-10, paragraph spacing):** this section first set `p`, `ul` and `ol` at
  `my-1` (4px), copying Notion's ~2px block margin but not its 3px block padding. On a 26px line that left
  a block pitch of 30px against a 26px line pitch, so a wrapped paragraph and two one-line paragraphs
  looked alike and the page read as one wall of text. What carries over from Notion is the ratio, not the
  pixels: its block pitch is about a third more than its 24px line (≈32/24). `my-2` gives 34/26, the same
  ratio. List items stay at `my-1`, so a list still reads as one block.

### 3. Heading scale and room

| Element | Size | Weight | Above | Below |
| --- | --- | --- | --- | --- |
| `h1` | new `display-lg` 30 / 38, `-0.02em` | semibold | `mt-6` (24) | `mb-1` (4) |
| `h2` | `display` 24 / 32 | semibold | `mt-6` (24) | `mb-1` |
| `h3` | `heading` 20 / 28 | semibold | `mt-5` (20) | `mb-1` |
| `h4` | `subheading` 17 / 26 | semibold | `mt-4` (16) | `mb-1` |
| `h5` | `reading` 16 / 26 | semibold | `mt-4` | `mb-1` |
| `h6` | `reading` 16 / 26 | semibold, `text-kh-text-muted` | `mt-4` | `mb-1` |

- The steps become 30 / 24 / 20 / 17 / 16. That matches Notion's H1–H3 and keeps every level at least as
  large as body text (the 2026-10-20 rule stands).
- `h3` returns to semibold. The 2026-11-25 amendment made it `font-medium` because 20 and 17 read as one
  level. At 24 and 20, size and room tell them apart. That amendment is superseded.
- Margins below a heading collapse with the next paragraph's 8px, so a heading sits 8px above its text
  and 16–24px below the previous block (4px before the paragraph spacing amendment in §2).
- **Amended while planning (2026-12-10):** the first draft put 32px above `h1` and 28px above `h2`.
  The margin scale is replaced and stops at `6` (24px), and `design/contract` forbids arbitrary margins,
  so those steps do not exist. The ratio that attaches a heading to its section (room above six times
  the room below, against two today) holds at 24/4; the rhythm ladder is not extended for this.

### 4. The page's own title: 40 / 700

A new document token `document-title` is `40px / 48px`, tracking `-0.02em`, used with `font-bold`. It
replaces `page-title` wherever the title is the name of the page the reader is on:

- the header title in `document-header.tsx`;
- the title field in `editable-document.tsx`, and the field and heading in `document-composer.tsx` and
  `new-note-starter.tsx`;
- the shared page's header (`shared-reading.tsx`);
- the opening-H1 rule in `globals.css` (`.kh-editor > h1:first-child`, `.kh-reading-column article > div >
  h1:first-child`, `.kh-share-page article > div > h1:first-child`), which today hard-codes 32/40.

`page-title` (32/40) stays for a title shown inside another page: `search-preview.tsx` and the folder heading
in `shared-folder-page.tsx`.

> **Amended at review (2026-12-10).** The Inbox discussion pane shows the whole document in a reading column, where
> the opening-H1 rule already draws an opening `#` at the document-title scale; its fallback title for a document
> without one (`inbox-discussion.tsx`) takes the same scale, so the pane never shows two title sizes.

- The opening-H1 rule sets `font-weight: 700` as well as the size; `MARKDOWN_PROSE` gives every `h1`
  semibold, so without it the title would stay 600.
- **Below `sm` (640px) the title stays `page-title` 32/40, at weight 700** (`text-page-title
  sm:text-document-title`, and the opening-H1 rule inside a `min-width: 640px` query). At 390px a
  40px CJK title fits about eight characters a line, so a typical title would take three or four lines
  before the first word of the text. This is this spec's call, not a measured Notion value.

### 5. Quotes

A `blockquote` that is not a callout has a 3px rule in the text colour (`border-l-[3px] border-current`)
and the normal text colour (`text-kh-text`, not `text-kh-text-muted`). `pl-4` stays.

- Callouts are unchanged. In the reader a callout is a `div role="note"` (`markdown-callout.tsx`); in the
  editor it is `blockquote[data-callout]`, whose own rules must still win. Scope the new rule so it can
  never reach a callout (`blockquote:not([data-callout])`, or the editor's existing callout rules keep the
  higher specificity).
- The colour is `currentColor`, so dark mode needs no new token.

### 6. Links in prose

A link inside rendered Markdown is the text's colour and weight, underlined in `text-muted`, with the
underline turning to the text colour on hover:
`text-inherit underline decoration-kh-text-muted underline-offset-2 hover:decoration-kh-text`, with
`font-medium` removed so the link takes its parent's weight (a link inside bold text stays bold).

- Applies to `INTERNAL_LINK_CLASS` and the external-link class in `markdown-base.tsx`, and to
  `.kh-editor a:not([data-unresolved-link], [data-outline-link])` in `globals.css`.
- Unchanged: the unresolved link (grey, dashed), the external-link glyph, the hover preview of a resolved
  document link, outline links, and every link outside prose (the meta line's "update from folder", the
  revision banner), which keep `link`.
- A link is still told apart without colour: by its underline (WCAG 1.4.1), and an external one by its
  glyph. A resolved link (solid underline, text colour) and an unresolved one (dashed, secondary colour)
  stay distinct.
- The contract's "accent as text is `link`" rule still holds: prose links simply stop using the accent.

## Contract

`frontend-design-language.md`, amended in place:

- Type (document) row: `reading` 16/26; `display-lg` and `document-title` added; the heading table above
  replaces the 24/20/17/15 sentence, the `mt-6`/`mt-4`/`font-medium` sentence, and the `page-title`
  sentence (which now names where `document-title` applies instead).
- A sentence under colour: a link in prose is the text's colour with a `text-muted` underline; the
  accent is for links in UI chrome.

## Out of scope, recorded

- **Notion's 1.5 leading.** Tried; cramped for CJK (see Problem). 26px is the decision.
- **A wider measure (708px).** It would bring Latin lines toward Notion's, but 40rem was set by evidence
  (2026-10-20 §1) and the trial did not test it.
- **Tables as narrow as the text.** Raised in the 2026-12-10 review, then withdrawn: tables, code and
  diagrams take the full reading column on purpose (2026-10-20 §1).
- **Font family, text colour.** Notion uses the system stack and a warm grey (`rgb(55,53,47)`); both are
  app-wide tokens and not part of the reading rhythm.
- **Small text, a font choice.** Reader preferences beside Full width; a separate spec.
- **Centring the column.** With the explorer and the outline open, a centred 640px column collides with
  the outline at 1430px.

## Left to the builder

- **Offsets derived from a 28px line.** The reader's to-do box (`[&_li.task-list-item_input]:top-[7px]`,
  `--kh-task-left`), the editor's task checkbox widget, the toggle chevron, the block gutter's handle
  alignment, the toggle heading (`2026-12-05-toggle-heading-design.md`) and the code block label may
  assume 28px. Re-measure each against 26px and adjust, keeping them on the 2px grid.
- **The stand-in → editor handoff.** It must still move nothing (2026-11-25 decision 1); the existing
  handoff test is the check.
- **Token names.** `display-lg` and `document-title` are this spec's call; rename freely if the contract's
  naming suggests better, and update this spec with it.

## Verification

- Unit `tests/unit/markdown-prose.test.ts`: the mapping in decision 3 (sizes, all semibold, the margins);
  `p`/`ul`/`ol` at `my-2`; `blockquote` with `border-current` and `text-kh-text`; no heading smaller than
  body text (existing). `tests/unit/design-tokens.test.ts`: `reading` 16/26, `display-lg` 30/38,
  `document-title` 40/48.
- E2E at 1440 and 390, in the reader, the editor and the shared page (extend `zz-reader-measure.spec.ts`):
  - computed sizes: body 16/26; `h1`–`h3` 30/24/20; the page title 40px at 1440 and 32px at 390, weight
    700 at both;
  - a heading's distance to the next paragraph is smaller than its distance to the previous block;
  - a quote's left border colour equals its text colour, which equals a paragraph's;
  - a prose link's colour equals the paragraph's and it has an underline; an unresolved link is still dashed.
- Update `tests/e2e/document-composer.spec.ts:28` (32px → 40px) and re-run `zz-toggle-heading`,
  `zz-editor-notion-blocks`, `zz-reader-chrome`, `zz-reader-chrome-polish`, `zz-page-chrome` and the
  wikilink suites.
- Before/after screenshots at 1440 and 390, the measured note and a Latin-only page, in
  `docs/superpowers/verification/2026-12-10-reader-typography/`.
- `make verify`.
