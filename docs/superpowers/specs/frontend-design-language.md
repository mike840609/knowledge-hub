# Knowledge Hub — Frontend Design Language

| Item | Value |
| --- | --- |
| Type | Living contract |
| Status | Current. Amended in place. |
| Supersedes | `docs/superpowers/specs/2026-09-13-phase-2.5-frontend-product-baseline-design.md` §25–30 |
| Token values | `tailwind.config.ts`, `src/app/globals.css` |

## 1. Status of this document

This document is **not dated**, and that is deliberate.

The rules below were first written as §25–30 of the Phase 2.5 design. Because
they lived inside a phase document, nothing consulted them once Phase 2.5
closed, and the implementation drifted from them twice: the shipped code
carried 12px overlay radii and a shadow on a textarea against §26's explicit
rules, and a later refactor drifted further before the divergence was caught.

A visual contract is not a phase decision. It applies to every phase that
renders a pixel, so it is kept here as a living document and edited in place.
There is no dated successor to look for.

The corresponding sections of the Phase 2.5 design are marked superseded and
point here. Everything else in that document stands.

**Token values are not repeated here.** They live in `tailwind.config.ts` and
`src/app/globals.css`. This document names the vocabulary and says when to
reach for each token; a second copy of the numbers would be a second source of
truth, which is the failure this document exists to prevent.

## 1a. Reference values and their provenance

Where this contract states a number rather than a principle, the number comes
from measuring the reference product rather than from taste.

The values were read from the public CSS served by `linear.app` on
2026-09-20 — `layout.B05Dfi6O.css` for the token ladders, and the `Button`,
`CommandMenu`, `Select`, `Tooltip` and `KBD` stylesheets for how they are
applied:

```text
radius ladder   4 / 6 / 8 / 12 / 16 / 24 / 32, plus circle and rounded
control radius  6 (Select)        tooltip 8       command palette 12
button heights  24 / 32 / 40 / 44
type sizes      10 / 12 / 13 / 14 / 15 / 17 / 20 / 24
tracking        10px -.015em, 12px 0, 13px -.01em, 14px -.013em,
                15px -.011em, 17px 0
```

**The limit of this evidence:** that is the marketing site, which shares the
design system with the product but is not the product. It is far better than
recollection and worse than the app itself. Treat these as the best available
reading, not as gospel, and prefer a fresh measurement to an argument.

Where this product has no counterpart at a measured size, the value is
interpolated between the two nearest rungs and marked as such in
`tailwind.config.ts`. Nothing is invented.

## 2. Principles

The product adopts a Linear/GitHub-inspired workbench. The intent is not
visual imitation. The principles are:

- compact
- high information density
- low decoration
- clear hierarchy
- fast scanning
- action-oriented interaction
- restrained color
- consistent panels and separators

## 3. Enforcement

The `fontSize`, `borderRadius`, `boxShadow`, `transitionDuration`,
`transitionTimingFunction`, `padding`, `margin`, `gap` and `space` scales in
`tailwind.config.ts` are **replaced**, not extended.

Tailwind emits no ordinary utility for a value the replaced scales do not name:
`p-7`, `shadow-sm` and `text-xl` produce no CSS. `rounded-xl` is a valid 12px
radius token. Tailwind still compiles arbitrary values, including `text-[13px]`;
replacing a scale does not disable that feature. Nor is there a bare `rounded`
or `shadow`: neither scale has a `DEFAULT`, so both render square and flat.
`tests/unit/design-tokens-in-use.test.ts` reads every string under
`src/components` and `src/app` and fails on a radius, elevation, type size,
motion, spacing or `max-w` utility the config does not name (ten radius and
elevation ones had shipped, and seventeen spacing and max-width ones, among them
a dialog title's clearance for its close button; 2026-12-24). A truncation width
that is not a container is written arbitrary (`max-w-[10rem]`), as §4 allows.

ESLint `design/contract` rejects arbitrary type, radius, elevation, motion and
spacing utilities in both literals and template strings. Widths/heights/insets
used for pane geometry, viewports and truncation may be arbitrary. Native form
fields must use Input/Select/Textarea; hidden pickers, native checkboxes and
radio controls are allowed. Unframed composer, palette, tree-filter and move
search surfaces are explicit exceptions in `scripts/eslint/design-contract.mjs`.
So is a code block's language field in the editor (`inline-code-preview.tsx`): at
rest it reads as the reader's language label in the block's corner, unframed, and
takes a field's border only on hover and focus, which `Input`'s standing frame
cannot do (`2026-12-09-editor-live-code-block-design.md`, decision 8).
New exceptions require a concrete reason here and in the rule.

**A rule names what it restyles** (2026-12-30, `2026-12-30-page-weight-design.md`,
"Typing"). Three ways of writing one made the browser restyle a whole page, or
a whole note, at a single change, and a long note answered each key late:

- **A `~` or `+` that names nothing on either side**
  (`> :not([hidden]) ~ :not([hidden])`, `* + *`). Every element put in or taken
  out anywhere on the page restyles all that comes after it. Tailwind 3 writes
  `space-*` and `divide-*` so; `tailwind.config.ts` makes its own, which style
  every child but the first. A hidden first child counts as the first, so an
  element with `hidden` goes after the others in such a list.
- **A `:has()` on `body` for something that is seldom there.** It is asked again
  at every key. What opens the thing sets an attribute instead
  (`data-turn-menu-open`).
- **A class ProseMirror puts on the whole editor** (`ProseMirror-hideselection`).
  The rule stands on the chosen block (`.ProseMirror-selectednode`,
  `.selectedCell`).

`tests/unit/style-invalidation.test.ts` refuses the first and the third in the
compiled stylesheet, whoever writes them.

Adding a token is a change to this contract. Make it here and in the config
together, and say what job the new token does that no existing one covers.

## 4. Token vocabulary

| Scale | Tokens | Job |
| --- | --- | --- |
| Type (UI) | `micro`, `caption`, `body-sm`, `body`, `title`, `heading` | `body` is the ~14px default the UI spends most of its time in |
| Type (document) | `reading`, `subheading`, `display`, `display-lg`, `page-title`, `document-title` | body text is `reading` 16/26, with `p`, `ul` and `ol` 8px apart (`my-2`) and list items 4px (`my-1`), so a paragraph break reads larger than a line break. Rendered Markdown sets `h1` in `display-lg` 30 / `h2` `display` 24 / `h3` `heading` 20 / `h4` `subheading` 17 / `h5` and `h6` `reading` 16 (`h6` muted), all semibold, none smaller than the text under it; a heading has more room above than below (`mt-6`, `mt-6`, `mt-5`, then `mt-4`; `mb-1` under each), so it sits on its own section (`2026-12-10-reader-typography-notion-design.md`, superseding the 24/20/17/15 scale of `2026-10-20-reader-measure-and-heading-scale-design.md`). `document-title` (40/48, bold; `page-title` 32/40 under `sm`) is the name of the page being read or written — the document title in its header, the title fields, the public share header, the Inbox discussion pane's title and the opening H1 that is the page's title — never a heading inside the article. `page-title` (32/40) is a title inside another page: a search preview, a shared folder's heading. Lists keep their 14px titles. A quote that is not a callout draws a 3px rule in the text colour and keeps the text colour. |
| Radius | `sm`, `md`, `lg`, `xl` | see §5 |
| Elevation | `popover`, `modal` | floating surfaces only |
| Border | `border`, `border-strong` | see §6 |
| Syntax colour | `--kh-syntax-{keyword,string,number,comment,function,type,variable,meta}` | fenced code in the reader and on a shared page; see §8 |
| Chart colour | `--kh-chart-1`, `--kh-chart-1-hover`, `--kh-chart-2`, `--kh-chart-3` | series marks in data displays (Insights); see §8 |
| Container | `page`, `wide`, `reading`, `measure`, `panel` | see §7; the `maxWidth` scale is replaced, so `max-w-4xl` does not compile |
| Spacing rhythm | `0`, `px`, `0.5`–`6` every half step, `auto` (margin), `16` (padding) | paddings, margins and gaps; `16` is `StatusMessage` and `EmptyState` only, see §7 |
| Control height | `sm`, `md`, `lg` (24 / 32 / 40) | see §15; buttons and fields read the same ladder |
| Motion | two durations, one easing curve | see §9 |

## 5. Radius

Four rungs, taken from the reference ladder (see §1a):

- `sm` 4px — inline chrome: `kbd`, inline code, badges. These sit inside a
  text line and take the control radius badly.
- `md` 6px — controls, rows, panels, sections. The default.
- `lg` 8px — menus, dropdowns, popovers, tooltips.
- `xl` 12px — modals, dialogs, the command palette.

`lg` or `xl` appearing on a panel is a bug, and so is a modal at `lg`. The
rule is checkable by grep, which is the point of stating it by surface rather
than by feel.

Large SaaS-style rounding — uniformly heavy radii on ordinary cards and panels
— is avoided. That is a rule about panels, not an argument against tiering:
the reference tiers its own radii, and one small radius shared by a 32px
button and a 640px command palette reads as undersized on the latter.

### Superseding the original §26

Phase 2.5 §26 specified two tiers, `4px default / 6px interactive, floating
surfaces`. The reference's own ladder has seven rungs and puts tooltips at 8
and the command palette at 12, so the two-tier rule does not describe the
language this product follows. It is superseded.

An earlier revision of this contract used a third tier at 10px. That value is
not on the ladder at all — it was chosen by feel, which is exactly the failure
this document exists to prevent.

## 6. Elevation and borders

Normal application surfaces do not use shadows. Both elevation tokens are
reserved for floating surfaces.

Subtle 1px neutral borders are the main structural device. Prefer a
border, separator, panel boundary or selected background over a floating
card.

There are two border tokens, and picking the wrong one is a defect in both
directions:

- `border` — **structure**: dividers, panel edges, separators, table and code
  block boundaries. Decorative. It must stay below the hover fill in
  lightness; a static line that out-shines an interactive state inverts the
  hierarchy and reads as too bright. This happened once in dark: the divider
  sat at L\* 18.4 against a hover fill at L\* 15.2.
- `border-strong` — **control boundaries**: any control whose border is the
  only thing separating it from its background. That is every form field
  (`Input`, `Select`, `Textarea`) and the `secondary` button, all of which
  fill with `bg`, the canvas colour. WCAG 1.4.11 requires 3:1 for non-text
  boundaries that identify a component, and a decorative divider cannot meet
  that and stay decorative. Read it as a rule about the job, not as a list of
  components: the hand-rolled `<select>` elements scattered through settings
  and imports all carried `border` and all failed the rule, precisely because
  they were not on the list.

A scrollbar is a control too: its thumb takes `border-strong` over a
transparent track, at the platform's `thin` width. The default 15px gutter was
the widest thing in the chrome.

`border-strong` is validated against **every** surface it can sit on, not just
the canvas — `subtle` and `sunken` are the tight cases and a value chosen
against the canvas alone will fail them.

Cards are intentionally rare. Prefer:

```text
Row
Panel
Section
Separator
```

## 7. Surfaces

Neutral surfaces, named by role:

```text
bg          canvas — document and page content
bg-raised   chrome on the canvas — topbar, inspector panel
bg-sunken   workspace sidebar — primary navigation and Knowledge
bg-explorer shared folder tree
bg-subtle   inset fills — code blocks, table headers, kbd
switch-track / switch-thumb  the sidebar's page switch: its track, and its raised current item
```

The workspace sidebar uses `bg-sunken` for both navigation and the Knowledge
tree. Primary navigation selection uses a neutral hover fill. The selected
document keeps the accent fill, so location within a folder is the stronger cue.

`bg-explorer` aliases `bg-subtle` in light mode. In dark mode the shared folder
tree uses `#131417`, between `bg-sunken` (`#0f1013`) and the canvas (`#18191c`).


### Navigation colour scheme

The workspace sidebar and reading canvas are separated by a 1px border.

| Region | Token | Light | Dark |
| --- | --- | --- | --- |
| Workspace sidebar | `bg-sunken` | `#f1f2f5` | `#0f1013` |
| Shared folder tree | `bg-explorer` | `#f6f7f9` (alias of `bg-subtle`) | `#131417` |
| Reading canvas | `bg` | `#ffffff` | `#18191c` |

The primary navigation's current item uses `bg-hover` with `text`, so it
remains neutral. The selected document uses `bg-selected` with
`selected-text`, making the document location the stronger accent cue.
Hover and focus states retain their existing tokens and focus rings.

The darker `bg-sunken` value also applies to other surfaces already using
that token, including the outer application background. Inset content
continues to use `bg-subtle`; its dark value (`#222429`) is deliberately not
the explorer background.

A document is content, so it sits on `bg` like every other page. The
document pane had been painted `bg-raised` whole, header and body alike,
which put documents on a lighter surface than every other page in dark
(#191a1e against #131417, before 2026-12-02) and left the share page with a raised band over a
canvas body. Neither was a choice anyone recorded.

Names say what a surface is, not where it was first used. The previous names
(`reading-bg`, `bg-nav`, `bg-sidebar`) are why a warm grey and three cool ones
ended up adjacent without anyone noticing.

### Three page containers, named by job

```text
kh-page            56rem  the standard page — lists, forms, detail views
kh-page-wide       64rem  a page whose content is a table
kh-reading-column  860px  the document column — the document, its editor,
                          and every message state
```

Home, Search and Copy for Agent add `kh-list-page` to the existing page
container. Size the list to its content box after the sidebar and any preview
take their space. At `pane-sm` (28rem) the search controls fit together.
Below that, `pane-compact` gives the filter panel the whole row. At `pane-md`
(40rem) metadata can align in columns and Copy for Agent can show its
selection beside the list. At `pane-lg` (47rem) Recent and Discussions fit
beside each other on Home.

Inside that column running text — paragraphs, lists, quotes and callouts,
headings — is held to `max-w-measure` (40rem: about 80 Latin or 42 CJK
characters a line, measured), while tables, code and diagrams keep the whole
column. A line as wide as the column (100 Latin / 54 CJK at 804px) was long
enough that the sweep back to the next line's start lost its place. It is a
rule in `MARKDOWN_PROSE`, not a fourth page width
(`2026-10-20-reader-measure-and-heading-scale-design.md`). The outline
disclosure above the text is held to the same measure: it lists the text's
headings, so its box ends where the text does.

**Amended 2026-12-10:** Full width lifts the measure too. The reader chose a column as wide as the pane, so running
text fills it as tables and code do, and the outline disclosure above it, which is held to the text's width, widens
with it. With it off, below `sm` (where the setting is not offered), or while the discussions rail is open, the
measure stands (`2026-11-20-page-chrome-design.md` §2).

The reading column sets `--kh-prose-measure` when Full width applies. Both
the text and the outline disclosure inherit it through `max-w-measure`.
Keep the check for an open discussions rail on the column. Applying a
`:has()` check to every prose block caused Chromium to recalculate the
style of every paragraph when unrelated controls changed visibility.

The outline rail stays quiet beside the article (2026-10-28): a `border`
track line with the current entry's `primary` mark on it; up to two lines per
entry (`2026-10-20-share-page-outline-design.md` §5). It prints no
heading (2026-12-23): the line, the indents and the current entry already say
what it is, so "On this page" is only its accessible name, and the visible
label of the disclosure, which folded has nothing else to say what it opens.
The guide's chapter list follows the same rule. Where it hangs left of a centred column (a pane of 88rem, a shared
page of 82rem), it steps off the article into the room the column leaves — up
to 56px beyond its own 40px (`pr-4` plus the column's 24px), 96px from the
text — and only as far as leaves 16px to the pane's or window's edge
(`.kh-outline-hang`). An outline pressed against the article while the far
side stands empty is what made the page feel crowded, not the gap's few
pixels. The slots (224px in a pane, 208px on a shared page) and the
breakpoints derived from them do not change, nor does the rail on the right.

A list longer than the pane scrolls inside the rail (2026-12-10), and the rail keeps its own scrollbar out of the
reader's eye: the thumb is transparent until the pointer is over the rail (`.kh-scroll-hover`), and the wheel,
trackpad and keyboard scroll it all the same. The entry being read is kept inside the rail's box as the reader goes
down the page, by moving the rail's own scroll, never the page's.

**Scrollbars (2026-12-12).** The same class (`.kh-scroll-hover`) goes on every pane that stands beside the page's
text for as long as the page is open: the navigation tree and the navigation list above it, the document details,
the Inbox's list and thread, and a shared folder's tree. Only the thumb's colour changes, so the pane's width and
the text beside it never move. It does not go on the page's own scroll (the thumb there says where in the page
the reader is), on horizontal overflow (code, tables, images: the thumb is the only sign something is cut off), or
on a popup's list (it opens at the pointer and goes again, and its thumb says there are more items).
The shared page measures its room by the window, so a classic, non-overlay
scrollbar takes up to half its width from that 16px. Read in the Hub it is a pane beside the sidebar, and there it
measures its room and its breakpoints by itself (2026-12-27).

**The column keeps 56px left of its text in a document pane of 60rem or more**
(editor Notion-parity spec, decision 14). Between the pane width where the
outline becomes a rail on the right (60rem) and the one where it hangs left
(88rem), the rail's 224px slot leaves the column less than its 860px, so the
column has no left margin and its text sat 24px from the pane — at a 1440px
window with both sidebars open (a 976px pane, a 752px column) the editor's
56px block gutter had 24px. There the column's left padding grows to
`56px − its left margin`, never below its 24px: 56px at a 1440px window, 24px
again once the pane passes about 1148px. This moves the text for readers too,
by up to 32px at those widths, and that is the point: reading and editing keep
one left edge. The right edge, the prose measure (the column still holds more
than 40rem) and every other width are unchanged; tables and code lose the
same up-to-32px from their width. With the comments rail open the padding
follows the margin that rail gives, so opening it does not move the text
further than it did. Below 60rem nothing changes.

They are classes rather than remembered widths, and the `maxWidth` scale is
replaced like the others, so `max-w-4xl` compiles to nothing and a sixth width
cannot appear quietly. `panel` (36rem) is the one non-page width the scale
keeps, for a form panel sitting inside a page. Arbitrary values still work,
because a truncation width on a label is not a container.

Five widths were in use for what was mostly the same page: `2xl`, `3xl`,
`4xl`, `5xl` and the reading column. Only three of those distinctions were
real. Most of what the odd widths were doing was holding a message — a
not-found heading with no explanation, an empty state — and those do not need
a width of their own: they use `StatusMessage`, which sits in the reading
column. Nine such blocks were spelled out inline, eight of them a bare `<h1>`.

A page's header is one line, `location › title`, with actions at the right
(`PageHeader`). The title is body-size and medium weight: the page is named
where it sits, the way the document header names a document, rather than
announced above it. A form page may add one line saying what it does; a list
page does not restate its own name.

`PageHeader`'s line is 48px and is the first thing on its page: a page that
opens with one has no top padding (`pb-6`, not `py-6`), so the line is centred
on the same top line as the rail's wordmark row and a document's breadcrumb —
with no topbar, that line is the window's top edge. A page that does not open
with `PageHeader` keeps `py-6`. `py-8` appeared on four sources pages for no
reason anyone recorded. The `py-16` of a centred message state belongs to
`StatusMessage` and `EmptyState`, not to the pages that show one.

The shell (`app-shell.tsx`) draws the one `<main>`; a page inside it is a `div`.
Pages used to bring their own, and a screen reader then met a main region
inside a main region.

The tab names the page, `Page · Knowledge Hub`: a page with a fixed name
exports it as `metadata.title` (the Workspace layout adds the app's name), and
a page named by its content renders `TabTitle` with the name it has read.

The location, where it is the workspace, leads to where that workspace opens:
My Space to Home, a team to its knowledge (`workspaceLandingHref`).

### A row's fill hangs outside the column; its text does not

A row that fills on hover carries padding so the fill has room around the
text. That padding is hung outside the column (`-mx-3` on the list, matching
the row's `px-3`), so the row's text starts on the same left edge as the
heading above it and the page's header, and only the fill reaches past it. A
list set inside its column instead puts every row 8–12px to the right of its
own heading: Home, the Sources list and a document's "Linked from" all shipped
that way.

This does not move a page's header. Every page's breadcrumb keeps one desktop
origin, whatever container its content needs, so it does not jump as the
reader moves between pages (`tests/e2e/breadcrumb-alignment.spec.ts`). Graph's
header therefore sits in `kh-page` over content in `kh-page-wide`, 64px apart,
on purpose; aligning it to its content was tried and reverted for this reason.

A toolbar puts what narrows the list at the left and what arranges it at the
right. A control that clears filters appears only when something other than
the default view is showing, and returns to that default.

### Divergence: this ramp is tinted, the reference's is not

Measured, the reference's light surfaces are achromatic — `#f8f8f8`, `#f4f4f4`,
`#f0f0f0`, chroma 0 — and its dark surfaces are close to it. Its accent carries
all of the colour. This ramp is cool-tinted instead, chroma 2 to 8.

That is a deliberate choice and not a reading of the reference. It is recorded
here because the earlier wording, "four steps of one cool neutral hue", read as
though the tint were the rule being followed rather than a departure from it.
Either is defensible; claiming the wrong provenance is not.

Its dark ramp also sits lower: canvas at L\* 2.4 against this one's 8.8, with
tighter steps. A near-black canvas and a soft dark one are a matter of taste,
not correctness. On 2026-12-02 the whole dark ramp (canvas, raised, sunken, subtle,
explorer, hover, selected, switch, border, strong border and table border) moved up 5 per RGB channel,
canvas `#131417` to `#18191c`, because the canvas read as close to black; equal
steps keep the surfaces' separation. +3 was hard to see and +8 flattened the
sidebar against the canvas. `border-strong` moved with it (`#70737a` to `#75787f`)
so a secondary control's edge stays above 3:1 on `bg-hover`.

## 8. Colour

One restrained accent, used for selected state, focus and primary action.
The primary rail's current item is not one of them: it is marked with a neutral
step above hover (`bg-hover-strong`, full-strength text, medium weight), so the
accent on screen is the explorer's selected document rather than two accent
blocks side by side competing for the eye. Hierarchy relies on weight, size, spacing and foreground
level rather than decorative colour.

### Foreground levels

Four, matching the depth the reference carries:

```text
text            primary   — titles, body, anything being read
text-secondary  content one step down — snippets, supporting prose
text-muted      metadata and chrome — timestamps, counts, breadcrumbs
text-faint      hints that are not content — kbd, separators, disabled
```

`text`, `text-secondary` and `text-muted` all meet 4.5:1 against every surface
they can sit on and may carry body text. **`text-faint` meets 3:1 and may
not** — it is for marks a reader can ignore without losing meaning. Dark `text-faint`
is `#7b8290` (2026-12-02): when the dark surfaces were lifted, `#747b89` fell to
2.97:1 on `bg-hover-strong`; the new value holds 3:1 on every surface and 4.5:1 on
the canvas. `tests/unit/button-contrast.test.ts` checks the floor on each surface.

**The accent as text is `link` or `selected-text`, never `primary`.** `primary` is a
fill behind white text (`on-primary`), so it stays mid-tone; in dark it is 3.7:1 on the
canvas, too low to read as text. A word in the accent colour (a diagram's Write label,
the current entry of a list on `bg-selected`) uses `link`, or `selected-text` on
`bg-selected`. Icons and illustration marks may keep `primary`: they need 3:1.

**A link in prose is not the accent.** A link inside rendered Markdown (the reader, the editor, a shared page) is the
text's colour and weight with a `text-muted` underline that turns to the text colour on hover (`PROSE_LINK_CLASS` in
`markdown-base.tsx`, matched by `.kh-editor a` in `globals.css`); the underline, and an external link's glyph, tell it
apart. An unresolved link stays grey and dashed. The `link` colour is for links in UI chrome (a meta line, a banner)
(`2026-12-10-reader-typography-notion-design.md` §6).

A group label in a navigation rail (Documents, Favorites, Recent, and in the
Knowledge sidebar Agent and Synced folders) is
`caption`, medium, `text-muted`: one style, so a label never reads as another
row. Collections and rows below it keep `body`. The Knowledge sidebar groups its
Sources by kind (Notes, Agent, Synced folders, in that order); the Notes group
has no label, since its section already carries the name
(`2026-12-07-sidebar-source-groups-design.md`).

Two levels were not enough, and the symptom was concrete: a search result's
snippet and the metadata beneath it rendered in the same colour, so content
and chrome read as one undifferentiated block.

Semantic colours carry meaning only. Each of success, warning and danger has a
text colour, a tinted background and a border, so status is scannable at a
glance rather than distinguishable only by reading.

`--kh-danger` is split into a text colour and a solid surface. A filled
destructive button needs a mid red that holds white text; danger text on a
dark background needs a light red. One token cannot serve both once a dark
theme exists.

No component declares a colour outside the token layer.

### Callouts

A quote that opens with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or
`[!CAUTION]` is shown in the reader as a callout
(`2026-10-12-reader-callouts-design.md` says what counts as one). It keeps the
quote's shape — a 2px line on the left, no fill, no box — and gains a title row:
a 16px glyph and the kind's name, medium weight, with the body 4px beneath it
rather than a paragraph's distance away.

Only the line and the glyph are coloured, the same rule a state follows (§15):
the title and the body are read in `text`, not the quote's `text-muted`, so
colour is a second channel beside the word and never the only one.

```text
kind        glyph (Lucide)          line              glyph colour
note        Info                    border-strong     text-muted
tip         Lightbulb               success           success
important   MessageSquareWarning    text-secondary    text
warning     TriangleAlert           warning           warning
caution     OctagonAlert            danger            danger
```

In the rendered editor the title row is a button (`.kh-callout-label`: the same
glyph and word, a `bg-hover` fill under the pointer, the shared focus ring) that
opens a menu of the five kinds, the one in force checked
(`role="menuitemradio"`). It is the block menu's surface (`.kh-block-move-menu`:
`lg` radius, a border, `popover` elevation, `kh-bg-raised`), drawn on the body,
opened by click, Enter, Space or ArrowDown/ArrowUp on the label, moved with the
arrow keys, Home and End, and closed by Escape (focus returns to the label, and
the block is not selected: the menu takes the key before the block-selecting
Escape), Tab or a click outside. Choosing a kind rewrites only the marker to
`[!KIND]` in one undo step; the body, its links and its wikilinks are untouched
(editor Notion-parity spec, decision 20). The reader's title stays text.

No token was added. There is no information blue and no emphasis purple in the
palette, and five hues inside the reading column would be decorative colour,
which §8 rules out; a note and an important are neutral and told apart by
glyph, word and the weight of their line. Should a sixth kind be wanted, it
takes one of these rows' colours rather than a new one.

### HTML in a document

The reader draws seven HTML tags as what they mean and shows every other as
text (`2026-10-12-reader-html-subset-design.md`). No token was added for them.

```text
u, sub, sup   the browser's own
kbd           radius-sm, border, bg-subtle, mono at body-sm — a key, set like inline code with an edge
mark          radius-sm, highlight behind selected-text — the one accent tint, as a text selection has
details       the native disclosure; no fill and no box
  summary     the disclosure chevron every `summary` has (`globals.css`), medium weight, the shared focus ring
  body        indented on a 2px `border` line, as a quote is
toggle heading  a `details` whose summary holds one heading (H1–H3)
  summary     `kh-toggle-heading`: the heading's own type scale and weight, the chevron hung in a 20px left
              padding and centred on the heading's first line (`1lh`), the heading's top margin on the disclosure
```

A toggle heading (`2026-12-05-toggle-heading-design.md`) is drawn the same way in the
reader and the editor; no token was added for it.

A `<details>` stays the platform's control so that it opens with Enter and
Space, is announced as a disclosure, and is found by the browser's in-page
search — none of which a drawn substitute gets for free.

**In the editor** these and a callout are hinted, not drawn
(`2026-10-12-editor-reader-hints-design.md`): the quote's line takes the kind's
colour, and what is between a pair of tags is set as the reader sets it, while
the marker and the tags stay in the text — the tags in mono at `body-sm`,
`text-muted`. No glyph and no title row: there the marker is the title.

### Syntax colour

Fenced code is coloured from eight tokens, `--kh-syntax-` plus `keyword`,
`string`, `number`, `comment`, `function`, `type`, `variable` and `meta`,
declared for both themes next to the rest of the palette. The rules that put
them on the highlighter's classes (`.hljs-*`) are in `globals.css` and use
`var(--kh-syntax-*)` and nothing else; a colour written into one of those rules
is the same drift as a colour written into a component.

They sit on `bg-subtle`, the code block's own surface, and each meets **4.5:1**
against it in both themes — the bar for text, since code is read, not glanced
at. That is checked by `tests/unit/syntax-colors.test.tsx` from the stylesheet
itself, so changing a value until it fails is caught before it ships. The same
test holds the two colours the diff rules borrow, `--kh-success` and
`--kh-danger`, to the bar on that surface.

Not everything is coloured. Operators, punctuation, parameters and the wrappers
around other scopes keep the block's text colour: colouring every scope colours
nothing. A scope the highlighter starts to emit that has neither a colour nor a
reason to be left plain fails the same test, which is how a lowlight upgrade
announces itself.

In the reader a block names its language in its corner, before the copy
button, as the fence wrote it, in mono `caption`, `text-muted`; a block that
names none shows nothing. A block of more than 30 lines opens held to 20 lines'
height, scrolling inside it, with a ghost `Show all N lines` below — held, not
cut, so find and a comment's highlight still reach every line
(`2026-10-20-reader-code-block-label-collapse-design.md`). Below 640px the code
starts below the corner rather than under it, in the reader and the editor.

The rendered editor's code blocks are not coloured (daily-driver spec §5);
they are the editor's, and its decorations are a different piece of work.

### Diagrams in a document

A `mermaid` block is drawn by Mermaid's `base` theme, given these and nothing
else, read from the page when the drawing is made
(`mermaid-queue.ts`, `themeVariables`):

| In the diagram | Token |
| --- | --- |
| background | none; the image is transparent and sits on the page |
| node and cluster fill | `--kh-bg-subtle` |
| node and cluster border | `--kh-border-strong` |
| text | `--kh-text` |
| lines and arrowheads | `--kh-text-muted` |
| note fill | `--kh-highlight` |

No token is added for diagrams, and a colour is not written into that
function: it reads tokens. Changing theme draws each diagram again. A colour
the author writes in a diagram (`style A fill:#f00`) is the author's and is
kept, as a colour in an image they attached would be.

The type is the system's (`ui-sans-serif, system-ui, sans-serif`), not the
product's: the diagram is an image, an image cannot use a font the page loaded,
and measuring in one face while drawing in another clips labels.

Drawn, the block is the image, in a box that scrolls sideways when it is wider
than the column, above a disclosure named `Source` that holds the code block
unchanged. Not drawn, it is that code block and one line in `text-caption`,
`text-muted`, saying why.

While there is something to scroll to, that box is a region named "Diagram" and
a Tab stop, so a keyboard can reach the rest of it; a diagram that fits is a
picture and no stop. **Expand diagram** stands on the `Source` row of a diagram
that is wider than the column, as on one that was heavy to lay out: a drawing
cut at the column's edge says nothing about how much of it is missing
(2026-12-27, `2026-12-27-ui-review-fixes-design.md` §10).

### Images and tables in a document

An image the reader may load (`markdown-image-policy.ts` decides, unchanged) is a
button that opens it larger: a `Dialog` with the image's `alt` as its title, zoom
from 100% to 300% in steps of 50% (further for a picture that is larger than that
at its own size), a link to the file itself, and Close. Escape
closes it and focus returns to the image. An image the author put inside a link
keeps that link and is not a button — one destination per image. A blocked or
missing image is the placeholder it was, and opens nothing. No token was added;
the dialog sits at `z-[90]`/`z-[100]`, above the page's other layers.

In an editable note, hover or select an image to show two side grips and
**Image actions**. Only the grips capture a resize gesture. Keep the browser's
context menu on the image. The **Size and alignment** panel offers equivalent
single-tap and keyboard controls. A percentage refers to the surrounding
content column. The reader applies it to the thumbnail and keeps full-size
zoom independent (see [image layout](2027-01-01-image-layout-design.md)).

**Two or three images can stand in a row** (2027-01-01,
[image rows](2027-01-01-image-rows-and-viewer-design.md) §3): equal columns, tops
aligned, each with its own proportions, nothing cropped. The row is its own query
container, so its column decides and not the window:

```text
under 26rem            one above the other
26rem to under 36rem   two across; the third stands below the first, the same size
36rem and wider        two or three across
```

The gap is `spacing.3`. The image's own size and alignment are not applied there,
and the editor and the reader draw the row from the same rules in `globals.css`.

**The image viewer steps through the article** (2027-01-01, §6 and §7 of the same
document). It keeps one size while stepping and zooming, 94% of the window and the
whole screen under 40rem, so no button moves under the pointer. Previous, "2 of 7"
and Next stand under the picture only when there is more than one; the button at an
end is unavailable and keeps the focus. Only its stage takes touches over
(`touch-action: none`): two fingers zoom, one moves a zoomed picture, a double tap
goes to 200%, or until the picture fills the stage, and back, a swipe at 100% steps. Every gesture has a button or a key.
The first focus is on the dialog, so the arrow keys step at once. A picture that
takes longer than 300ms shows a skeleton.

A table is shown whole, in the reader and in the editor alike (`.kh-markdown-table`).
It never scrolls up and down in a box of its own: a reader sees every row without
hunting for a hidden scrollbar (amended 2026-11-25; it was a 70vh box that scrolled
both ways). Where its words do not fit it scrolls sideways, and only sideways
(amended again 2026-11-25, `2026-11-25-reader-chrome-polish-design.md`: whole-table
cells cut `headcount_daily` in two at 390px; and 2026-12-27,
`2026-12-27-ui-review-fixes-design.md` §9: in a column of 40rem and more a cell still
cut "Refresh" in two, beside a column with room to spare):

```text
height     none: the table is as tall as its rows; never a vertical scroll box
width      the column's, in the region; at every width a word is kept whole (`overflow-wrap: break-word`),
           and a table whose words do not fit scrolls sideways inside its region
           a web address written out (`https://…`, `www.…`) is no word and breaks anywhere
header     `bg-raised`, not sticky
row        `bg-subtle` under the pointer
region     named "Table"; in the reader a tab stop only while it scrolls sideways, so a keyboard can scroll it
print      a word breaks anywhere: paper does not scroll, and its end would be lost
```

A code block's sideways scroller is a named region and a tab stop even when it
does not scroll (2026-12-06): unlike a table, it is the code's only
keyboard-scroll affordance, and one stop per block is the cost of not making a
long line unreachable.

### A picture on its way (2027-01-01)

While a picture is uploaded, a card stands in the text where it will go
([image upload](2027-01-01-image-upload-design.md)). It is a stand-in for
content, not a floating surface: `bg-subtle`, a `border`, `rounded-md`, the
margins of a picture and no elevation.

```text
thumbnail  48px square, cut to fit, `rounded-sm`; until there is one, an icon on `bg-hover`
name       the file's, `body-sm`, one line, truncated
state      `caption`, muted: Waiting, Preparing…, Uploading 45%, Processing…
progress   4px, `primary` on `bg-hover-strong`, a native `<progress>` named after the file
actions    Cancel, or Remove on a failed card: ghost. Retry on a failed card: secondary
failure    the reason in the state's place, `danger`, `role="alert"`; no progress
```

Tailwind's reset takes the browser's own drawing away from `<progress>`, so
`.kh-upload-progress` draws it. Without a value a piece of the line runs along;
with reduced motion the whole line stands still in a paler `primary`.

The card wraps rather than overflow a table cell or a phone. Its thumbnail is a
background, so nothing that looks for a document's images finds it. Under the
last of several stands one row with how many there are and **Cancel uploads**.
Where a card has no place in the text (the Markdown field, or a place that is
gone) the same cards stand in a list above the text. It stays right under the
pinned bars while the text scrolls and has a scrollbar of its own.

### A link to a document previews it

A link the reader resolved to a document in this Workspace shows, on hover or
focus after 400ms, that document's title and the first 280 characters of its
prose, in a popup under the link: `bg-raised`, `border`, `radius-lg`,
`shadow-popover`, `body-sm`, the title semibold and the rest `text-muted`. Where
other documents share the name the popup says so, as the link's `title` did.

The words come from `GET /api/documents/:id/preview`, asked for when the popup
opens and again each time it does, so a reader who has lost access is shown
"Preview unavailable" rather than what they once could read. It answers through
the same read service as the document page — a trusted caller, membership
re-checked from the document's Workspace, an archived document refused — with
the title and the excerpt and nothing else, uncached, and the same 404 for a
document that is missing and one that may not be read. The excerpt is prose only:
no HTML, code block or link destination, read from the document's opening 16 KB.

A shared page (`/s/:token`) resolves no links, so it has no previews. A link that
did not resolve, and a link out of the Workspace, are as they were.

### Chart colour

Data displays draw their series from four tokens, declared for both themes
next to the rest of the palette:

```text
chart-1        slate blue  — the primary series (daily reading)
chart-1-hover  one step deeper (light) or lighter (dark), for the column under the pointer or focus
chart-2        dusk mauve  — the first categorical series (synced folders)
chart-3        sage        — the second categorical series (personal notes)
```

They are deliberately muted and sit apart from the accent. A chart is read
alongside chrome that already uses the accent for selection and focus; a
series in the accent would read as selected. Saturation is held low so a bar
never outranks the number it illustrates.

Each meets **3:1** against `bg` and `bg-subtle` (the track an unfilled bar sits
on) in both themes, the WCAG 1.4.11 bar for graphical objects. They are not
text colours and do not meet 4.5:1 everywhere; a label is never set in one.
`tests/unit/chart-colors.test.ts` checks both from the stylesheet.

`chart-2` and `chart-3` differ by hue, not lightness (about 1.05:1 between
them), so colour alone cannot tell the two series apart for every reader.
Every chart that shows more than one series therefore names each in text — a
legend with the value beside it, as Insights' composition bar does. A new
chart that cannot carry such a legend needs a distinction in form (pattern,
gap, position), not a fourth colour.

A single series split into part and whole (Insights' folder bars: documents
viewed, of documents in the folder) draws the whole in the series colour at 35%
opacity and the part at full strength. The tint is below 3:1, so the bar is
never the only carrier: the "n of m" figure sits beside it in text.

They were first written as values local to Insights' stylesheet, outside the
token layer, and promoted here unchanged. A component reads them as
`var(--kh-chart-*)` and declares no series colour of its own.

### On ladder depth

The reference carries more rungs than this contract does — three border levels
plus a translucent one, four line levels plus a tint. This product has two
(`border`, `border-strong`) because it has two jobs to express: a decorative
divider and a control boundary. Depth is added when a surface needs a
distinction that cannot be made with what exists, not to match a count.

## 9. Typography and motion

UI text is approximately 14px; document body 15–16px.

**Every size carries its own tracking.** The reference pairs each step with a
negative letter-spacing tuned per size rather than derived from a formula —
12px sits at 0, 13px at -.01em, 14px at -.013em, 15px at -.011em — and that
tuning is a large part of why a dense UI stays comfortable to read. A size
token without letter-spacing is incomplete; this contract shipped that way
once.

Line heights are this product's own. The reference sets 15px at 1.6 for
marketing prose; the document scale here is looser because it serves a longer
measure.

The typeface is loaded, not inherited from the platform — the default sans
varies most at the 11–14px sizes this UI lives in. Timestamps and figures that
re-render in place or stack into columns use tabular numerals.

Motion is two durations and one ease-out curve. Overlays enter and leave;
nothing appears instantly. `prefers-reduced-motion` is honoured by one global
rule, so no component has to remember it.

The graph is the one exception to the two durations (2026-12-25,
`2026-12-25-graph-motion-design.md`): a node pulled and let go swings back as a
spring with no fixed duration, in under two seconds. It moves by script, which
the global rule does not reach, so it asks for `prefers-reduced-motion` itself
and then puts the node back at once. Nothing else moves this way.

## 10. Focus and keyboard

One focus idiom: the ring, composed from `.kh-focus-ring`. Every interactive
surface uses it. There is no second spelling, and `no-restricted-syntax` in
`eslint.config.mjs` now says so in a form the build can check.

It needed that. This was the only rule in §3–§11 with nothing enforcing it —
the type, radius, elevation and container scales are replaced in
`tailwind.config.ts`, so an off-scale value does not compile — and it was the
only one the codebase broke, in 29 places across 17 files. Ten of those copies
left out `outline-none`, so the browser drew its own black outline on top of
the themed ring; that one is a visible defect in both themes and neither
review nor the type checker had any way to see it.

In forced colors, transparent outlines can turn opaque, and a check drawn
with a background mask can disappear into its box. Keep the solid system
outline for visible keyboard focus and a dashed outline for the document open
beside a list. Let the browser draw native checks, including the ones normally
hidden under filter labels. Only the current tab gets a contrasting underline.
Use system text colors for masked glyphs such as the editor's task check,
a disclosure chevron or an external link marker.

A rule stated absolutely and enforced by nothing is a rule that decays at the
rate people forget it.

**Every list of rows is navigable by arrow key**, with the same idiom: the
container owns a `keydown` handler, Up/Down move focus between rows, Home/End
jump to the ends, and Enter is left to the row's own element so `⌘`-click and
middle-click keep working. Where a list has a query field above it, ArrowDown
from the field enters the list and ArrowUp off the first row returns to it, so
the two read as one control.

Rows keep their natural tab stop rather than taking a roving tabindex, unless
the list is long enough that tabbing through it is the greater harm — the tree
is the exception. A roving tabindex leaves every row unreachable if its script
does not run.

**A roving row takes its controls with it** (2026-12-27): the link, star, preview
and menu in a tree row are Tab stops only while that row is the active one, so the
tree costs one row's stops and not every row's (44 rows had 141). When the active
row leaves the list, the open document's row takes its place, else the first: a
tree with no stop at all could not be entered.

This applies to the knowledge tree, the `⌘K` palette, the search results page
and **menus** alike. A list that is reachable by mouse and not by keyboard is a
defect, and both the search results page and every menu shipped that way once.

### Shortcuts

`Action.shortcut` in the registry is the one place a shortcut is defined. The
same value binds the key, is the `aria-keyshortcuts` on the button that does
the same thing, and is the hint shown beside the action in the palette and in
the row menu (`shortcutLabel`), so the three cannot disagree. Adding a shortcut is filling
that field.

**A control with no visible label names itself in a `Tooltip`, not in `title=`**
(`components/ui/tooltip.tsx`, Base UI's Tooltip). The native tooltip waits about
a second, cannot be styled, and never appears for a keyboard user or on touch;
this one opens on hover and on keyboard focus, at the `lg` radius and `popover`
elevation (§5, §6), and shows the control's shortcut as a `Kbd`. The shortcut is
passed as the registry's `shortcut` value, the same string that binds the key
and fills `aria-keyshortcuts`, so the tooltip cannot say a key the control does
not have. A shortcut that is not in the registry (the graph's `+`, `−`, `0`) is
passed as `keys` and read as written. The control keeps its own `aria-label`;
the tooltip is a hint, not a name. Three things keep the native `title`: text
that is truncated (the title is the rest of the string), a timestamp's exact
time, and a disabled control whose title says *why* it is disabled — a disabled
button receives no pointer events, so a tooltip over it would never open. The
sidebar's edge keeps it too: it is a line to drag, the pointer crosses it on the
way to somewhere else, and a popup would open in its way. A menu
trigger takes no tooltip either, since it would sit on the menu it opens.

A single key (for example `C`, `D`, `/`) is also a character, so it acts only when
`isSingleKeyShortcut` in `lib/shortcut-keys.ts` says so: no `⌘`, `Ctrl` or
`Alt`; not mid-composition in an input method (a letter typed while composing
Chinese is text, not a command); not inside a field, a dialog, a menu or a
listbox; not a key repeat; and no Shift, except for `/`, which some layouts
only type with it. Keys are compared by `event.key`, what the reader sees on
the keycap, not by position.

Escape can cancel a candidate in an input method. While composing, let the
input method handle it. Leave the current filter, comment form and adjacent
preview in place. Use `isCompositionKey` on the native event to include the
last key of a composition when only the key code identifies it.

Single keys act on the page, not on a row: `C` opens a new note on Home, `D`
toggles the document's discussions, and `/` opens search. The tree
(`knowledge-tree.tsx`) binds arrows, `j`/`k`, Home/End and Enter; row actions
are reached from the row's own menu. The earlier `E`/`F`/`M`/`C`/`R` row-key
model was removed when the reader became an inline editor
(`2026-10-16-inline-editing.md`); do not re-add a single-key binding that fires
while a caret is in the document.

In the document composer (new and edit share it), ⌘Enter saves through the
form's own submit button, and only when that button is enabled. ⌘/ switches
between the rendered editor and the Markdown source; the source is the
default's opposite, a keystroke away. `Esc` leaves only a composer nothing has
been typed into, and with changes it does nothing. No key discards a draft;
Cancel is the one way to, and it asks first. ⌘K stays the global search and the
editor does not bind it. The editor does bind ⌘B and ⌘I for its text; ⌘I is
also the reading page's Open details, and the editing page has no such panel.

In a comment form (a new comment, a reply, an edit of one's own comment — one
form, `ReviewReplyForm`), ⌘Enter sends through the form's own submit button, and
only when that button is enabled, as it saves in the composer; Enter alone stays
a line of the comment. The button says so in its tooltip and `aria-keyshortcuts`.
`Esc` in these forms never closes the comments and never discards: it leaves
only an edit in which nothing was changed, the composer's rule again.

`D` opens and closes the comments of the document being read, on the owner's
page and on a shared one. It is `REVIEW_TOGGLE_SHORTCUT` in the registry — a key
there and not an action, because the shared page has no palette to list it in —
and the two panels bind it through `useReviewToggleKey`, held to
`isSingleKeyShortcut` like every single key. The control that does the same
thing takes its `aria-keyshortcuts` from it, and the owner's its tooltip. On the
owner's page it acts when that control is there (discussions to open, or open
ones to close). Where the comments are a drawer, the drawer is a dialog and keeps
its keys: `D` opens it and `Esc` closes it. Not `C` (Create document) nor `M` (Move).

⌘⌥M (Ctrl+Alt+M elsewhere) comments on the text selected in a document under
review, as Google Docs binds it, and is `COMMENT_SHORTCUT` in the registry; the
Comment buttons take their `aria-keyshortcuts` from it and the panel's **Comment
on selected text** its tooltip. It is matched by the character typed (`key`), and by position (`code`)
only when the key types no ASCII character, since ⌥M types "µ" on a Mac
(AltGr, which Windows reports as Ctrl+Alt, is never it), and `shortcutLabel` writes Alt as ⌥. It acts only with a
selection inside the document, never from a field
(inline review spec, 2026-11-26 amendment).

⌘\ (Ctrl \ elsewhere) collapses and expands the workspace sidebar, and is
`NAV_TOGGLE_SHORTCUT` in the registry: the app shell reads the key from there,
the collapse button takes its `aria-keyshortcuts` from there, and the palette's
"Toggle navigation" shows it (`matchesShortcut` in `lib/shortcut-keys.ts` reads
a shortcut that carries a modifier, as `isSingleKeyShortcut` reads one that
does not). It acts from the composer's title and editor, since no field types
it — the writer is who most wants the room — but a dialog or menu that is open,
the palette included, keeps its keys. On a narrow window it opens the workspace
Menu drawer; at 1024px and wider it collapses and expands the rail on every
page, Inbox included. On Inbox the shortcut moves focus to the control; when
that changes the list/split layout, the flip cannot drop focus to the page body.
Escape closes the drawer.
The composer keeps ⌘/ for the rendered/source switch and ⌘B for bold.

The composer's title field, its rendered editor and its Markdown text are the
one place without the focus ring. A text field matches `:focus-visible` for as
long as it has focus, so a ring would frame the whole canvas for the whole time
anyone writes; the caret is the focus indicator there. Its buttons keep the
ring. Composer spec §6.

**A link to the page being read does not prefetch** (`prefetch={false}` on
the selected row in the tree and in Favorites/Recent). Prefetched from itself,
the page comes back whole rather than cut at its loading boundary, and the
router applies a prefetch's content on its first use however old it is. The
return from a save is that first use, so the reader landed on the revision
before the one just saved, until a reload. It showed only when the editor was
entered by client navigation (palette, row menu, `E`); a full load into the
editor starts with an empty router cache, which is why every earlier test,
all entering through the header's plain link, passed.

**A link to a page without a loading screen does not prefetch either.** All
that comes back in advance of such a page is its own address, so a list of
them asks the server once per row for nothing. A link to a document in a list
is a `DocumentRowLink`, fetched when the pointer or the focus rests on it; any
other page's link takes `prefetch={pagePrefetch(href)}`. A new `loading.tsx`
is added to `pagePrefetch` (`src/lib/hub-paths.ts`) with it
(`2026-12-30-page-weight-design.md`, `tests/unit/list-link-prefetch.test.tsx`).

### Menus

Menus are lists of rows, so the rule above governs them, and a `<details>`
element cannot satisfy it. `src/components/ui/menu.tsx` wraps Base UI's `Menu`
— the same library that already owns Dialog, Tabs and Button — and is the only
way a menu is built here. Dismissal, outside clicks, focus return and
arrow-key movement come from it rather than from a hand-written `keydown`
handler per menu.

Rows sit on the control height so a menu reads as part of the same system, at
the `lg` radius and `popover` elevation that §5 and §6 give floating surfaces.
A section long enough that it should not sit open becomes a submenu rather
than a nested disclosure.

**A row in a menu shows focus as its fill, not as the ring.** This is the second
place without the ring, after the composer's text (below), and for a different
reason: Base UI moves focus to the row in force and marks it `data-highlighted`,
for the pointer and the keys alike, so the hover fill already *is* the focus
indicator. With the ring as well, a row reached by arrow key was drawn twice, a
fill inside a 2px accent frame, and was the loudest thing on the surface. The
reference shows the fill alone. The cost is stated rather than hidden: the fill
is a quiet step against the popup, and a keyboard reader has less to see than
the ring gave. `SelectMenu`'s rows are the same rows. The trigger that opens a
menu keeps the ring.

A checkbox row keeps its check in the slot where other rows have an icon. One in a
menu whose rows carry icons takes an icon of its own there and moves the check to
the row's end (amended 2026-12-15), so an unchecked toggle does not read as a row
missing its icon. Focus mode and Full width, in the document's overflow, do this.

Choosing an option closes the menu. The exception is a choice whose effect is
visible in the menu itself — picking a theme is the one case — where staying
open lets the reader see what they did.

A row's menu may also open on right-click and long-press, through Base UI's
`ContextMenu` rather than a `contextmenu` listener of our own, which is what
gives the long-press. **Right-click is never the only opening.** A row that
carries one also carries a visible trigger showing the same items, because a
pointer gesture no keyboard or touch user can perform would put those actions
out of reach — the same rule that makes arrow-key movement mandatory two
paragraphs above. Both openings render the same component for the same action,
so they cannot drift apart.

**A replacement menu may not be poorer than the one it replaced.** Taking
over right-click on a row that is a link takes the browser's own menu away, and
that menu offered *Open in new tab* and *Copy link address*. Both are in the
registry, on every document row, whatever the reader may otherwise do there —
they are reading, not writing. Copy link also appears in the palette, where it
copies the page being read, and it reports through the toast because the menu
it is chosen from has already closed; the clipboard can refuse, and says so.
This was missed on the first pass and found by reading the product rather than
the diff: middle-click still worked, so nothing looked broken.

**A row's menu is grouped by what the reader is doing**: open in, keep, export,
change, remove, in that order, with a rule between sections: what leaves the
document as it is comes first, what changes it after, and what is hardest to take
back last (amended 2026-12-14; it was open, change, open in, export, remove, which
filed Favorite and Share among the changes and put the two openings in the middle).
*Keep* is Copy link, Share link… and Add to favorites, keeping the document or
passing it on; *change* is Duplicate, Move and Lock, and a folder's New, Rename
and Move. A folder's Share link is *keep* too, apart from them. *Open in* holds the
two ways of opening the document somewhere other than here — the side peek and a
new tab. A page whose rows offer the side peek mounts a `PeekHost` to answer it
(the knowledge layout and Home do); without one the item did nothing. *Open as full
page* grows the split's peek left over the page (160ms, the one curve) while the
route loads, and removes it once both the growth and the route are done: the
document arrives where the reader's eye already is, instead of the peek
vanishing and the page catching up. *Edit* and the drawer's links just close the
peek, which would otherwise stay beside the page it had just opened. The split's
peek lives at the right: it slides in from there and *Close preview* (»,
pointing the way it goes) or Escape slides it back out, both 160ms on the one
curve and by transform only, so the page beside it takes its width at once,
under the pane, and its text rewraps once rather than through the motion.
On the inline explorer and desktop Home, Search and Copy for Agent, a separate
preview button appears on hover and keyboard focus. In the three page lists
and in quick search, Alt+Enter also opens the preview. Archived search hits
keep their full-page links and carry a status instead of a preview button.
Opening a preview focuses Close preview. Keep the originating row marked and
in view as the list narrows. On close, return focus to the initiating control
and restore the previous scroll position if the reader has left it alone.
If the origin is gone, focus goes to the document beside the preview. Remove is last and alone,
because Archive and Restore are what looks hardest to take back and a menu keeps
those where a stray click is least likely to land. The sections follow a
`section` field on the registry's row actions; the palette keeps its own
`group`, which answers a different question (what the action is *about*), and
neither field stands in for the other. A rule is drawn only between two sections
that both have something in them, so a row the reader may only read never
begins, ends or doubles up on a rule. *Open document* is not offered on a row:
the row is a link, so a click or Enter already opens it, and it was the only item
that duplicated a gesture rather than adding one. *Open in new tab* and *Copy
link* stay, for the reason above.

In the explorer the trigger is floated over the row's own background rather than given a
column of its own. A second reserved control slot re-truncates every label in
the tree to buy a button that is invisible most of the time; a float costs
nothing when hidden. It follows that a row holding a floated control must have
a background whenever that control is showing, which is why
`.kh-interactive-row` tints on `focus-within` as well as on hover. The current
row (`aria-current`) already has a background, `bg-selected`, and keeps it
through both: a click leaves focus in the row, and a grey over the selected
colour would hide which document is open.

### The `[[` list

The one floating list that is not a menu: it opens under the caret while a
wikilink is being typed (`editor/wikilink-suggest.ts`, daily-driver spec §6).
It takes what a menu takes — the `lg` radius, a border, the `popover`
elevation, the selected row in `kh-bg-selected` —
and its own colour is all in tokens (`.kh-wikilink-suggest` in `globals.css`;
`tests/e2e/zz-composer-autocomplete.spec.ts` resolves the tokens and compares,
in both themes).

What differs is that focus never leaves the document. It is therefore not a
Base UI menu, whose whole point is to take focus: the editor becomes a
`combobox` while the list is open and points at the row in force with
`aria-activedescendant`, and the keys are the editor's (`handleKeyDown`, before
its own keymaps). It is drawn on `document.body`, `fixed`, so no scrolling
ancestor clips it, and it sits under the line it belongs to — above it when
there is more room there, and scrolling rather than covering the line when
there is room on neither side. Its count is announced by a live region of its
own: the page's one `role="status"` is the toast layer's.

### The find bar (2026-11-26)

The editor's find and replace (`editor/find-bar.tsx`, `find-replace.ts`; spec
`2026-11-26-editor-find-replace-design.md`) is the one floating bar in the
document: a `role="search"` panel at the top right of the editor, in the `lg`
radius, with a border and the `popover` elevation, held in a zero-height sticky
anchor (`.kh-find-anchor`, `top: 4.5rem` from `lg` up, below the pinned document header; `0.75rem` below `lg`) so it
takes no room and does not cover the selection toolbar. It is made of the
shared `Button` (ghost, `sm`, icon), `Input` (`sm`) and `Tooltip` with the
shortcut as a `Kbd`; "Aa" and the replace disclosure carry `aria-pressed` /
`aria-expanded`. Focus lives in its fields while it is open, so the keys are
handled there as well as in the editor. Matches are inline decorations in
existing tokens only: `kh-find-match` is `--kh-highlight` with a `--kh-primary`
underline, `kh-find-current` is `--kh-primary` on `--kh-on-primary`. The count
("3 of 12", "No results", "Replaced 3") is one polite live region. It wraps at
phone width and is hidden in print.

### Block controls and the `/` list

The rendered editor has two more things drawn on `document.body`, `fixed`, for
the reason the `[[` list is: a control beside the block the pointer is on
(`editor/block-gutter.ts`) and a list of blocks under the caret after `/` on an
empty line, or after a space mid-line when a block matches what follows the `/`
(`editor/slash-commands.ts`). A list item's first line counts as a line for both
(list-commands spec, decisions 1-4).

**The editor keeps a 56px gutter on its left** (`.kh-editor-blocks`,
`padding-left: 3.5rem` with `margin-left: -3.5rem`). It hangs left of the text,
into the column's padding and the pane's margin, so the text being edited sits
exactly where the reader puts it — same left edge, same measure — and nothing
moves when a document goes from reading to editing or when the editor replaces
the server's stand-in. At the default layout — a 1440px window with the primary
nav and the explorer open — and at every wider one, the gutter has its 56px and
the controls never cover text (editor Notion-parity spec, decision 14): the
column makes the room in its own left padding where its margin does not
(§7, "Three page containers"), so the text the reader sees moved with it. Where
the pane still has less than 56px left of the text — a pane under 60rem, as at a
narrower window or beside the open Details panel — the pane clips the part that
does not fit and the controls are kept inside the pane, over the text's first
characters while they show. The pointer anywhere on a block's line — the
gutter or the text column, at the block's height — shows that block's controls,
still drawn in the gutter, never over the text (block-unit spec, decision 7);
clicks and text selection in the text are as they were. Typing hides them until
the pointer moves again, and a mouse button held for a text selection keeps them
hidden. Where the pane gives the gutter less than 56px and the controls would
cover text, the gutter alone shows them, so reading text never brings up a
cover. **On a coarse pointer the fixed gutter is not drawn at all** (2026-12-06):
at 390 its 50px overlay covered the first characters of every line and took
their taps; the phone formatting bar's Block actions button opens the same menu
at 44px. Block commands is the `/` list, which still inserts a block below when
a block is chosen; the old `+` add-block gesture is not a separate touch
control. The desktop gutter and its 24px controls are unchanged.

The controls are two `size-6` icon buttons in muted text with the shared focus
ring: one adds a block below (a new sibling item on a list) and opens the `/`
list on it, at the top level and on an item alike; one is dragged to move the block and clicked
for the block menu. The menu offers **Turn into** (Text, Heading 1–3, Bulleted
list, Numbered list, To-do list, Quote, Code, Toggle, Toggle heading 1–3,
Callout), **Duplicate**,
**Delete**, then **Copy link to block** where the block can carry a persistent
target, **Comment** where the owner can start a discussion on it, then a rule
and **Move up** / **Move down**. Turn into is a second
page of the same menu, not a nested popover, with the block's current kind
marked and disabled: a conversion that would drop
content — a several-item list into one heading, a quote with several paragraphs
into one code block — is disabled rather than performed lossily; converting one
list item splits the list around it (2026-11-17, below). Duplicate inserts the
copy immediately below; Delete removes the block and leaves one empty paragraph
when it was the document's only one. The grip of a block inside a range (below)
acts on the range: its menu is named for it (`Block actions, 3 blocks`), Turn
into, Duplicate, Delete and Move act on every block of it as one undo step, a
Turn into entry is enabled only when every block can take it, Copy link to
heading is not offered, opening the menu keeps the range, and the live region
reports the result (`3 blocks duplicated`). The grip of a block outside the
range ends it and acts on its own block. `Alt+F10` in the editor moves focus to the controls (with the caret in a table cell, to that table's controls, below), and
the editor says so (`aria-keyshortcuts`); `Mod-Shift-K` opens the same actions as one flat list with a search field (a
combobox over a listbox, in the menu's popup look; `2026-12-05-editor-block-search-design.md`); Escape closes the menu, or returns
from Turn into to the block menu, and finally goes back to the text. While a
block is dragged it is tinted `kh-bg-selected` and a 2px `--kh-primary` line
marks where it will land; a grip inside a range drags the range, every block of
it tinted. On a device with no hover the controls follow the
block the caret is in.

**A range chosen with the mouse** (mouse block-range spec): Shift-click on a block or
its grip extends the chosen block, and a drag from the editor's margin, or from the blank column beside it, draws a box
(`.kh-block-marquee`: `kh-bg-selected` fill at 0.7 opacity, a 1px `--kh-primary` border,
`rounded-sm`, `fixed`, `z-30`, no pointer events) over the blocks it meets, which are
drawn as any range is. No token was added.

**Copy link to block** writes `<document address>#kh-block-<uuid>` and gives
the block that id if it has none. Markdown carries the id as an HTML comment
adjacent to the block (`<!-- kh-block-… -->` before a paragraph or fence,
inline at the end of a list item's paragraph): the reader and editor remove it
and put the id on the block's element, so a hash link scrolls to it and the
comment is invisible elsewhere. Ids are per document, survive moves and round
trips, and a split keeps the original's id and leaves the new fragment without
one (2026-11-17 amendment). Headings keep **Copy link to heading**, which uses
their slug, and so does a toggle heading, whose title is one; quotes and tables
have neither.

The `/` list takes what the `[[` list takes — the `lg` radius, a border, the
`popover` elevation, the row in force in `kh-bg-selected` — and behaves as it
does: focus stays in the document, the editor is a `combobox` while it is
open, and the keys are the editor's. An empty paragraph the caret is in reads
`Type "/" for commands` in muted text; an empty document keeps its own
sentence instead.

Rows are grouped under **Basic blocks**, **Lists**, **Blocks** and **Links**
(2026-11-17, below), each heading `caption` muted text and not an option. With
no query, a **Recent** group of up to four distinct commands chosen in this
browser comes first; a query shows none. Each
row leads with a 16px Lucide glyph (`size-4`, `text-kh-text-muted`, also
on the row in force, `aria-hidden`) beside its label and its `caption` hint:
Type, Heading 1–3, List, List ordered, List todo, Quote, Code, Minus, Table,
List collapse (for Toggle and Toggle heading 1–3, 2026-12-05), and for Callout
the reader's note glyph, Info. What follows `/`
matches a row's label or words anywhere, or one of its aliases by prefix —
`p`, `h1`–`h3`, `ul`/`bullet`, `ol`/`number`, `todo`/`checkbox`, `quote`,
`code`, `hr`/`line`, `table`, `toggle`, `th1`–`th3`, `callout` — case-insensitively, and the
rows an alias matches come first, so `/h2` or `/ol` with Enter is the block it
names (decision 16).

For a `/` alone on its line with the caret right after it, on a viewport at least 48rem
wide and for a fine pointer, the list is laid out in three columns
(`2026-12-24-slash-menu-columns-design.md`):

- The columns are the single list wrapped at group boundaries, in its own
  order: Recent, Basic blocks and Lists; Blocks; Links and Actions. ArrowDown
  runs as in the single column, into the top of the next column.
- The columns are equal, each as wide as its widest row (about 38rem in all
  with macOS key hints, 45rem with `Ctrl+Alt+1`), so no label is cut. The list
  is at most 31rem tall, so every row is in sight unless `placeList` cuts it.
- Rows are one line (glyph, label, key hint). The description is screen-reader
  text in the row, and an `aria-hidden` footer shows it for the row under the
  pointer, else the row in force.
- ArrowLeft and ArrowRight move to the nearest row at the same height in the
  next column, wrapping. They are the list's only here.
- A query, a `/` mid-line, a narrower viewport or a coarse pointer gives the
  single ranked column above, whose two-line rows keep a touch target's height.

Either layout goes 4px under the caret when it fits, else above it, and stays
at least 8px inside the viewport. Where it fits neither, it goes on the roomier
side, cut to fit, and never covers the line being typed (`placeList`). In
columns only the columns scroll, and keep their place when drawn again; the
footer stays under them. The footer describes the row the pointer last moved
onto until an arrow key moves the row in force; a row drawn under a still
pointer is not pointed at.

In a list item the list answers as Turn into does. A choice made with the
`/query` alone in the item turns the item (its own list kind keeps it, another
list kind moves it into a list of its own, any other block splits the list
around it); a choice made after text goes below the item at its level; Today's
date and Page link write inline. An item with a nested list keeps it: a block
that would drop it goes below the item and its nested list instead. A Divider
brings an empty line after it and the caret goes there, at the top level and in
an item alike, so the next key neither replaces the divider nor types into the
next item; a Table keeps the caret in its first cell. The grip menu, the
toolbar's Turn into, the `/` list and the turn keys (`Mod-Alt-0`…`8`, where
`0`–`3` turn an item from its first line and are otherwise Milkdown's own, and
`Mod-Shift-7`/`8`/`9`) end in the same turn and give the same result for the
same item of a top-level list (`tests/unit/editor-turn-parity.test.ts`). Two
places differ. The `/` list on an item with a nested list puts the block below,
as above. And an item inside a quote, a callout or a toggle's body: there
`Mod-Alt-0`…`3` and the toolbar turn the item, inside its container, while the
grip reaches only the container; no parity is claimed there. A block that ends
up inside a list item (a nested item turned, or a block below one) makes that
item loose, so it is saved with blank lines between its children and reads
back as written.

`+` writes a visible `/` on the line it adds and opens the same list there,
through the path a typed `/` takes: what is typed next is that `/`'s query, in
sight, and behaves exactly as a typed `/query` does (decision 15, deviation).
Escape, leaving the editor, or moving the caret off the line while the `/` is
still alone takes the `/` back, leaving the empty line with the caret in it;
whatever was typed after the `/` stays. A `/` typed by hand is never taken
back.

**A block can be chosen from the keyboard** (editor Notion-parity spec,
decisions 6-8; `editor/notion-keys.ts`). Escape in the text, with no menu open,
selects the current block as a node selection, drawn `kh-bg-selected` at the
`sm` radius with no outline (`.ProseMirror-selectednode`): in a list item's text
that is the innermost item, with whatever is nested under it, and elsewhere the
top-level block (block-unit spec, decision 1); an item inside a quote, callout or
toggle is not a block of its own, and Escape there chooses the container. Escape
again, or Enter, returns to the text (Enter at the end of the block's first line).
A list item is its own block for every input — Escape, the pointer's controls,
the block menu, drag, `Mod-d` and `Mod-Shift-ArrowUp/Down`. Shift-ArrowDown/Up
widens a chosen block into a range, a run of blocks in one sequence (the
top-level blocks that are not lists and the items of top-level lists; a nested
item's sequence is its own list), each drawn with the same fill
(`.kh-block-in-range`). The block menu, the `[[` and `/` lists and the
toolbar's link field take Escape first. A selected block is the current block
for `Mod-Shift-ArrowUp/Down` (move) and `Mod-d` (duplicate), which run the same
commands as the menu's Move and Duplicate; with only the caret in a block, the
move is the same one, and the caret keeps its place in the block's words. No colour, radius or elevation token
was added.

**The selection toolbar and the link card** (editor Notion-parity spec,
decisions 9-13, amended by the list-commands spec, decisions 5-7;
`editor/selection-toolbar.ts`). The toolbar opens with **Turn into**: a `ghost`
`sm` button labelled with the selection's current kind ("Text", "Heading 2",
"Bulleted list", …, "Mixed" across kinds) and a chevron. It opens the block
menu's Turn into list on the block menu's surface — same entries, same order —
with the current kind checked (`menuitemradio`, `aria-checked`). An entry is
disabled where `canTurnInto` refuses it for a block the selection touches, or
where every touched block already is that kind, so a list item leaves its list
by Text; a click on a disabled entry does nothing and leaves the toolbar and the
menu open. Turn into acts on the blocks the selection touches as the block-unit
spec defines them (an item, not its list, wherever the list is, a quote, a
callout or a toggle's body included; for a paragraph in a quote or a callout,
the container as a whole, so a selection in one paragraph of a quote turns the
whole quote; for a paragraph in a toggle's body, nothing: every entry is
disabled), as one undo step, through the grip menu's own
turn, and the same text stays selected afterwards. A vertical rule
(`bg-kh-border`) follows, then Bold, Italic, Strikethrough, Inline code, Link
and Clear formatting, each a `ghost` `sm` button that reads `aria-pressed` when
active, and Comment last where commenting is offered. The heading, list and
Toggle buttons the toolbar used to carry are gone into Turn into. With a
selection, **Tab moves focus into the toolbar** (2026-12-06): it is one tab
stop with a roving `tabindex`, Left/Right/Home/End move between its enabled
buttons, and Escape returns to the text; move focus out and it goes. The block
menu answers the same actions by pointer, `Alt+F10` and `Mod-Shift-K`.
Clear formatting takes every inline mark but a link off the selection (or, at a caret, the
mark the next character would carry); a link goes by its card's Remove; `Mod-Shift-\` runs the same action
(`Mod-\` alone stays the navigation toggle). It leaves the block type alone. `Mod-k` over a text
selection opens its link field and is handled by the editor, so the command
palette (which yields to a handled event) stays closed; with no selection it is
the palette. A caret that enters a link, by key or by a plain click, shows
`.kh-link-card` under it: the address in `caption` muted text, then Copy, Open
(`target=_blank`, `noopener noreferrer`), Edit (the toolbar's own link field,
not a second editor) and Remove. Copy writes the shown address to the
clipboard and says Copied for a moment; a refused clipboard changes nothing. It is the toolbar's surface (`lg` radius, a
border, `popover` elevation, `kh-bg-raised`), one at a time, and goes when the
caret leaves the link, on Escape (which it takes ahead of the block-selecting
Escape), or when the link scrolls out of view. No token was added.

**Emoji completion** (2026-11-18, `editor/emoji-suggest.ts`). Typing `:` after
the start of a word (including after a Han character) and two or more letters
or digits, as the writer's own edit (a caret placed after text already written opens nothing), opens `.kh-emoji-menu`, the `[[` list's surface, with the bundled catalog's best matches: exact shortcode or
keyword, or a name/shortcode prefix (catalog order breaks that tie), then a
keyword prefix, then a substring. The shortcode is the name's slug
(`grinning_face`); keywords are English and Traditional Chinese. Enter, Tab or
a click inserts the glyph, arrows move, Escape closes without changing the
text. The editor is a `combobox` while it is open; another list or the link card
owning it makes the emoji list stand down. A fully typed `:code:`
converts on the space after it. It never opens in a code block or inline code,
or after a word character (`http://`, `12:30`). One undo step; the glyph is
plain Markdown text.

**Mention list** (2026-11-25, `editor/at-mention-suggest.ts`,
`2026-11-25-editor-at-mentions-design.md`). Typing `@` at the start of a block or
after whitespace, an opening bracket or a Han character, as the writer's own edit,
opens `.kh-at-menu`: the emoji list's surface (radius, border, `popover`
elevation, `kh-bg-raised`, selected row, z 50, `kh-pop-in`) at 20rem. Rows sit in
two `role="group"`s under `.kh-at-heading` (`text-caption`, medium, muted):
**Pages** (up to five, title and its Source name in `text-caption` muted) and
**Dates** (Today, Tomorrow, Yesterday, or a typed `YYYY-MM-DD`, each with its ISO
day muted). A loading or failed Pages group says so in `.kh-at-note`
(`text-body-sm`, muted). The listbox is named "Mentions"; the editor is the
combobox while it is open, and a `[[`, `/` or `:` list owning it makes `@` stand
down. Enter or Tab chooses, arrows wrap, Escape leaves `@query` as text. No
colour, radius or elevation token was added.

Layers: the controls sit at 30, under the app's popovers; the three menus and
the drop line at 50. The selection toolbar lives inside the document pane, whose
`contain: layout` keeps it under the body's layers whatever its own `z-index`,
and its Turn into menu hangs over the gutter's column: while that menu is open
the block and table controls are hidden (`visibility: hidden`) rather than
drawn over it. None of it is printed.

Both rewrite the document through the rendered editor and are held to the
wikilink rule (`tests/unit/editor-block-actions.test.ts` moves every case in
`tests/fixtures/link-markdown.ts`; `tests/e2e/zz-editor-blocks.spec.ts` moves a
linked paragraph, saves, and reads the backlink).

### The formatting bar on a phone (2026-12-05)

Where `(hover: none) and (pointer: coarse)` matches and the rendered editor is
editable and focused, a toolbar (`Text formatting`, `.kh-format-bar` in
`globals.css`) is pinned to the bottom of the *visual* viewport, so it rides on
the on-screen keyboard, and the caret is scrolled clear of it. It **wraps onto a
second row** when the phone cannot hold every 44px control, so nothing sits off
the right edge (2026-12-06): `/`, Block actions, Bold, Italic, Strikethrough,
Inline code, Link, Insert image (2027-01-01), the three lists, Outdent, Indent, Undo, Redo, Hide keyboard. The
editor's bottom margin reads the bar's measured height
(`--kh-format-bar-height`). Every button
runs a command the keys, the selection toolbar or the `/` list already run;
none takes focus from the text (`pointerdown` and `mousedown` are cancelled).
Marks and lists carry `aria-pressed`, drawn as `bg-kh-bg-selected`. Its
buttons are **44 × 44px** (`size-11`), the reference's fourth measured button
height (§1a) and a phone keyboard row's size; that is this surface's alone and
not a `ControlSize` rung. Surface `bg-kh-bg-raised` with a top border, `z-30`,
under the lists and menus at 50. It never shows on desktop, read-only, or in
the Markdown source view (`2026-12-05-mobile-format-bar-design.md`).

### Table controls (2026-11-21)

In the rendered editor a table's controls sit on the table, never over the text
around it (`2026-11-21-table-controls-design.md`, which amends the floating bar
of the 2026-11-17 notion-gaps pass). With the pointer on a cell, or else the
caret in one, a `size-6` **row grip** hangs in the editor's left gutter level
with that row (never up in the block gutter's buttons, so the header row's
grip sits just below them) and a **column grip**, a low `h-3 w-6` handle,
straddles the table's top border, centred over that column, half in the
table's own top margin, which holds no text. Both are drawn on `document.body`,
`fixed`, like the block controls, with the block gutter's grip glyph, muted,
`rounded-md` and the shared focus ring. All the controls are clipped to the
document pane and the viewport; the column grip also hides while its column is
scrolled out of the table's box, and the row grip stays while its row is on
screen. A grip opens a menu built like the block menu (same surface, rows and
Escape), kept under its grip and inside the viewport: **Insert row above** (not on the header row), **Insert row
below**, a rule, **Delete row**; and **Insert column left**, **Insert column
right**, **Align** as four radio rows (Default, Left, Center, Right, the current
one checked), a rule, **Delete column**. Two thin **`+` bars**, the block
gutter's plus glyph centred and muted, run in the strip just below and just
right of the table and add a row or a column at the end; neither strip holds
text. Each control is a named button (`Row 3 actions`, `Column 2 actions`,
`Add row`, `Add column`). `Alt+F10` with the caret in a table cell moves focus
to the row grip, then Tab reaches the column grip and the two bars; Escape in
a grip or menu returns to the cell, and the block gutter is reached by Escape
(table selected) then `Alt+F10`. Delete table is the block menu's Delete.
Pressing a grip and moving past 4px drags its row or column
(`2026-11-25-table-drag-reorder-design.md`): the moved row or column takes the
block drag's tint, the block drop line (2px `--kh-primary`, horizontal for a
row, vertical for a column) shows the landing boundary, the header row's grip
does not drag and no row lands above the header, Escape cancels, and a click
without movement still opens the menu. No
colour, radius, elevation or motion token was added; nothing here is printed.

## 11. Navigation state

A view returns to where it was left, not to the top. Scroll position is
remembered per view and restored on return; going somewhere new still starts
at the top, and a hash target is left alone so in-page anchors keep working.

What the user has arranged is theirs to keep. Filters, expansion and
collapsed sections belong in the URL when they should be shareable, and in
storage when they are a personal preference — not in component state that a
refresh discards.

Which storage is part of the decision. A choice keeps (`localStorage`): which
sources are expanded, which folders are collapsed, which sections are open,
whether the nav rail is collapsed and how wide it is. Work in progress lasts the session
(`sessionStorage`): a find-as-you-type filter is worth keeping across a
refresh and not worth greeting someone with a week later, when a stale needle
would make the tree look empty for no reason.

`usePersistedJson` in `components/shell/use-persisted-state.ts` is how, and
it exists because the hand-written version gets two things wrong. It must
read in an effect, not during render, or the server and the first client
render disagree; and it must not write before it has read, or the first
render overwrites what was stored with the fallback. Storage access is also
wrapped, because reading `window.localStorage` **throws** rather than
returning null where a browser blocks it — unguarded, that took down the
whole shell rather than losing a preference.

## 12. Theme contract

Light and dark must both resolve every token.

**The theme is the reader's choice between Light, Dark and System.** Dark is
served by one selector, `:root[data-theme="dark"]`; CSS never reads the media
query itself. `system` is resolved to one of the two before the attribute is
written, so the stylesheet keeps one source of truth.

The choice persists to `localStorage` under `kh:theme` as `light`, `dark` or
`system`. A pre-paint script in the document head resolves it before the first
frame: an explicit choice is stamped as it is, and `system` is stamped from
`matchMedia("(prefers-color-scheme: dark)")`. The control reads the stored
choice, so it can show System as current while the document wears whichever
theme the OS means. Light is the starting point until someone picks otherwise.

While System is chosen, a `matchMedia` listener redraws the page when the OS
switches. Light and Dark never change underfoot. Because the script writes to
`<html>` before React hydrates, the server HTML and the DOM React finds
disagree on those attributes by design. The root layout marks `<html>`
`suppressHydrationWarning`; React applies it to that element's own attributes
only, so a real mismatch anywhere below still reports.

### What this costs

With JavaScript disabled the theme cannot change at all, and a first paint
without the script is light. The script is small and runs before the styles
have painted anything, so this is the cost of not having two blocks of
identical dark values that must be edited together.

Density is kept the same way: `kh:density` in storage, `data-density` stamped
by the same pre-paint script (`comfortable` unless `compact` was chosen), and
changed only from the account menu. It sizes the rails and nothing else
(§15, "Rows sit on the ladder").

Theme and Density each spend **one row** in the account menu: a grid of named
icon choices, not a vertical radio list. Selection is the row's fill and weight;
the check slot is omitted because the icon and name already identify the choice.
This is both shorter (two rows instead of five) and the reason System could be
added without making the menu taller.

## 13. Icons

A consistent outline icon language (Lucide). In primary navigation, icons
support labels rather than replace them.

One stroke weight, 1.5, set once in `globals.css` for every `svg.lucide`.
Lucide's default of 2 at the 14–16px these icons render drew heavier than the
text beside them, and call sites had drifted to three weights (2, 1.8 and the
default). No call site passes `strokeWidth`; the rule overrides it anyway.

The one native control with a platform glyph, `<select>`, gets a chevron in
the same weight (`.kh-select`), drawn as two gradient strokes in
`text-muted`. It keeps native behaviour and needs no wrapper element. It is
not an SVG: `img-src 'self' blob:` refuses `data:` images, which is the Markdown
image policy doing its job, not something to loosen for a glyph.

### Creating a document (2026-11-19)

The Notes source heading's `+` (Create document) is always drawn. The folder
button beside it shows on hover, as `.kh-row-action`. A Hub folder row adds a
hover `+`, the 24px icon control its menu button uses. It runs Create document
here. While a new document is being made, the starter page draws a title field in
the page-title style, in the document page's own frame, so nothing moves when the
editor takes over. "Untitled" is a placeholder in a title field, never its text.
A list row of an untitled document adds its first words, or when it was edited,
in `text-caption text-kh-text-muted` after the title (`UntitledHint`). That field and the editor's own title field are the
`design/contract` field exceptions for new notes. An empty document's hint is
"Write, or press / for commands". Home's button reads Create document, the
label the sidebar, the palette and `C` share
(`2026-11-19-creation-flow-design.md`,
`2026-12-27-new-document-titles-and-places-design.md`). The verb is "Create" and
the noun "document" wherever one is made.

### A source heading's slot

A writable Knowledge tree row is dragged whole. The dragged row and a receiving folder use `kh-bg-selected`; a 2px `--kh-primary` line marks a position at the target's indent, below the visible subtree when placing after a folder. A collapsed folder opens after 500 ms over its middle. Sources the Hub cannot write to offer no drag. This uses existing tokens.

A Knowledge explorer source heading has one 14px slot before its name: the
source's mark at rest, its chevron on hover or on keyboard focus. The hover
swap applies only under `(hover: hover) and (pointer: fine)`, the same
condition as `.kh-row-action`, so touch keeps the mark. `LockKeyhole` there means the source is `SOURCE_MANAGED`,
read-only in the Hub, the same glyph the document header uses for "Read only".
A Hub source leaves the slot empty. The reason is an accessible description,
never part of the heading's name
(`docs/superpowers/specs/2026-10-20-knowledge-tree-read-only-cue-design.md`).

### Brand mark

The product has one mark: a hub joined by three uneven links to three
satellites of three sizes. It is filled and round where the interface icons
are outlined and thin, so it does not borrow Lucide's weight. Its proportions
are deliberately full (a large hub, short heavy links) so it holds at 16px.

It appears as the browser-tab icon, `src/app/icon.svg`, and beside the wordmark
in the sidebar and the topbar, where `BrandMark` draws it in the page in
`text`. Never put the file there as an image: it follows the system's scheme,
so Safari drew it white on a light page (2026-12-23). A favicon cannot inherit a colour, so the file
carries `text` for each scheme in a `prefers-color-scheme` query;
`tests/unit/brand-mark.test.ts` fails if those colours leave `--kh-text`.
It is never used for an action.

## 14. Frontend technology

```text
Base UI
+ Tailwind CSS
+ Knowledge Hub semantic components/tokens
```

> Base UI owns interaction behavior. Tailwind and Knowledge Hub tokens own
> appearance.

Do not introduce HeroUI or another opinionated full visual framework.
Shadcn-style component architecture and accessibility patterns may be used as
implementation references.

## 15. Component architecture

Low-level reusable primitives belong under `components/ui`. Product and domain
components stay separated by responsibility:

```text
components/
├─ ui/
├─ shell/
├─ knowledge/
├─ search/
├─ sources/
├─ imports/
├─ workspaces/
└─ errors/
```

Product behavior must not leak into generic UI primitives.

A primitive owns its own shape. When a link or anchor needs a control's
appearance, it takes the shape from the primitive — `buttonClasses()` — rather
than restating it. Twenty-one hand-rolled copies of the button class string
were how the button system drifted the first time.

**An override is drift too.** Reshaping a primitive through `className` — a
height, a padding, a radius — defeats the thing the primitive exists for, and
it is harder to catch than a hand-rolled copy because the import looks right.
`search-form` passed `className="m-1 min-h-9 px-4 py-1.5"` to a `<Button>` and
escaped the sweep that found the other twenty-one. If a call site needs a
shape the primitive does not offer, the primitive gains a prop.

**A dialog takes its surface from `components/ui/dialog.ts`.** The modal
surface (`xl`, `modal`, the one enter and leave) was spelled out in six places:
five dialogs and the command palette. `dialogPopupClasses()` is a centred
dialog and takes only its width; `dialogSurfaceClasses` is the surface alone,
for the palette, which is placed and padded differently. `Dialog` and
`AlertDialog` are different roots, so it is the look that is shared, as with
tabs.

**A dialog has a way out in its corner.** Every centred dialog ends its popup
with `DialogCloseButton` (`components/ui/dialog-close.tsx`): an `sm` ghost ×
level with the title, beside Escape and the footer's Cancel, disabled while the
dialog is busy. It is the popup's last child so the library's first focus still
lands on the dialog's first field. A confirmation has none — its two buttons
are the answers — and the image viewer keeps the Close at the end of its zoom
toolbar (`tests/unit/dialog-close-button.test.tsx`; 2026-10-27).

**On a phone one control's actions come up from the bottom** (2027-01-01,
`components/ui/bottom-sheet.tsx`,
[image rows](2027-01-01-image-rows-and-viewer-design.md) §8). Where
`(hover: none) and (pointer: coarse)` matches, a menu that belongs to one thing on
the page may open as a sheet: `bg-raised`, `xl` radius on its two upper corners,
`modal` elevation, a top border, at most `max-w-panel` and centred, 160ms up from
the edge. It has a short grabber, a title and the corner × every dialog has. Its rows
are **44px** high, the phone bar's measure, and are the same list the desktop menu
reads, never a second one; they stay menu items, walked with the arrow keys. It closes on Escape, a tap outside, the × and a swipe
down, and gives the focus back. It stands on the *visual* viewport and keeps clear of
the safe area, so a field in it stays above the on-screen keyboard. An edit that one
of its rows starts opens in the same sheet. Only the image's `⋯` uses it.

**A button says what state it is in.** Hover, pressed, and "my menu is open"
are three states. The neutral variants (`ghost`, `secondary`) take the step
above hover while pressed (`bg-hover-strong`) and keep the hover fill for as
long as the menu they opened is showing (`data-popup-open`), so a menu never
hangs off a trigger that looks idle. No variant's hover may equal its rest:
`soft` shipped that way, and now deepens to `highlight`, the one accent tint
above `bg-selected`. No colour token was added or changed for any of this.

### Controls sit on one height ladder

24 / 32 / 40, named `sm` / `md` / `lg`, defined once in
`components/ui/control.ts` and read by buttons and fields alike. Spelling a
height per component is how `Input` arrived at `min-h-10` while `Button` said
`h-10` and the search field said neither — three values for one rung, and a
form row that did not line up.

**Fields and buttons share a default rung**, `md`. They did not before — every
form in the app paired a default `<Button>` at 32px with a default `<Input>`
at 40px — and a default that has to be opted out of to line up is not a
default. A form that wants more presence opts the whole row up together; the
search page is the only one that does.

This was reverted once and then restored, so the alternative is recorded
rather than left to be proposed again: 40px fields with a 36px button inset
into a 44px search box, and a `ring-offset-2` on fields alone. It is a
defensible look and it costs three standing departures from this section —
two heights that are not rungs, a default that does not line up, and the only
offset focus ring in the system. Reopening it means accepting those three,
not just the appearance.

**Rows sit on the ladder too, except a rail's.** A list or menu row is `md`
(32px) and the control floated inside it is `sm` (24px). Rows were 36px with a
28px floated button, neither on the ladder, so a sidebar row, the menu row that
opens from it and the button beside it were three unrelated heights.

A rail row — the primary navigation, its Search and Workspace rows, and the
knowledge explorer's documents, folders, shortcuts and group headers — follows
the reader's **density**, chosen under Density in the account menu:

| Density | Row | Label |
| --- | --- | --- |
| Comfortable (default) | 32px, the `md` rung | `body` (14px) |
| Compact | 28px, the reference's height | `body-sm` (13px) |

Comfortable is the default and the rail as it was before compact existed. Compact
was first refused on the ground that a rung is not added for one surface; it was
made an option anyway because at 32px the rails were the one place the density
difference from the reference showed, and the explorer is the surface read most.
It is not a rung: no button, field or menu row takes it, and the floated `sm`
control still fits with 2px either side.

A rail row carries `kh-rail-row` (its height, from `--kh-rail-row-height`) and,
where it has a label, `kh-rail-text`; both are in `globals.css`, which reads
`data-density` on `<html>` the way it reads `data-theme` (§12). The height is a
variable so the coarse-pointer rule still lifts the row to 40px. A group header
(Favorites, Recent) takes the height and keeps its `caption` label. The account
button at the rail's foot is a `Button` and keeps the button's height and
`body`; the explorer's filter is a field and keeps `md`. Nothing outside the
rails reads density.

Every form field is `Input`, `Select`, `SelectMenu` or `Textarea`, which share
their shape through `fieldClasses()` in `components/ui/field.ts`.

**Where the pointer is coarse a field has 16px text and is at least 40px high**
(`kh-field` in `globals.css`, 2026-12-27). Under 16px, Safari on an iPhone zooms
the page when the field is focused and leaves it zoomed; and a 32px field stood
beside buttons the same rule had already made 40px. The class comes with
`fieldClasses()`; the few text fields drawn by hand (the palette's, the explorer's
filter, a code block's language, the Markdown source) carry it themselves.

**A choice among options has two spellings, and which one is decided by whether
the form must work without JavaScript.** `SelectMenu`
(`components/ui/select-menu.tsx`, Base UI's Select) is the default in a client
component: closed it is a field, open it is a menu, with the popup and rows of
`ui/menu.tsx` (`lg`, `popover`, rows on the control height), opening under the
field. A native `<select>` gives its list to the platform, so the design
language stopped at the moment the control was used; twelve such fields in
settings, imports, the graph and the share dialog were native for no reason
beyond having been written that way. It reports through `onValueChange` and has
no `name` unless it sits in a GET form: given one, Base UI's hidden input submits
it, so the URL stays the state. Where the choice is the user's to make and no option is a safe default, it
starts at `null` with a `placeholder`. It has no filter field; one is added when a list outgrows type-ahead.

`Select` stays a native `<select>`, for a form that submits by GET: the search
page and the Updates source filter, both server-rendered. (The shares status
filters were native too until 2026-10-23; their views are client components whose
rows need JavaScript anyway, so they became `SelectMenu` with a `name`, and the
list opens under the field like every other menu.) For the first of
those: the search page is a plain GET form that works without JavaScript,
and every hand-rolled copy it replaces was native already. With JavaScript,
that form searches as the reader types (`LiveSearchSubmit`). Its submit button is
visually hidden and out of the tab order, because a form with several text
fields ignores Enter without one; `<noscript>` shows a visible button for the
page that works without JavaScript (2026-12-22; a primary Search button stood
beside the field until then). The URL is still the state, so a search stays
shareable, and the fields follow it when a link changes it. The Shares filter rows are the same
GET forms with no button (`LiveSearch`): text applies as it is typed and on
Enter, and a chosen status applies at once (`applyAndSearch`, which commits the
choice before the form is read). Their Search, Filter and Refresh buttons are
gone (2026-10-27). The Updates filter row joins them (2026-10-29): its native
folder `Select` and Unread only toggle (a checkbox) fire `input`, so `LiveSearch` applies
them as they change, and its Filter button stays only inside `<noscript>`, for
the page that works without JavaScript. A native select, checkbox or radio is
chosen in one act and applies at once; only typing waits for the pause. The
form is keyed by its query, so a client navigation that changes the filters
(Show all updates) resets fields the reader had changed. Its rows are written in text colour,
not link colour, like every other list of documents; an unread change has a
`primary` dot in the row's gutter and says "Unread" to assistive technology,
and a read change says nothing. Each sync is a native `<details>`, open unless it is a
folder's first import (2026-12-28).

**A filter that needs fields is a button with a panel.** `FilterPanel`
(`components/ui/filter-panel.tsx`) holds a date range or a path in a GET form
that works without JavaScript: a `<details>` whose summary is a `quiet` button,
`soft` and saying so in words while something in it is in force, with a
`ChevronDown` in place of the disclosure's turning one, because it opens a panel
and not a section. The panel looks as a popover does (`lg`, `popover`) and opens
under its button; below 640px it spans the row. Escape, a press or a Tab outside
it, and Enter in one of its fields close it. With `display` it is the same row's
Display, at its end, for a page `DisplayMenu` cannot serve because a menu's rows
exist only with JavaScript
(`2026-12-22-search-page-filters-design.md`).

**A condition in force is a chip that removes it.** Under the search page's
row of filters, each condition that narrows the search — path, dates, a sort
other than relevance, all-workspaces scope, source, archived — is a chip:
`h-6`, `rounded-md`, `border`, `bg-selected` with `selected-text`, its name in
`text-muted` before its value, and an × at its end. The whole chip is a link to
the same search without that one parameter (and without the page), so it
removes exactly what it names, works without JavaScript, and leaves a URL that
can be shared. Its accessible name says so: "Remove filter Path: docs".
Clear filters stays beside them and keeps the query and scope, as before. A
chip is lavender because a filter in force is a selection; it is not a tag and
not a button. Editing a condition is the filter's own button in the row above — a
chip does not open an editor. A multi-line field
takes its height from `rows` rather than the ladder; only its padding scales.

**A field has a name, and one way to be wrong.** `Label` (`components/ui/label.tsx`)
is the name: above a field it is `body-sm`, medium, `text-secondary`; beside a
control in a toolbar (`inline`) it is a `caption` in `text-muted`. The primitive
existed and nothing used it, and twenty-four labels were spelled a dozen ways,
most of them at body size in the primary colour, where a name read as a value.
A label on a checkbox or radio row is the row and stays its own; a `sr-only`
label is not seen. A field marked `aria-invalid` takes `danger` on its border,
from `fieldClasses()`: three fields set the attribute and looked no different.
The message still sits beside the field (see Feedback, below); the border says
which field. `Textarea` is set in the interface face; a field for paths or
Markdown asks for `font-mono` itself. It had been monospace for every caller,
including the one that asks what went wrong.

**A disclosure and a checkbox stay native, and are drawn.** `<details>` opens
without script and a native checkbox keeps its checked state, its keys and its
label's click; neither is rebuilt. What the platform drew is replaced, by two
element rules in `globals.css`, so that no call site can be without them:

- `summary` loses the platform's triangle and gains the icon set's chevron,
  which turns a quarter as the disclosure opens (§9's short duration). Nineteen
  disclosures each showed the browser's own marker. Every `summary` carries the
  focus ring; two did not, and a test now reads the sources for it.
- `input[type="checkbox"]` is a 14px box at the `sm` radius: `border-strong`
  while empty, since the border is all that says a control is there (§6), and
  the primary fill with a check in `on-primary` once ticked. `accent-color` on
  the platform's box is gone; it coloured a shape that was still the operating
  system's. The editor's task marker is the same box, where it had been the
  glyphs `☐` and `☑`.

Both glyphs are masks over a colour token, from files in `public/icons`, for
the reason the select's chevron is a gradient: `img-src 'self' blob:` refuses `data:`
images (§13).

### Tabs come in two kinds and share only their look

Base UI's tabs swap panels inside one page and mark the current tab with an
attribute. Sibling routes cannot use them: each tab is a link to its own URL
and the current one is decided by the pathname. They are different mechanisms
and must not be forced into one component.

They do share the look, which lives in `components/ui/tab.ts` so that changing
a tab changes both. A route tab bar is `NavTabs`: links carrying
`aria-current="page"`, not `role="tab"` — claiming the tab role would promise
arrow-key movement between panels that a set of links does not have.

The tab row sets its own container width. At 21rem and below its tabs use
`px-2`, and at 19rem and below `px-1`, so the labels fit even in a narrow
pane. A tab keeps at least 24px of width and the shared 40px touch height.
Below 16rem, route links can wrap at word boundaries and their underlines
stay aligned. The row still scrolls horizontally for enlarged text and long
counts.

The current route is matched exactly, not by prefix. A section's index tab
lives at the section root, so a prefix match leaves it lit on every page in
the section.

Base UI marks the current tab `data-active`. The look was keyed on
`data-selected`, which this version of the library never sets, so the
inspector showed no current tab at all and nothing failed;
`tests/unit/tabs-active-state.test.tsx` now reads the attribute out of the
classes and checks it against what the library renders.

### A tab, a segment and a filter answer different questions

The three shapes are easy to confuse because two of them can wear the tab look.
Pick by the question the control answers, not by its outline.

- **A tab** answers "which page or panel am I on?" Its options are destinations
  or panels with their own content, and the selected one is the location:
  `NavTabs` links carry `aria-current="page"`, Base UI panels carry `role="tab"`.
  A tab strip may be long and scroll horizontally (`kh-tab-list`), it owns the
  section rule, and its labels are not required to fit at 320px.
- **A segmented control** answers "which slice of this one page?" Its options are
  parameters of the same view — a period, a view mode — not destinations. Two to
  four short labels sit in the page header beside the title, the control is only
  as wide as its labels, and it never carries the full-width section rule. It
  should fit at 320px; if the labels cannot, use a scrolling tab strip or a
  native select instead of widening the page. Insights' 7/30-day period is the
  reference.
  One recorded exception borrows the look for navigation: the sidebar's page
  switch (Home, Graph, Sources, Shares, Agents) is links with `aria-current`, not a
  parameter, and swaps no panel
  (`2026-11-23-knowledge-destination-icons-design.md`).
- **A filter group** answers "which subset of this data?" Its buttons are not
  navigation: each carries `aria-pressed`, the same list stays below them, and
  the strip may keep the tab shape (a "filter tab") without claiming
  `role="tab"` — that role would promise arrow-key panel movement it does not
  have. Inbox's relationships are the reference, and their visible tab shape is
  a look, not a semantic claim.

Beside a list, three controls narrow or arrange it, and every page uses the same
three (`2026-12-22-list-filter-controls-design.md`):

- **One condition, on or off, is a `FilterToggle`** (Needs attention, Unread
  only, Task results' Archived, which navigates since each state has its own
  address). It is a native checkbox drawn as a `quiet` button and as `soft` while
  checked, so it also works in a GET form without JavaScript. A bare checkbox is
  for a form's own fields, not for a list's filters.
- **One value of several is a `SelectMenu`**, with no caption where its values
  name the question ("All folders", "Any status").
- **The order, and what the list includes, live in a `DisplayMenu`** at the row's
  end: a `quiet` button that turns `soft`, and says "changed" to assistive
  technology, while anything in it differs from the default.

`quiet` is these controls' own button variant: `border`, not `border-strong`,
because the label already says a control is there, and a box, so the row starts on
the page's left edge.

Destinations go to underline tabs, parameters of the current page go to a
segmented control, and choosing one of several subsets goes to an `aria-pressed`
group. A control that changes the URL is not automatically a tab; a control that
does not change the URL is not automatically a filter.

### A state is a glyph and a word; an empty place leads with its action

`components/ui/status.tsx` says a state with a glyph, a colour from the semantic
tokens, and the word beside it: a sync that succeeded, one that failed and one
that is only previewed used to be the same grey sentence, so a list of sources
could only be scanned by reading it. Only the glyph is coloured; the word keeps
the surrounding text colour, which is what makes colour a second channel rather
than the only one (WCAG 1.4.1). `archived` and `none` are muted on purpose — an
archived document is a lifecycle state, not a problem. A source's type stays
plain caption text in the Sources list; `Badge` is for a label that needs a
bordered chip, not for every metadata word.

`components/ui/empty-state.tsx` is the shape of a place with nothing in it, and
is not `StatusMessage`. That one is an error or a not-found — something went
wrong, here is the way out — and sits left-aligned like the page it replaced. An
empty list is where the reader starts: it is centred, has an icon, **names the
state ("No documents yet") and never the page**, and leads with one primary
action. A second action is secondary, so two equal buttons never ask the reader
to choose. `hint` teaches the one shortcut that does the primary action, because
the empty state is the one moment a reader is looking for what to do. The line under the
title may be left out when the title and the action say everything. Compact
empty lines inside a rail or a list (a folder with nothing in it) stay one line
of `text-muted`; they are not pages.

An empty state's example drawing comes from one component,
`components/knowledge/illustration.tsx`, and every drawing is made of the same
few shapes on the same 256×96 canvas in a 1.5 stroke: a document, a folder, an
arrow, a panel, and the agent drawn as a robot, the figure its actions carry. Objects are drawn bare; only what is itself a screen surface (a
search box, a preview, a link, a page) sits in a panel. The accent marks the
subject and everything else is neutral. A drawing is an example, never workspace
data, and is hidden from assistive technology. It has no caption: it carries its
meaning in shapes (a lock on what is read-only, a pencil on what is editable),
and the empty state's title and one line of text carry the rest, so anything a
reader must know is said once in words as well. A new example is a new case in
that file, not a new component.

The ways to add a first document are one list, the registry's `empty` surface,
and every empty state that offers them reads it (`WorkspaceContentActions`), so
they have the same names, order and weight on every page. They are buttons
alone, with nothing written under each: an empty state is one title, one line
and its actions. Where the difference between them matters, on the Knowledge
page, its drawing shows both ways in the order of the buttons, and its one line
says what each leads to. An action's `detail` is shown only where a list has
room for it (the explorer, below); it is not a tooltip.

One rail is the exception: the knowledge explorer of a workspace with no
documents at all. It is shown even when the workspace has no source, and in
place of the tree it says "No documents yet" and lists the same ways to start,
each with its `detail`, for the pages beside it that do not (a source with
nothing to read). On the Knowledge page itself, whose empty state already offers
them, it is the one muted line "No documents yet": a choice is offered once per
screen. Past the first document the explorer keeps importing one click away, as
an icon in its header.

### One loading idiom, one message shape

A region that is loading shows a skeleton shaped like what is being fetched,
paired with a screen-reader-only `role="status"` line, because a skeleton is
`aria-hidden` and on its own announces nothing. Prose such as
`Loading documents…` is not a second option (a source's tree is `TreeSkeleton`, rows at tree height). The skeletons live in one module
per area rather than beside a caller: the document skeleton had two callers,
was copied into both, and the two drifted to different paddings, so the page
shifted as the route boundary handed over to the `Suspense` fallback.

When scripting is disabled the streamed document cannot replace its skeleton.
Show a `StatusMessage` in the reading column explaining how to open the page.
For a document address, offer the latest Markdown download there.

**A list that is being re-asked keeps its last answer.** The palette's
document results, between one keystroke's answer and the next, stay on screen
at half opacity, `inert` and outside the listbox, with the `Searching` status
line, rather than blanking to a skeleton on every keystroke. They answer the
previous query, so they are never a row: Enter, a click or Tab cannot reach
one. The skeleton remains for the first answer, when there is nothing to keep
(`tests/unit/quick-search-pending-results.test.tsx`).

**On a wide window the palette is split, and stays split.** From `lg` (1024px)
it is `min(1080px, 100vw − 48px)` wide and 75vh tall: the rows in a 400px left
column, each with its matched passage on up to two lines, and the active
document read on the right through the peek route's `?brief` read, with the
query's terms drawn by `::highlight(search-preview)` and the first one scrolled
to. It splits whether or not anything is previewable yet — an action row or an
empty answer shows a placeholder — because a centred popup that changed width
as results came and went would move both its edges on every keystroke. While
the next answer is awaited, with no row active, the previewed document stays,
like the rows; under an action row there is only the placeholder. Below `lg`
it is the single 640px list, its rows as before (the passage on the source's
line), and fetches no preview (`tests/unit/quick-search-preview.test.tsx`).
The preview imports the reader's renderer when it is first shown: the palette
is in every workspace page's first load and the renderer is not
(`tests/unit/composer-bundle.test.ts`).

**A navigation that is taking long says so** (2026-12-27,
`2026-12-27-ui-review-fixes-design.md` §1). After 300ms a 2px `primary` line runs
along the window's top and "Loading page…" is said once, politely, until the page or
its skeleton is on screen; a faster navigation shows nothing
(`components/shell/navigation-progress.tsx`). It is the one sign for every page,
which is why the list pages have no skeleton of their own: the next paragraph says
what one costs. It is not a `role="status"`: the toasts are the page's one status.

**The document skeleton is there while the document is not, and no longer.**
React holds a Suspense fallback it has shown for 300ms when the content's own
arrival is what ends it. That made opening a document take 383ms at p50, with
the data there at ~130ms, against 141ms without the skeleton
(`docs/superpowers/verification/2026-09-21-navigation-latency-measurement.md`).
The skeleton was kept knowing that, and this paragraph used to say there was no
middle setting. There is one: React holds nothing that a transition brings. The
page hands its skeleton over before it reads anything (`PageArrival`,
`components/shell/page-arrival.tsx`), and the skeleton, once drawn, asks for the
page in a transition. Three things keep it working
(`2026-12-30-page-weight-design.md`, `tests/e2e/reading-loading.spec.ts`):

- The page function is not async. What it reads goes into `PageArrival`'s children.
- `ScriptsFirst` stands above the route's `loading.tsx`, always in its place.
- Nothing between `loading.tsx` and the page brings a script of its own: no
  `error.tsx`, `not-found.tsx` or layout.

The hold is still there on Graph and Profile, and when the browser itself loads
a document: there React's own script in the HTML does the holding.

**A dialog, a pane or a preview whose code is fetched on demand goes through
`onDemand`** (`src/lib/on-demand.tsx`), never `next/dynamic` or `React.lazy`.
Those wait through Suspense, and the same throttle then holds what the reader
opened for 300ms with its code already there, also when the fallback is empty.
`onDemand` waits in state. It draws nothing until the code is here, or what it
is given to say, and `preload()` fetches ahead
(`2026-12-30-page-weight-design.md`, `tests/unit/lazy-component-suspense.test.ts`).

### One registry decides what can be done

`components/actions/action-registry.ts` holds the list of actions — who, in
what situation, may do what to what — and the palette, the row menu and the
empty state read it. No surface keeps its own list. Before it, every action
was welded to whichever screen happened to show it (Edit to the document
header, Import to the empty state, Archive to the settings panel) and nothing
could enumerate them, so each new surface designed the same list again and
agreed with the others by luck.

It returns data: no React, no routing, no icons. That is what makes the
availability rules testable without a DOM, and they are the part that is easy
to get quietly wrong. Icons are named and resolved at the surface.

**Availability has three axes, and conflating them is a defect, not a style
choice** (§17 and `CLAUDE.md` both say so):

1. workspace capability — `canWrite`, `canImport`, `canOpenSettings`, …
2. source ownership — `SOURCE_MANAGED` content is read-only in the Hub however
   capable the caller is
3. target state — an archived document, or a historical revision, offers
   reading, not editing. An archived page says so on a line above its title, with
   Restore beside it for whoever may use it (2026-12-27; it was a badge among the
   page's facts), and `/d/<code>` leads whoever may read it there

The document page had all three spelled out inline at one call site, which is
how the registry knows they are the right three.

**The registry is not authorization.** It decides what is *shown*. The
application service decides what *happens*, and must refuse an action that was
never offered, because knowing an ID grants nothing. Tests assert both halves
separately.

### A control that cannot do its job yet is disabled

A server-rendered `<form onSubmit>` with a `type="submit"` button and no
`action` is submittable before React attaches `preventDefault`. The browser
then performs a **native** submit — a GET to the same URL — the server
re-renders from stored state, and everything the reader typed is gone without
a word. Measured on the document editor: a draft in the textarea is replaced by
the saved content and the URL gains a bare `?`.

So a submit button is disabled until its form has mounted (`useHydrated`). The
brief disabled state is the truth, not a cosmetic cost: the form genuinely
cannot accept a save yet. It is also what makes the behaviour testable, because
a test clicking the button waits for it rather than racing it — CI caught this
as an intermittent failure where a second page loading in the same browser
delayed hydration past a save.

**`javaScriptEnabled: false` does not model this state.** These routes stream,
so their content arrives in a hidden `<div>` at the end of the body and an
*inline* script moves it into place; turning JavaScript off stops that too and
the form never reaches the page. Blocking the framework chunks is the faithful
version — inline scripts still run, React never hydrates.

### The workspace switcher appears when Team workspaces are open

Personal-only mode opens My Space directly. Search takes the first row below the
sidebar header. The expanded sidebar, compact rail, and Menu drawer show the
switcher when Team workspaces are enabled. Server authorization enforces Team
availability on direct routes and API calls (`docs/operations/team-workspaces-availability.md`).

### A timestamp is rendered in the reader's zone, which means twice

`components/ui/timestamp.tsx` is the only thing that renders a moment in time.
`formatDateTime` and `formatDate` take the zone as a **required** argument,
because leaving it to the runtime is precisely the defect: three of the six
render sites were server components, so the server's zone was what reached the
page and stayed there — a reader in Asia/Taipei was shown UTC on the Sources
list, in search results and in the audit log, permanently, not as a flicker.
A required parameter means a new call site cannot inherit that by omission.

Nothing in a request carries the browser's zone, so `Timestamp` renders twice
on purpose. The first pass — on the server, and again as the first client
render — formats in `SSR_TIME_ZONE` (UTC), so the two agree byte for byte and
React has nothing to reconcile. An effect then swaps in
`Intl.DateTimeFormat().resolvedOptions().timeZone`. **An explicit agreed zone
is the point**; formatting the first pass in the runtime's own zone is what
tore the markup before.

The cost is worth stating rather than hiding: for the moment before hydration,
and for a reader with JavaScript off, the visible zone is UTC. The `dateTime`
attribute always carries the exact instant, so nothing machine-readable is
ambiguous, and the e2e tests compare the rendered text against that attribute
re-formatted in the browser's zone rather than against a fixture string.

The locale is still one constant (§15, one module) rather than the reader's,
because honouring that one needs a server-side resolution — a header or a
stored preference — which is a product decision. The zone did not need one:
"the reader's browser" is answerable in the browser.

### Feedback has one place, and undo is a promise

`components/ui/toast.tsx` is the one region: fixed in a corner, mounted by the
app shell, `role="status"` with `aria-live="polite"`. It holds one message at a
time and clears on navigation, because a toast describes what just happened
*here* — except one that says its own action is what navigates: archiving the
document that is open sends the reader to the list, and the Undo has to be
there when they arrive. Its one action is Undo, or, after a rename left
unanswered, `Update links`: an action that is not Undo names what it is doing
(`busyLabel`) and, when done, what it did, since "Undone." would be wrong
(`2026-12-27-rename-updates-links-design.md`). Such a toast survives the navigations of the next few
seconds, plural because one push can be several (the router changes the
address to the route it was sent to, and that route redirects), and a later,
unrelated navigation clears it as usual.

The region is rendered whether or not it holds anything. A live region
inserted at the same moment as its content is not reliably announced, and the
older pattern — a `<p role="status">` appearing inside the panel that
performed the mutation — also pushed the rest of that panel down as it
arrived.

**Messages split by whether the reader must act on them.** A failure stays
where the control is, next to the field or the button that produced it, and
can mark that field invalid; that is what `GovernanceError` is for. A
confirmation reports and gets out of the way, so it goes to the toast. A
mutation that *navigates* to its own result gets neither — saving a document
lands on the saved document, and a toast on top of that is noise.

**A refusal that says nothing about access does not re-check it.** A failed
request that might mean the caller's access changed makes the shell re-check
it, and while it does every mutation is paused and "Unable to confirm
workspace" is shown. That is the right price for a 403 and the wrong one for
"this folder is not empty": the caller can still do everything they could a
moment ago. Conflicts about content — a stale revision, a full share-link
list, a folder that is not empty, a parent that is archived, a move into
itself — are excluded in `requestWorkspaceAccessCheck`, and a test holds each.

**A key that moves a row is announced in a live region, not in a toast, and
the live region is not `role="status"`.** After Alt+↑/↓ the tree says where the
row is now ("Moved “B” up. Position 1 of 3.") in an `aria-live="polite"` region
it owns, remounted per message so the same words twice are heard twice. The
toast layer is the page's one `status`; a second would make every "find the
status on this page" query — the e2e suite has several — ambiguous.

**A choice among places is a native radio group, with its label as the target.**
The Move dialog lists the top level and the folders as `<input type="radio">`
visually hidden (`sr-only`, and `relative` on its label so it stays with it) and
a label that carries the row's look through `has-[:checked]`, `has-[:focus-visible]`
and `has-[:disabled]`. The arrow keys, the group's one tab stop and the
checked state are the browser's; a custom listbox would have had to rebuild all
three. Where a place cannot be chosen (where the item already is) the radio is
disabled and the row says "Current". Tests click the label, as a reader does:
a forced click on the hidden input lands wherever the pixel is.
The same recipe draws any single choice shown side by side (a segmented control),
as the share dialog's audience is: a fieldset with a visually hidden legend, and
the checked option marked by border and weight as well as tint, never by tint alone.
A tab swaps a view; a choice that only changes the fields below it is a radio.

**A mutation that navigates to its result refreshes on arrival.** The push
fetches the destination page fresh, but a layout the two routes share is kept
as it was: saving a title left the knowledge sidebar naming the document by
its old one until a reload. `router.refresh()` renders the layouts again, but
never in the same breath as the push: a navigate dispatched while a refresh is
pending discards it, and a refresh sent alongside a push was measured leaving
the reader on the editor (#49). So the mutation calls `refreshOnArrival(href)`
before pushing, and the destination (`useRefreshOnArrival` in
`components/shell/refresh-on-arrival.ts`) refreshes once it has mounted, when
there is no navigation left to race. Saving and creating a document both work
this way.
An open document that was renamed and then left is the one other case: it
refreshes from its own unmount, once its last save has ended and its recovery
draft is cleared. The page it was left for has replaced it by then. Measured 2026-12-28 in a production build: a
refresh sent 0 to 400 ms after a push, also one to a route that redirects, left
nobody on the page they came from (0 of 100), and neither did a rename followed
at once by creating a document, archiving, or going on to a second page
(0 of 78).

**Undo is offered only where a reverse operation already exists.** An "Undo"
that cannot restore the previous state is a lie. Archiving a workspace,
renaming it, granting access, changing a role and revoking a grant all qualify,
and so do archiving and restoring a document or a folder, renaming a folder,
and moving a document or a folder through the Move dialog (back to the folder
and the place it came from): ARCHIVED is a lifecycle and not a deletion, so the
document keeps every revision and its place, and restore is the reverse. A step
made with Alt+↑/↓ gets no Undo toast — its reverse is the step the other way,
and a toast for every key press would bury the tree — and is said aloud
instead (below). Creating a folder does not:
the nearest thing to taking it back is archiving it, which is not the same.
Editing a document does not:
its reverse would be a *new* revision, which is a feature and not an undo.
Applying an import does not: the import spec forbids both force-apply and
rollback.

The reverse call is not always the mirror of the forward one. Restoring a
revoked grant goes through the add endpoint, because changing the role of a
membership that no longer exists is refused — and it is a new grant, which the
audit trail records as such. The tests assert the state after the undo rather
than the toast, which is the only way that distinction shows up.

**A two-step confirmation is kept only where undo is impossible and the
consequence is real.** Asking twice before something reversible buys nothing
and teaches the reader to click through the prompts that matter.

Where one is kept it is `ConfirmDialog` (`components/ui/confirm-dialog.tsx`,
Base UI's AlertDialog), never `window.confirm`: the native one cannot be themed,
holds the page's JavaScript thread while it is up, and reads differently in
every browser. It is the modal surface (`xl`, `modal`), and **the safe answer
holds focus** — Cancel is first and takes it, so Enter on a dialog that has just
opened never confirms by reflex; Escape and the backdrop both mean no. Its
confirm button names the act ("Discard changes"), not "OK". A dialog inside a
form is rendered beside it, not in it: React events bubble through a portal to
the component that rendered it, and the form's keys are not the dialog's. The
composer's Cancel is the first user, and the draft is still cleared only on the
discard answer. A review comment box's Cancel, holding written words, asks the same way (inline review spec, 2026-11-24).

Error and not-found states take their shape from `StatusMessage` — heading,
one line, optional action — so that a new boundary cannot invent a fourth
spelling. Boundaries are placed where the shell survives them: the workspace
boundary keeps the topbar and sidebar mounted so the reader can navigate away
instead of reloading. `global-error` replaces the root layout, so it restates
the stylesheet, the typeface and the theme stamp; without the last of those a
dark-mode reader is handed a white page at the worst possible moment.

## 16. State strategy

No Redux, Zustand or other application-wide state framework.

```text
URL              → Workspace / Source / Document, and anything shareable
Server data      → Workspace / Source / Tree / Document / Revision / Import state
                   Personal drafts and account favorites
Persisted local  → Scroll position, nav collapse, theme, recent reads, and the
                   view arrangement the user set (see §11)
Local component  → Genuinely ephemeral chrome: inspector open, drawer open
```

Local component state is for what should not outlive the interaction. Tree
expansion and the tree filter are still held there and should not be; §11
covers why, and it is now done: `usePersistedJson` holds it.

A global state library is added only if a concrete requirement proves local
ownership insufficient.

## 17. Domain contract boundary

The frontend does not redesign or bypass the application/domain contracts:
workspace identity and access resolution, KnowledgeSource semantics, source
ownership, stable document identity, immutable revisions, archive lifecycle,
tree behavior, folder ingestion, the SourceEntry/provenance model,
Preview → Confirm → Apply, sync-version conflict handling, authorization
rules.

**Frontend work must not weaken server-side authorization. URL parameters are
navigation inputs, never authorization proof.**

A narrow read-only projection may be added where the UI needs information the
domain model already stores. Such a projection must not alter lifecycle
semantics.

## 18. Open items

Known gaps against the principles in §2. This list is canonical; the audit
that found them is recorded at
`docs/superpowers/verification/2026-09-20-linear-design-alignment-audit.md`,
which also covers what was addressed at the time and is a point-in-time
record rather than a tracker.

Each of these changes behaviour rather than appearance.

A fifth is closed on its own terms: timestamps now follow the reader's
browser (§15). It was the only item on this list that was a defect rather than
a gap — three of the six render sites were server components, so a reader
outside the server's zone was shown the wrong time and kept it.

Four items that used to head this list — `⌘K` searched only, no row carried a
context menu, empty states offered no guidance, and there was no toast or undo
layer — were four exits from one missing thing, a list of what can be done, by
whom, to what. That list now exists (§15) and all four read it, so they are
closed. The record of what was decided, and of two claims in the old wording
that turned out to be false, is
`docs/superpowers/specs/2026-09-21-action-model-spec.md`.

The toast item is worth one correction of its own: the announcement was never
broken. `role="status"` carries an implicit `aria-live="polite"`, and an
earlier wording here counted literal `aria-live` attributes and read as though
nothing were announced at all. What was missing was a place for feedback to
live that was not inside the panel that produced it, and an undo offered only
where it could be kept.

One of those claims is worth repeating here, because the old item is the kind
of thing a reader trusts: **archiving a document and copying a link did not
exist in this product when it was written.** The item said a context menu was
missing for three actions when two of the three had never been built. Copying
a link was built with the menu. Archiving was the other half, and it was never
a domain change: the domain had always had it (`archiveDocument`,
`archiveFolder` and their restores in `HubKnowledgeCommandService`), and what
the web lacked was an entry. That is now added (daily-driver spec §7), and the
registry took it as this paragraph said it would, as entries rather than a
redesign — with one thing it had not carried, the state of the source apart
from the state of the document: an archived source's documents read as
archived and cannot be restored until the source is. Archiving turns the links
that pointed at a document into unresolved ones, because links resolve only to
active documents; the confirmation says how many, in words. Restoring heals
them, since resolution is read at read time and nothing was rewritten.

The 2026-09-30 personal rollout adds document/folder organization through the
existing Hub commands, Markdown downloads, revision restoration, persistent
personal drafts and account favorites. The personal rollout spec supersedes
the earlier deferred-product decisions on these operations. The workspace switcher appears when server configuration enables Team workspaces.

1. The palette is mostly navigation, and that is a product gap rather than a
   UI one. Counted against the code it can offer about fourteen entries, of
   which the majority are ways to get somewhere; a command palette does not
   create commands. Worth revisiting when this product has more a reader can
   do, not by adding entries that do nothing. (2026-09-29: two entries were
   added for real product behaviour — Open graph and Show backlinks — which is
   the kind of addition this item asks for; the count is about sixteen, still
   mostly navigation.)
 2. `spacing` was the one scale still left at Tailwind's default rather than
    replaced, so paddings, margins and gaps were unenforced. Closed: `padding`,
    `margin`, `gap` and `space` are now replaced with the 2px-base ladder the
    codebase actually uses (`0`, `px`, `0.5`–`6`, `auto` on margin,
    `16` on padding for `StatusMessage`), and the three off-rhythm sites are
    migrated — document content padding unified at `py-6`, tree empty-state
    indent at the nearest rung, search-field icon clearance as a documented
    arbitrary one-off (icon geometry, not rhythm). Replacing `spacing`
    wholesale stays the wrong fix: Tailwind feeds it to `width` and `height`
    too, and a 288px sidebar is not a decision about rhythm. (Page container
    widths were the other half of this item and are now §7.)
 3. Editing was a different page from reading. Closed: the document composer
    (`docs/superpowers/specs/2026-09-28-document-composer-design.md`) edits
    in the reader's layout on the same `/edit` and `/new` routes. The title
    follows the content (metadata title, then the opening H1, then a typed
    field), the document is edited rendered with its Markdown a toggle away,
    and the navigation guard this item asked about became a tab-scoped draft
    restored on return, since the App Router cannot intercept in-app
    navigation. Personal workspaces now save drafts to the account separately from published revisions, with a local recovery copy and visible save status; Team drafts remain tab-scoped.
 4. The primary navigation and Knowledge tree share one workspace sidebar
    (`src/components/shell/app-shell.tsx`,
    `src/components/knowledge/workspace-knowledge-navigation.tsx`).
 5. One thing is deferred on purpose, with the condition that reopens it. List
    pages sit in `kh-page` rather than spanning the window; widen them when the
    Sources list is long enough that the width costs a reader something. (`E`
    acting only on the document being read, not on the focused row, was the
    other half of this item; it closed when rows gained keys a reader reaches
    by focus: `docs/superpowers/specs/2026-10-02-row-keyboard-actions-design.md`.)

## 19. Completion criteria

- Off-scale type, radius, elevation, motion and spacing-rhythm values do not compile.
- The `lg` radius and both elevation tokens appear only on floating surfaces.
- No component declares a colour outside the token layer.

### On ladder depth

The reference carries more rungs than this contract does — three border levels
plus a translucent one, four line levels plus a tint. This product has two
(`border`, `border-strong`) because it has two jobs to express: a decorative
divider and a control boundary. Depth is added when a surface needs a
distinction that cannot be made with what exists, not to match a count.
- One focus idiom across the codebase.
- Light and dark themes resolve every token.

## October 2026 remediation

A workspace uses one sidebar on desktop, 272px wide until its reader drags its edge (240 to 480px, kept in this browser; the edge is a `separator`, moved with ← → too, and a double click or Enter gives the usual width back; `2026-12-27-ui-review-fixes-design.md` §3). The collapsed rail and the Menu drawer keep their widths. The switcher, Search and primary navigation sit above the Knowledge section, and the account menu sits at the bottom. The workspace tree scrolls independently and keeps its folder state when a page changes. Its authorized source headers load with the shell and expanded sources load their documents on demand. Favorites and Recent open from the star and clock buttons in Knowledge. Those buttons follow a muted `Knowledge` heading. Under Search, a page switch holds Home, Graph, Sources, Shares and Agents: a `switch-track` with the current page raised on `switch-thumb` with its icon and name, the others icon-only and named by tooltip and accessible name; on a page that is none of them nothing is raised (`2026-11-23-knowledge-destination-icons-design.md`), except that Agents is raised on the pages it holds, Task results and Copy for Agent, and Graph is drawn as an orbit (`2026-12-24-navigation-findability-design.md`). The collapsed 48px rail lists them among its own icons. The sidebar can collapse to 48px. Inbox never changes the sidebar's width or mode: entering it keeps the reader's expanded or collapsed choice, and the Menu is only the below-1024px layout. Below 1024px the Menu drawer offers the same primary navigation and Knowledge tree. The explorer has no multi-select: each row's own menu acts on its one document, and a document row shows its glyph, not a checkbox (multi-select was removed on 2026-10-28 because the hover checkbox read as noise over the list). A row's name has the row's whole width: its star, preview and menu float over the name's end while the row is hovered or focused, and on touch, where nothing hovers, the menu stands there alone (2026-12-27). The primary rail opens with the wordmark and its collapse control, then the workspace switcher, then a Search row drawn like navigation. A personal workspace places its single **Inbox** link beside the collapse control when the desktop sidebar is expanded, with the unread count on the icon. The compact rail and Menu drawer put Inbox first among their navigation rows (`2026-10-31-single-inbox-entry-design.md`). Where its own box is at least 75rem wide the Inbox is a 22rem discussion index beside the selected discussion: one row per discussion, newest activity first, over four relationship tabs (`All` / `My documents` / `Following` / `Mentions`) and status and unread filters that are server-side and live in the URL; the selection is the thread (`?item=`), nothing is selected on arrival because selecting marks it read, ↑/↓ move it, and a modified click still opens the document. The page has no unread count of its own — the sidebar badge shows the unread total — and documents and folders shared with the reader by name sit in a separate unread **Shared with you** section (`2026-11-04-inbox-discussion-index-design.md`). The 272px sidebar counts against that box, so a 1440px window shows the plain list until the reader collapses the sidebar; entering Inbox never collapses it. Narrower, it is the same index as a plain list whose rows open the document. The reader pins the breadcrumb and document actions at the top of the pane. The breadcrumb aligns with the reading column, and the actions sit 24px from the pane’s inline end. The breadcrumb reserves room for the nearest folder or source and truncates the other segments when the path is long; in a pane under 40rem the levels between the first and the page fold into one `…` menu of links, so the page's own name is what is left whole (`2026-11-25-reader-chrome-polish-design.md`). Under 30rem (a phone) the page's name is the title below the line, so the crumb keeps the source's name whole instead of showing `N.. > Edi…` (2026-12-06). Share is an icon button like the actions beside it (accessible name and tooltip `Share link…`); Comments and Details sit beside it, then Document actions. Below `sm` Markdown source and Details are rows of the overflow instead, so that the page's name has room (2026-12-27); in focus mode, which has no overflow, they stay. The overflow opens with how the page is shown, the Focus mode and Full width checkboxes (then those two, below `sm`) and a rule under them, then the row menu's sections without what the header has its own button for: Copy link and Add or remove from favorites; Copy for Agent and Download Markdown; Duplicate, Move and Lock or Unlock; Archive or Restore, last (amended 2026-12-14). A page can be arranged without going back to the tree. The document's own title is `page-title` 32/40, with its page icon above it; when the title is the H1 the document opens with, that leading H1 wears the same scale. The icon is a document-level choice and never a revision. The picker is a popover over a bundled catalog of about 350 emoji (`src/lib/emoji-catalog.ts`, no dependency, no fetch), grouped Suggested (the original 16, first and not repeated), Smileys, People, Nature, Food, Activities, Travel, Objects and Symbols, each with English and Traditional Chinese keywords. Its search field takes focus on open; a query matches name and keywords as a case-insensitive substring and lists results in catalog order, or says "No emoji match." in muted body-sm text. Arrow keys move through the grid (a cell shows focus with the focus ring, drawn inset so the scrolling list does not clip it, as menu rows do — the hover fill alone is not a focus indicator; ArrowUp from the first row returns to the field), Enter in the field or on a cell chooses, Escape closes and returns focus to the trigger, and IME composition is never read as a key. "Remove icon" stays. The server accepts exactly the catalog's characters (`isPageIcon`); `tests/e2e/page-icon-picker.spec.ts` drives it. The same icon follows the document to every retrieval surface — tree rows, Home's Recent and Favorites, the ⌘K palette, full search and the shared page — so scanning for a glyph works wherever a reader looks. A pinned bar's lower edge is not a rule: while it is pinned, the content scrolling under it fades into it through a 16px gradient from `--kh-bg` to transparent (`.kh-fade-below`, in `globals.css`), drawn below the bar, click-through, and never taller than would swallow a line of text. The composer's pinned command line uses the same edge. The rule is for a page's pinned *top line* over reading or writing; a sticky table header and a pinned bottom action bar keep their rule, which separates a header from its rows and an action bar from the form it acts on. On a document page the sidebar’s wordmark row and the document’s breadcrumb row are each 48px high. Narrow screens keep a topbar (Menu, search icon, and the document's title, star and actions once its header scrolls away) and one Menu drawer headed by the switcher (`2026-10-08-workspace-switcher-in-rail-design.md`). While the Inbox behind that button has something unread, the button carries a `primary` dot and its name says how many ("Open menu, 3 unread in Inbox"). Reader/composer share DocumentPane geometry and lay a document out line for line alike — the 48px path line, the page icon and `page-title` title with one muted caption line under it (the page's own `#` title comes first, and that line follows it, with the "On this page" disclosure after it; Read only is a compact lock badge on that line whose explanation, with the update link, is a popover opened by hover, keyboard and tap), the outline (rail or disclosure), then the text — so nothing moves between reading and editing (`tests/e2e/zz-editor-blocks.spec.ts` measures both). The composer pins Save/Cancel/Markdown in its path line; its draft status and title hints take the reader's "Updated" line, which stays one line tall when empty and may wrap to a second only while a status needs it (a rename notice beside a draft status on a phone) — a jump the writer caused, not one between reading and editing. Details is the reader's panel with the reader's open state: the document is edited inline, so a panel open while reading is open while editing and after Cancel or Save, beside text that has not moved. The composer has a Details button in the reader's place, last in its path line, but no ⌘I, which the editor gives to italic. See `2026-10-02-linear-remediation-design.md` for the coordinated contract. Kbd and graph action hints use `text-muted` to meet small-text contrast. Desktop controls retain 24/32/40px heights; coarse pointers get at least 40px physical targets through the shared control and field classes.

**Editor page polish (2026-11-25, `2026-11-25-editor-page-polish-design.md`).**

- *The stand-in and the editor are one layout.* The reader's render shown while the editor loads and
  the editor itself must place every block of the article within 1px of each other
  (`tests/e2e/zz-editor-handoff-shift.spec.ts` records block rectangles and `layout-shift` entries
  across the swap). Where the two are different technologies the rule is written once and both use
  it: a to-do (GFM's `li.task-list-item` with its native checkbox in the reader, `li[data-item-type="task"]`
  with a drawn box in the editor) has no bullet and hangs its box in the list's gutter at
  `--kh-task-left` (-1.375rem), so its text starts where a bullet's does; the reader's box is not dimmed;
  an unresolved link keeps the reader's grey dashed look in the editor (`.kh-editor a` yields to
  `[data-unresolved-link]`). The meta line shows the word count from the first render and the first-use
  hint follows it from `sm` up, so the line neither changes height nor loses a fact at the swap.
- *No default page icon.* A page with no icon shows none, in the editor as in the reader. "Add icon"
  (glyph and words) is revealed on pointing at the header, on focus within it, and always where
  nothing can point (`hover: none`); the control is in the tab order throughout. The writer's page keeps a
  32px quiet row above the title for it, so revealing it moves nothing; the read-only page, which has no
  such control, has none.
- *One outline rule.* "On this page" lists the headings written in the Markdown, `h1` to `h4`, on every
  surface (rail, disclosure, inspector tab; reader and editor). The title is listed exactly when it is an
  opening `#` of the Markdown (then it is the first entry, on both pages); a title kept in the title
  field is the page's name and is not a heading, so is not listed. The editor recomputes the list from
  its text, with the same function (`extractOutline`) the reader uses.


### Shared article discussion layout (2026-10-12, PR #168)

The shared reader uses `.kh-share-page` as its layout scope. `.kh-share-heading` and `.kh-review-entry` use the existing `kh-reading-column` / `max-w-reading` measure while comments are collapsed. The page reads bar, Comments row, title, byline, article, whichever title it is: the saved title as the page's own `h1`, or, when the Markdown opens with a `#` heading (`markdownOpensWithHeading`), that heading, with the byline drawn right after it through `MarkdownRenderer`'s `afterTitle` (a `div`, no review path, so anchoring and the prose's paragraph spacing pass it by). The byline under the title is `.kh-byline`: its dots are drawn before each item and clipped at the line's left edge, so a wrapped line never ends on one. The page's footer is in the same column and widens with them when comments open. The bar, the byline, the article and the footer start their text on one left edge at every width: the article is widened on its right only (32px, for the 28px passage markers), never on its left. `.kh-review-document` derives its maximum width from `theme("maxWidth.reading")`; opening comments at 1200px adds a 320px rail, so the combined maximum is calculated as reading + 320px (currently 1180px). This is a composition of existing prose width and a discussion panel, not another general page-container token. On mobile the bar stays one row: the comment count is compact and Save/Open keep icon-only labels. `.kh-review-reading` is the positioning context for sibling passage markers; its article has symmetric 32px gutters, reserving a marker lane without rewriting Markdown.

**The owner's reader uses the same rail** (`2026-10-12-owner-comments-rail-design.md`), where the document pane is 48rem or wider (2026-10-28 amendment; the outline's own query is 60rem) — from 60rem in the outline's place, opening Comments hides the outline rail, shows the outline disclosure above the article, and widens every `kh-reading-column` in the pane by the rail's 320px so the title and the article keep one left edge. Where the pane is 88rem or wider it holds outline, article and rail (224 + 860 + 320 = 1404px): there the outline hangs off the column's left edge, as on the shared page, and stays beside the open discussions; the column is centred in the pane and moves left only as far as the rail needs (nothing from a 1500px pane). Below 88rem the outline is on the right and the rail takes its slot. Whether discussions are a rail or a drawer is said once, by `--review-rail` on `.kh-review-document` (a media query on the shared page, a container query in the pane); scripts read it and mirror it as `data-review-inline`, and no script asks the window. Its entry is a control in the document header, after Markdown and Share and before Details — the two that open something on the right sit together — showing a glyph and the number still open. Where the owner can start a discussion, the glyph still opens the panel when the count is zero. The empty panel points to text selection and the block's comment action. A shared page gives a reader who may write the same per-paragraph comment button — its keyboard way in, since read-only text cannot be selected from the keyboard — in the article's 24px left padding, where it stays beside an open rail (inline review spec, 2026-11-24 amendment). On both pages the paragraph buttons are one tab stop — a vertical `toolbar` with a roving tabindex, moved through with the arrows, Home and End. The rail's heading is one row on both pages: its name and filter, then refresh and a cross to close; on the shared page Add comment is the row beneath it. A cross, because Details is the panel glyph and is directly above. There the rail is open on arrival when a discussion awaits the owner, and a closing is remembered until a new one arrives; the shared page stays collapsed until asked. It is there from the page's first frame, with its cards arriving into it: the server's read says what awaits, and the pre-paint script what this browser has closed. The outline's slot stays where it is under the rail, unseen, so the column is centred in the same room open or closed and does not swing on its way (2026-12-27, `2026-12-27-ui-review-fixes-design.md` §2).

**An open rail never becomes a drawer by itself** (2026-12-27, §8 of the same spec), on either page. Where its room goes (a side peek, Details, a narrower window) it steps aside and is back when the room is, a comment being written included; while it is aside, Comments opens the drawer, on purpose.

`.kh-review-panel` is hidden when collapsed and is opened as the existing Drawer below 1200px. `.kh-review-thread-list` uses measured `--review-thread-top` and `--review-list-height` only on desktop; the 12px collision gap follows the rhythm scale. `.kh-review-toolbar` stays below the 48px Comments entry, and `.kh-review-composer` uses a 160px sticky offset to leave those actions accessible. These component geometry values describe this reader; they are not reusable spacing tokens.

Native `document-review` highlights keep the existing highlight/selected-text tokens. The passage of a comment being written is marked with `document-review-draft`, in the same highlight tokens, until its composer closes. The selected discussion uses `document-review-active` with `--kh-primary` / `--kh-on-primary`; active cards use border-primary and bg-selected. Both themes inherit their existing palette. Passage controls use `rounded-sm`, muted text, the shared focus ring, and an accessible count and quote. No new color or radius token is introduced. Collapsed errors/revision notices remain readable, and selecting supported text offers Comment without requiring the reader to discover the rail first. Selecting text that cannot take one shows a single muted `text-body-sm` sentence (`role="status"`) in that control's place, after a 400 ms pause; in the owner's reader the control and the sentence are in the document header, before Comments (`2026-10-13-review-anchors-and-owner-threads-design.md`). A quote from a code block is set in the monospace face with its line breaks.

A mention in a comment (`@name` of a person the comment really mentioned) is a `button` set in `text-kh-link` `font-medium`, and opens a popover-surface card (`rounded-lg`, `shadow-popover`, `bg-kh-bg`, `border-kh-border`) on hover, focus and tap: `name`, then `name_en · emp_id` in `text-caption text-kh-text-muted`; no new token (`2026-10-30-review-mention-highlight-design.md`).

See `2026-10-09-shared-personal-document-inline-review-design.md` §4.0.1 for focus, draft retention, stale-revision replies and measurement behavior. The Comments count belongs in the accessible name; keyboard focus never expands away its own control. Escape in a reply or new-comment form does not close the panel or discard the draft.

### Diagrams in a document (2026-10-13)

§8 gained "Diagrams in a document": a `mermaid` block is drawn as an image, with colour from six existing tokens and none added, the system's type, a `Source` disclosure under it, and one `text-caption` line when it cannot be drawn (`2026-10-13-reader-mermaid-design.md`). Nothing else in this document changed.

### Images and tables in a document (2026-10-14)

§8 gained "Images and tables in a document": an allowed image opens larger in a
dialog, and a table scrolls in its own box under a sticky header. Every table in
every existing document and shared page changes with it — a 70vh height limit and
an 8rem minimum column width. No token was added.

### A link to a document previews it (2026-10-14)

§8 gained "A link to a document previews it": a resolved link shows the
document's title and opening in a popup, from a new read endpoint,
`GET /api/documents/:id/preview`, held to the document page's own access check.
No token was added.

### A comment button beside each paragraph (2026-10-14)

On the owner's page each paragraph has a comment button in the reading column's
24px right padding (`2026-10-12-owner-comments-rail-design.md`, amended the same
day): `size-6`, `radius-sm`, `text-muted`, taking `bg-selected` and
`selected-text` under the pointer, and the chosen paragraph is marked with
`bg-selected`. The article's width and its 32px marker margin are as they were.
No token was added.

### Block controls and the `/` list (2026-10-14)

§10 gained "Block controls and the `/` list": the rendered editor's 56px left gutter, hung left of the text so the editor keeps the reader's measure, the add and move controls in it, and the list `/` opens. No colour, radius or elevation token was added.

### Rendered slash blocks (2026-10-15, PR #200 follow-up)

The rendered editor shows a Toggle as a native disclosure with an editable,
plain-text summary and a block body. A toggle made from `/` or `+` opens with the
caret in its (empty) summary, which keeps its `Details` placeholder; one made from
a paragraph by the toolbar keeps the caret in the empty body. The chevron and the
summary text share one line: in the editor the chevron is hung in the summary's
20px left padding, as tall as the first line (`1lh`) and centred in it, so the
trailing break ProseMirror keeps in an empty title cannot push it, or the
placeholder, onto a second line; the reader's own chevron is unchanged, and so is
the Markdown of every toggle already written (editor Notion-parity spec, decision
17). Clicking the summary's chevron or pressing Alt+Enter changes the saved open
state. Typing in the summary edits its title; Enter at its end moves to the first
line of the body, opening a collapsed toggle first. Existing bare
`details`/`summary` Markdown uses the reader's exact recognizer; unsupported HTML
stays inert text. This supersedes the earlier raw-tag editing limitation.

Callouts show the reader's glyph and kind title. Their source marker remains in
the document for Markdown round trips but is hidden in rendered editing; the kind
is changed from the title, a button that opens a menu of the five kinds (§8,
"Callouts"). This supersedes the marker-visible portion of the editor
reader-hints contract. Their bodies remain editable.

(Amended 2026-12-09, `2026-12-09-editor-live-code-block-design.md`: a code block other than a
`mermaid` diagram is always its editable code, coloured as it is typed by the reader's highlighter
as decorations, with the language field and Copy over its top right corner where the reader shows
them; there is no `Edit code` or `Done editing code` for it. What follows about entering and leaving
the block holds for a diagram only; the field and the keys hold for every block.)
A code block is entered by pressing it (as the rendered block, 2026-11-17, below) or its `Edit code` button; it shows a
`Language` `<select>` beside `Done editing code`: Plain text first, then the
languages the reader's highlighter registers (`code-highlight.ts`), plus the
fence's own language when it is none of them so opening the field never loses
it. Choosing one rewrites the fence's language in the Markdown; Plain text writes
a fence with none. The field is `caption` text, `md` radius, the border token,
with the shared focus ring, and it is absent while the block is shown. In the
code being edited, Tab inserts two spaces at the caret (or at the start of every
selected line) and Shift-Tab removes up to two leading spaces from each line the
caret or selection touches; Tab is bound nowhere else outside a table's last
cell. (Amended 2026-11-19: on the document page, Tab at a bare caret in plain text is
now claimed and writes nothing, and Escape then Tab leaves the editor. Selected
text and the composer keep the old Tab. See "Editor keys and caret" below.) Escape there ends the editing state and selects the code block (a second Escape returns to its text), which is how a keyboard user steps out; an open language field or callout menu takes it first (decisions 7, 19). In a table, Tab in the
last cell adds a row of the same width and moves to its first cell; Shift-Tab is
unchanged (decision 18). No token was added.

Editor tables use the reader's bordered scroll container, 70vh height limit,
sticky header and 8rem minimum cell width. Cell paragraphs have no article-level
vertical margin, so a one-line cell has the reader's height. No token is added.

### Pasted HTML

The rendered editor reads clipboard HTML through `editor/paste-html.ts` (a `transformPastedHTML` step; the Markdown reader is untouched and nothing is passed through as markup). `<s>` and `<strike>` paste as strikethrough; a `<li>` led by a checkbox `<input>` (bare, or inside a `<p>` or `<label>`) pastes as a to-do carrying its checked state; a `<table>` with no `<thead>` and no `<th>` uses its first row as the header row. `tests/unit/editor-paste-html.test.ts` pastes each and re-opens the saved Markdown.

Plain text that reads as Markdown pastes as Markdown (`editor/markdown-paste.ts`, `2026-11-19-paste-and-links-design.md`). The signs are a block line (heading, list, quote, fence, table), an inline mark, or `[text](url)`. Such a paste goes through the editor's own parser, so a `[[wikilink]]` arrives as the node. Text without a sign pastes one paragraph per line. A pasted heading or list keeps its block, and a paragraph at either end runs into the line it lands in. A single address pasted at a caret is a link to itself. A typed address becomes a link on the space after it. A typed `[text](url)` becomes the linked text. None of this happens in code or a table cell.

### Editor Notion gaps (2026-11-17)

The second edit-mode audit (`2026-11-17-editor-notion-gaps-design.md`) closed
seven gaps left after the 22-decision pass of 2026-11-15:

- A to-do's box is a real control in the editor. The drawn box stays
  (`li[data-item-type="task"]::before`), and an invisible, focusable button
  widget sits over it (`editor/task-checkbox.ts`, `.kh-task-toggle`): click,
  Space or Enter flips the item's `checked` in one undo step, and the Markdown
  stays `- [ ]` / `- [x]`.
- The pointer's gutter, the block menu, drag, `+`, `Mod-d` and
  `Mod-Shift-ArrowUp/Down` act on the nearest list item, not the whole list.
  A conversion of one item splits its list around it; three menu items cannot
  drop content (`canTurnInto`). Delete removes the item and keeps the list, and
  removes the list itself when it was the only item. Escape still selects the
  top-level block, as the 2026-11-15 decision 7 says, and the list keys still
  act on that selection. (Amended 2026-11-21: Escape selects the item too, see
  Block unit.)
- (Amended 2026-11-21: in the column menu, see Table controls.) The table actions carry a **Column alignment** select (default, left, center,
  right). It writes GFM's delimiter row; the reader already renders it. A
  header-row toggle is not offered: GFM requires a header row, so there is no
  Markdown state for "no header".
- Pressing a rendered code block opens its raw code, as Notion's does; the
  corner button stays for keyboard users and says "Done editing code".
  (Amended 2026-12-09: a diagram only; every other code block is always its
  code, `2026-12-09-editor-live-code-block-design.md`.)
- Turn into adds **Toggle** and **Callout**. A toggle's summary is plain text by
  design (`details_summary` accepts text only), so Toggle is disabled for a block
  holding a wikilink, an image or a mark, which it could carry only lossily. A callout's marker line is dropped when it is turned
  into text; a marker-looking line that is not alone on its line is a plain
  quote and stays as written.
- The `/` list is grouped (Basic blocks, Lists, Blocks, Links) and adds
  **Page link**, which hands off to the `[[` list rather than inventing a second
  way to write a wikilink.
- The peek panel's **Edit** opens the document page, the one editing surface.
  `/edit` already redirects there; the unreferenced composer wrapper that
  still held a conflict link is removed.

Out of scope, recorded: comments inside a team document's editor (the review
API is document-scoped but its editor wiring is personal-workspace-only; making
it general is an authorization change), move-to-page (no block tree; copy-link
to block is now in scope, above), multi-block selection (deferred by the 2026-11-15
spec), row/column drag reorder, and the earlier deferred list (mentions (pages and dates since 2026-11-25), page
width, images, columns, embeds, real-time collaboration).

### Inline writing polish (2026-11-18)

The third edit-mode pass (`2026-11-18-inline-writing-polish-design.md`) added
three Notion inline habits that the earlier passes did not cover and did not
defer: `:shortcode` emoji completion, Clear formatting in the selection toolbar
(and `Mod-Shift-\`; `Mod-\` remains navigation), and Copy on the link card. They add one popup surface
(`.kh-emoji-menu`, the `[[` list's radius, border, elevation and selected row),
one toolbar button (`Tx`), and one link-card action (`Copy` → `Copied`). No
colour, radius or elevation token was added; an emoji is text and clearing
marks only removes them.

### Editor keys and caret (2026-11-19)

The third Notion-parity group (`2026-11-19-editor-keys-caret-design.md`)
changes where the caret goes and adds keys, but no surface:

- An editable document keeps 30vh of room under its column in the rendered
  editor, and a press there writes at the end. The Markdown source does not:
  a press below a textarea places no caret (`2026-11-18-editor-source-and-title-design.md`).
- On the document page, Tab at a bare caret in plain text stays in the editor.
  Escape then Tab leaves it. Selected text still tabs into the formatting
  toolbar.
- ArrowUp on the first line, or Backspace in an empty first line, returns to the
  title.
- `Mod-Enter` ticks a to-do.
- `Mod-Alt-4`…`8` make a to-do, bulleted list, numbered list, toggle or code
  block.
- Backspace at a top-level list's first item makes it a paragraph.
- A `/` after a space mid-line opens the `/` list, at that `/`, and the chosen
  block goes below the line.

The fourth (`2026-11-20-small-keys-design.md`) adds no surface either: `Mod-Enter`
opens and closes a toggle from its title, Shift-Tab in the first line and
ArrowUp from a divider that opens the document go to the title, a mid-line `/`
opens the list after marked text (and, amended 2026-12-24, a `/` alone on a
line in the formatting the line remembers), `/diagram` and `/date` join it, and a
heading's block menu gains "Copy link to heading".

The room below the text is a plain `padding-bottom` in `globals.css`. No
colour, radius, elevation or type token was added.

### Markdown source and the title's control (2026-11-18)

The source view is a code surface, not the page with its formatting removed
(`2026-11-18-editor-source-and-title-design.md`). It is the same inset fill and
monospace as a fenced block — `font-mono` 13/24, `border-strong`, `md` radius,
16/12 padding, 12rem minimum — and one `MARKDOWN_SOURCE_FIELD` is shared by the
inline editor and the composer. It is a field, so it takes `border-strong` where
a rendered code block takes the decorative `border`; the caret and border carry
focus, as the title field's do, so it stays in the focus-ring exception. The
header's source toggle is an icon action with the `FileCode2` glyph, the
pressed fill and a `Tooltip` carrying `⌘/`; it is no longer a wide text button.
**Entering source focuses the field and leaving returns to the editor** (2026-12-06);
`⌘/` is bound at the page as well as the editor, so it works even when a click
left focus on `<body>`. Source shows no rendered headings, so the reading
outline and the discussions panel are not drawn while it is open.

### Save status (2026-12-06)

The inline page's header keeps a small save dot in `AutosaveIndicator`: muted
when saved, primary while a save is pending or in flight, warning for recovered
changes and danger after a failure. A word appears only when it adds something —
`Saving…` after 300ms, its `Saved` confirmation for 2s, or the failure — and on
a phone the dot alone carries the state (the error's full sentence stays in the
page). A save after a failure or a recovered draft confirms with `Saved` even
when the retry is fast. The slot keeps its width, so a status never shifts the
header actions. Hovering the slot opens a `Tooltip` that says what
the dot means ("Saved. Changes are saved automatically as you type.", "Saving your
changes…", or a pointer to the page's message for a failure or recovery); it is a
hint only, the status region stays what assistive technology reads, and a phone,
with no hover, still relies on the dot and the message in the page (2026-12-08).

The title has no Rename control. A typed or frontmatter title is the title field
itself; a document whose title is its opening H1 is renamed by editing that
heading in the article. The header keeps actions that do something the text
cannot, rather than one that repeats a click.

### Block unit (2026-11-21)

`2026-11-21-block-unit-design.md` makes a list item one block for every input:
Escape selects it, a range runs through items and top-level blocks of one
sequence, the grip menu and drag act on the range, and the pointer anywhere on
a block's line shows its controls (§10, "Block controls and the `/` list"). A
chosen item and the items of a range take the chosen block's fill
(`kh-bg-selected`, `sm` radius). No colour, radius, elevation or motion token
was added.

### List commands and Turn into (2026-11-21)

`2026-11-21-list-commands-and-turn-into-design.md` lets `/` and `+` work in a
list item as on a line, and gives the selection toolbar one Turn into menu in
place of its heading, list and Toggle buttons (§10, "Block controls and the `/`
list" and "The selection toolbar and the link card"). The toolbar now acts on
block-unit blocks: a selection in a quote's paragraph turns the whole quote,
where the old buttons changed only the paragraph, and in a toggle body's
paragraph no entry is enabled; a selection in a list item turns that item,
inside a container or not. While the toolbar's menu is open the block and table controls step
aside. No colour, radius, elevation or motion token was added.

### Reader chrome (2026-11-25)

§8 "Images and tables in a document": a table scrolls sideways, and only sideways, in a column under 40rem, keeping
every word whole; wider it is whole as before. §6 page chrome: the title comes before the meta line; Read only is a
lock badge with a popover; the breadcrumb folds its middle levels into a `…` menu under 40rem; Share is an icon
button like its neighbours (2026-11-26 amendment); a source's tree loads as skeleton rows. No token was added
(`2026-11-25-reader-chrome-polish-design.md`).

### An empty note's ways to start (2026-12-22)

Import, template and Cancel are one list under the prompt: `ghost` buttons at `md`, each led by one 14px glyph standing
on the text's left edge. None is outlined or filled, because writing is the page's first action and these are the other
ways in. While they show, the editor keeps 4rem of height instead of 12rem, so they sit with the prompt. Start from a
template opens a menu, so choosing moves nothing on the page: the built-in templates, then the reader's own under
`Your templates`, then New template… (a dialog) and Remove template (a submenu, undone from the toast). No token was
added (`2026-12-22-import-markdown-into-new-note-design.md`).

### Image rows, the stepping viewer and the bottom sheet (2027-01-01)

§8 "Images and tables in a document" gained the row of two or three images and the viewer that steps through an
article, and §15 the sheet a phone opens for an image's actions (`2027-01-01-image-rows-and-viewer-design.md`). No token
was added.

### Image sizes, choosing images and deleting them (2027-01-01)

`2027-01-01-image-storage-design.md`. No token was added.

- **An inline image** in a page that is only read carries `width` and `height` of the stored file, so the text below it
  keeps its place while it loads, and `srcset` with `sizes`, so the browser takes the smallest copy that fits. The viewer
  loads the original, and only when it is opened. Its zoom starts from the original's width.
- **Images to choose from** are `ImageTiles`: a grid of native checkboxes, each the label of its tile and named by what
  the image shows and when it was uploaded. The thumbnail itself has an empty `alt`. A chosen tile has a primary border,
  the `kh-bg-selected` fill and its check, and in a list where the order matters its number. The grid is one Tab stop,
  since it can hold hundreds: arrow keys, Home and End go through it, and Space chooses.
- **Deleting for good** starts from a search the person asks for. Nothing is chosen in advance. A bar at the foot of the
  list stays in view with the number and size of what is chosen and the one `danger` button, and a `ConfirmDialog` repeats
  both. What was deleted, and what stayed after all, is said in a toast. A failure stays beside the button, and the focus
  goes to what is left.
