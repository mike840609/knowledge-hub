# Links in a toggle list's title

A toggle list's title (`<summary>`) is `text*` with no marks, and that one fact
turns Notion's link gestures into text loss: pasting a web address over a word
replaces the word, `Mod-k` does not open the link field, and a saved title can
hold neither a link nor an edge in the link index. The gap was recorded by the
read-only probe group against `main` `1a9c5e94` and is listed in
`2026-12-08-toggle-title-block-paste-design.md` ("Related gaps recorded"). This
spec closes it by allowing exactly one mark, the `link` mark, in a toggle list's
title, written as a raw `<a href="…">` inside `<summary>`.

The rest of the title rule does not move: the title is still one line of text;
bold, italic, inline code, images and `wiki_link` nodes stay out; a pasted
block whose first textblock holds a `wiki_link` still goes to the body. A plain
`<summary>Outer words</summary>` is still written exactly that way, and every
existing document whose summary holds no literal `<a>` reads back unchanged
(the one deliberate meaning change is recorded in decision 9).

## What goes wrong today

With `<details open>\n<summary>Outer words</summary>\n\nBody\n\n</details>`:

- Selecting `words` and pasting `https://example.com` leaves
  `<summary>Outer https://example.com</summary>`: the selection is replaced by
  the bare address, the word is gone and no link exists. The same paste in a
  paragraph, a table cell and a toggle heading's title writes
  `[words](https://example.com)` (a link mark) and keeps the words.
- `Mod-k` over `words` does not reach the editor's link field. The editor's
  handler declines because `linkAllowed` is false, so the event reaches the
  global palette, which opens instead.
- The Link button is disabled, and a saved title can carry no link for the
  reader or the link index.

The causes, in the code as it is:

- `src/components/knowledge/editor/details-node.ts`: `details_summary` is
  `content: 'text*', marks: ''`. Its writer is
  `escapeSummaryText(title.textContent)`, and its reader joins child values as
  text.
- `src/components/knowledge/editor/details-toggle.ts`:
  `escapeSummaryText` escapes only `&`, `<`, `>`.
- `src/shared/markdown/remark-html-subset.ts`: `SUMMARY` is
  `<summary>([^<>]*)</summary>`; a `<summary>` holding any tag is not a summary
  and the whole `<details>` stays text.
- `src/modules/knowledge/domain/document-links.ts`: `extractDocumentLinks`
  visits Markdown `link`/`linkReference` nodes and `[[…]]` in text nodes; an
  `<a>` inside a raw HTML `<summary>` is invisible to it.
- `src/components/knowledge/editor/paste-url.ts` (`urlPasteLinks`) and
  `selection-toolbar.ts` (`linkAllowed`) both ask the schema
  `allowsMarkType(link)`, which is false for the summary. `details-node.ts`'s
  paste plugin therefore takes the address as ordinary text and replaces the
  selection.

### Evidence

Unit reproduction through the rendered editor (temporary file, deleted before
commit), `npx vitest run --config vitest.config.ts
tests/unit/zz-temp-toggle-link-before.test.ts`, on `origin/main` `1a9c5e94`:

```text
PASTE MARKDOWN: "<details open>\n<summary>Outer https://example.com</summary>\n\nBody\n\n</details>\n"
MOD-K defaultPrevented: false activeElement: DIV Content
```

So the words are replaced, and the editor does not claim `Mod-k`.

Real app, this worktree at `origin/main` `1a9c5e94`, desktop 1100×800:

```text
KM_E2E_PORT=3241 KM_E2E_TEAMS_CLOSED_SERVER=false npx tsx \
  scripts/test/e2e.ts tests/e2e/zz-temp-link-before.spec.ts
```

The exported Markdown after the URL paste was
`<details open>\n<summary>Outer https://example.com</summary>\n\nBody\n\n</details>\n`;
pressing `ControlOrMeta+K` over `words` opened the palette titled "Search and
actions" with its combobox focused and no link field.

![`Outer words` with `words` selected, after pasting a URL: the title shows the bare address](../../images/toggle-title-link-paste/before-url-paste.png)

![`words` selected in a toggle list's title, `Mod-k` pressed: the global palette is open, no link field](../../images/toggle-title-link-paste/before-mod-k.png)

## Approaches

### A. Allow the `link` mark and write `<a href>` — recommended

`details_summary` becomes `content: 'text*', marks: 'link'`. The editor's writer
emits plain text escaped as today, and a link run as raw
`<a href="…">words</a>`. The reader's subset recognizes exactly that shape and
builds an ordinary Markdown link, drawn by the existing link component and URL
policy. The link extractor reads the same shape for relative `.md` links. The
existing link mark, link field, `Mod-k`, URL paste and link index machinery then
work without a second implementation.

GitHub already draws `<a>` inside `<summary>` as a link, so the document means
the same thing outside the Hub. The Markdown changes only for titles that hold a
link; every other title is byte-identical.

### B. Write `[words](url)` inside `<summary>` — rejected

GitHub shows the brackets literally: `<summary>` is raw HTML, not a Markdown
context. A writer would also have to escape literal `[x](y)` text, and the
reader and the link extractor would each need a second inline-Markdown parser
whose rules must agree with the real one. Raw `<a>` is one grammar with three
readers (page, editor, index), and it keeps GitHub's rendering.

### C. Keep the title text-only and preserve the words some other way — rejected

Pasting a URL could keep the words and put the link in the body, or append the
address as text. That fixes the text loss but gives no link in the title, which
is the Notion parity the gap is about: the reader cannot click it, the link
field still does not open, and the index still has no edge. The small fix would
need replacing once the real one lands.

### D. Make the title a paragraph or heading so it can hold marks — rejected

A toggle heading already does this, and it remains the choice when a title needs
bold, italic, code or `wiki_link` nodes. Changing a toggle list's title to a
heading or paragraph changes the Markdown shape of every toggle, changes how
GitHub draws it, and gives up the title's one-line plain-text rule (a paragraph
in `<summary>` is not a title). It is a larger change for less: the link mark is
the only mark this gap needs.

## Decisions

### 1. The Markdown shape

A title with a link is a `<summary>` whose inner content is text and `<a>`
elements:

```markdown
<details open>
<summary>Outer <a href="https://example.com">words</a> here</summary>

Body

</details>
```

It reads back as a toggle list whose title is the text `Outer `, the link
`words` (href `https://example.com`) and the text ` here`. The editor writes the
same shape when `words` is linked, whether the link came from the Link field,
`Mod-k` or a URL paste. GitHub draws the summary with a clickable `words`; the
rest of the line is text.

More examples:

| Title content | Written |
| --- | --- |
| text `Outer words` | `<summary>Outer words</summary>` (unchanged) |
| `Outer ` + link(`words`) + ` here` | `<summary>Outer <a href="https://example.com">words</a> here</summary>` |
| a link from the title's start | `<summary><a href="https://example.com">Outer</a> words</summary>` |
| two links | `<summary><a href="https://a.example">a</a> and <a href="https://b.example">b</a></summary>` |
| a relative document link | `<summary>See <a href="notes/other.md">notes</a></summary>` |
| text `a & b < c` | `<summary>a &amp; b &lt; c</summary>` |
| link text `a & b` | `<summary><a href="https://e.example/x?a=1&amp;b=2">a &amp; b</a></summary>` |
| text `[x](y)` | `<summary>[x](y)</summary>` (literal; not Markdown) |

The whole line stays one Markdown HTML block, as today. No blank lines are
introduced inside `<summary>`, so it is not mistaken for a toggle heading.

### 2. Schema: only `link`

```ts
const summary = $node('details_summary', () => ({
  content: 'text*',
  marks: 'link',
  defining: true,
  // parseDOM, parseMarkdown, toDOM, toMarkdown as below
}));
```

- `text*`: a title is one line of text; an image, a hard break and a
  `wiki_link` node still cannot live there.
- `marks: 'link'`: bold, italic, strike-through, inline code and every other
  mark are still stripped on input and refused by `allowedMarks`. A link is the
  only mark, so there is no question of nesting or of a mark surviving a save
  the reader cannot draw.
- `wiki_link` stays out of scope. A paste whose first textblock holds one still
  goes to the body whole (`pasteBlocksIntoTitle`, decision 6 of the block-paste
  spec); it does not become text in the title.
- An image pasted or dropped into a title is still its alt text (the existing
  `inlineLine` rule); it does not become a node.

The toggle heading (`details_heading`) already allows every inline mark through
its `heading`, and is untouched.

### 3. Writer: text escaped, links as a safe `<a href>`

Move the spelling of a summary to one helper shared with the reader and the
index (`src/shared/markdown/summary-html.ts`, new):
`escapeSummaryText`, `escapeSummaryHref`, `decodeSummaryText`,
`decodeSummaryHref`, `summaryHrefAllowed`, `summaryInner` (the strict inner
extraction) and `summarySegments` (text/link tokenizing). The Markdown writer in
`details-node.ts` walks the summary's children:

- A text node with no link mark: `escapeSummaryText(text)` — `&` → `&amp;`,
  `<` → `&lt;`, `>` → `&gt;`; nothing else. This is today's rule.
- A run of text nodes carrying an equal `link` mark: one
  `<a href="ESCAPED_HREF">ESCAPED_TEXT</a>`. Consecutive text nodes with the
  same mark are grouped, so a run never becomes two adjacent anchors.
  `escapeSummaryHref` escapes `&` → `&amp;`, `"` → `&quot;`, `<` → `&lt;`,
  `>` → `&gt;`; the raw attribute therefore never contains a character the
  reader's href class (`[^"<>]*`) forbids. One helper does both the escape and
  the decode, so the writer and the reader cannot disagree.
- The href is taken exactly as the mark holds it — not trimmed, not
  lower-cased; if it fails `summaryHrefAllowed` (decision 4: empty,
  surrounding whitespace, an upper-case scheme and the rest), the run is written
  as its escaped text only — no anchor, and no hostile attribute in the saved
  Markdown. This branch is a last line: decision 6 normalizes every link mark
  in a title as it arrives, so the editor never holds one the writer would
  drop, and what it shows is what is saved.
- Only `href` is written. The link mark's optional `title` is not part of the
  summary shape; it is dropped **as the mark enters a title** (the same
  normalization, decision 6), not silently at save. So a pasted Markdown
  `[t](u "x")` shows and saves as `<a href="u">t</a>`, and two adjacent runs with
  one href and different titles are one mark, one anchor, byte-stable from the
  first save.
- No other markup is emitted for a mark: a bold or code mark cannot be present
  (the schema does not allow it), and a `wiki_link` cannot be present (it is a
  node, not text).

The two writers in `details-node.ts` — the `details` node's title branch and the
defensive `details_summary.toMarkdown` — call the same helper, so the two cannot
drift.

Existing `<summary>text</summary>` is written byte-identically: an escaped text
run concatenated with nothing else is the same string as
`escapeSummaryText(textContent)`.

### 3a. Reader: the strict summary grammar

`remark-html-subset.ts` replaces `SUMMARY` with a strict **linear scanner**, not
one nested quantified regex:

```ts
// The shell is case-insensitive, as DETAILS_OPEN/SUMMARY_ALONE already are
// (<DETAILS>\n<SUMMARY>More</SUMMARY> is a toggle here and must stay one).
const SUMMARY_SHELL = /^<summary>([\s\S]*)<\/summary>$/i;
// One token, tried where the scanner stands: an exact anchor, or a run of text.
// The inner anchor grammar is exact: lower-case a/href, double quotes.
const SUMMARY_LINK_AT = /<a href="([^"<>]*)">([^<>]+)<\/a>/y; // sticky: tried at the scanner's index
// Two decoders, because text and href hold different entities:
const TEXT_ENTITY = /&(amp|lt|gt);/g;       // decodeSummaryText: text and link text
const HREF_ENTITY = /&(amp|lt|gt|quot);/g;  // decodeSummaryHref: the href only

// Scans left to right; at each index either an exact <a href="…">text</a> is
// consumed, or a run up to the next `<`/`>`; any other `<`/`>` fails the whole
// summary. Each link segment records its offset in `inner` for the index's
// line arithmetic. Linear in the summary's length, with no backtracking.
function summarySegments(inner: string): SummarySegment[] | null;
```

A `&quot;` in **text** is not decoded: the writer never writes it there (text
escapes only `&<>`), so it is the six characters `&quot;` as the author wrote
them, as on `main`.

`SUMMARY` for `DETAILS_OPEN`/`SUMMARY_ALONE` is the shell plus that validation:
the regex finds the outer `<summary>…</summary>`, then `summarySegments`
decides whether the inner is ours. The shell, `DETAILS_OPEN` and
`SUMMARY_ALONE` keep `/i`; only the inner `<a href="…">` grammar is exact. The
scanner is the only place the inner grammar exists; a regex such as
`(?:text|<a…>)*` would backtrack catastrophically on a long unterminated
summary, which is a document anyone can save.

- The outer tag is matched case-insensitively (`<SUMMARY>`), as today. The
  inner anchor is written exactly: `<a href="…">`, lower case `a` and `href`,
  double quotes. `<A HREF="…">`, `<a href='…'>`, and a single-quoted value are
  not the inner shape and leave the summary unrecognized.
- `href` is the only attribute. `class`, `target`, `rel`, `style`, `onclick`,
  any event handler, or a second attribute makes the summary unrecognized, as
  today: nothing from the author is emitted as markup. (What the reader does
  with the rest of the `<details>` depends on placement; see the placement rule
  below.)
- The link text is non-empty and holds no `<` or `>`. Any other tag inside the
  summary (`<b>`, `<strong>`, `<img>`, a nested `<summary>`) fails the grammar
  and leaves the summary unrecognized, exactly as "whose summary holds a tag"
  does today. Markdown (`[x](y)`, `**x**`) is not parsed inside the raw HTML
  block and stays literal text.
- Text and href decode their entities once: `&amp;`, `&lt;`, `&gt;` in text;
  those plus `&quot;` in href. The writer emits exactly those.
- In an href's **raw** attribute value, `&` is allowed only as one of those four
  entities. A raw `&` is not a fifth spelling: `jav&#x61;script:` is not an
  anchor (it is structurally invalid), so it cannot reach the renderer as a
  relative-looking string. A hand-written query string must write `&amp;`, as
  the writer does.
- `summaryInner(html)` returns `{ inner, index }` for (a) a whole-line summary
  and (b) a summary embedded in a `<details …><summary>…</summary>` opening
  line, where `index` is the inner content's offset in `html`.
  `summarySegments(inner)` tokenizes it into text and link segments, or returns
  null when the scanner meets any other tag or a bare `<`/`>`. Each link
  segment is `{ kind: 'link', href, text, offset }`, where `offset` is the
  segment's start in `inner` (never `indexOf(text)`: two identical anchors are
  common and the second would get the first's line). The reader's `summary(...)`
  builds mdast children from the segments:
  a `text` node per text segment and a `link` node (`{ type: 'link', url,
  children: [{ type: 'text', value }] }`) per link segment whose href passes
  `summaryHrefAllowed`; a segment whose href fails is a `text` node with the
  same value. The link node carries the html block's `position` (`html.start` +
  `index + segment.offset`, newlines counted to that point), so the link index
  reads it as it reads any Markdown link (decision 5). The offset is measured in
  the html node's `value`, not in the trimmed string the reader tokenizes (the
  trim's lead is added back). Inside a list item or a block quote, mdast's
  `value` has the container's markers and indentation stripped, so the column
  and the absolute `offset` are approximate there; only `line` is stored by the
  index, and a summary is one line, so the stored line is exact. React Markdown then
  draws the link through the existing `a` → `MarkdownAnchor` component, with the
  same classes, `target="_blank"`, `rel="noreferrer noopener"` and document
  resolution as any Markdown link (decision 4).
- The reader's existing trim and "Details" fallback stay: the inner content is
  trimmed before tokenizing, and a summary whose segments are only whitespace
  (no link) reads as "Details". The editor's parse keeps the text untrimmed, as
  today.

**Placement decides what an unrecognized summary does.** The reader has two
placements, and they fail differently today:

- **Opening-line form** (`<details>\n<summary><b>x</b></summary>` in one HTML
  block): `DETAILS_OPEN` no longer matches, so the whole `<details>` is literal
  text. This is the existing "whose summary holds a tag" case. It stays.
- **Block form** (`<details>`, a blank line, the summary block, a blank line,
  body): `<details>` still opens; the summary block is not recognized as a
  summary, so the page draws a toggle titled "Details" with the raw
  `<summary>…</summary>` line in its body, as it does today. This fallback is
  untouched; a hostile or hand-written summary in the block form must not start
  degrading the toggle.

A link whose href is structurally valid but fails the URL policy keeps the
summary recognized: its text is drawn as text, with no anchor. This keeps the
toggle and its words rather than degrading the whole document to literal HTML.
A structurally invalid anchor is still "not a summary", with the placement rule
above.

### 3b. Editor parse

The summary's `parseMarkdown` runner hands its children back to the parser,
each one first made something a `text*` title with the `link` mark can hold:

```ts
runner: (state, node, type) => {
  state.openNode(type).next(summaryMarkdownChildren(node.children)).closeNode();
}
// summaryMarkdownChildren: a `text` child as it is; a `link` child is left a
// LINK NODE, with its `url` and exactly one text child (its words), so the link
// mark's own parseMarkdown runner opens and closes the mark around those words
// — never flattened to text; a `break` child (Milkdown's `remarkLineBreak` makes
// one of a summary written over several lines) dropped at either end and a space
// inside, as `summaryFromInline` writes a line break; any other child (a
// `wikiLink`, say) as a `text` node holding the text it was written as — a
// `wikiLink`'s `value` is its `[[…]]` exactly. A child with no words is dropped
// (no empty text node).
```

A summary written over several lines (`<summary>\nOuter <a href="…">words</a>\n</summary>`
in a hand-written document) therefore opens as the one-line title
`Outer words` with its link, instead of a `text*` title refusing the break and
the whole title being dropped; it is saved in the one-line spelling. A newline
inside an anchor's own text is made a space by the subset when it builds the
link's text child, before Milkdown's line-break rule could put a `break`
inside the link; one character for one, so positions and the indexed line
hold.

This is the toggle heading's runner shape, and it is the correct one because
Milkdown's `ParserState.addText` takes **one** argument (`addText(text:
string)`); marks come from `openMark`/`closeMark`, not from a second argument.
Passing a marks array to `addText` would be a TypeScript error and, at runtime,
would silently write the words without the mark. `state.next(...)` runs each
returned child's own `parseMarkdown` runner: the commonmark `text` node's
`addText(value)`, and — because `summaryMarkdownChildren` leaves the `link`
child a link node — the `link` mark's runner, which does
`openMark(link, { href }).next(children).closeMark(link)`. The result is text
with the link mark on exactly the link's words. Flattening the link child to
its words would lose the mark; that is the one thing the helper must not do.

No manual mark construction is added, so a change to the link mark's own
parser is picked up here automatically.

**`[[x]]` in a toggle list's title is text, in the editor too.** The editor
runs `remarkDetailsSubset` before its wikilink plugin (`remarkWikiLinks`), so
by the time the wikilink plugin walks the tree a toggle list's title is already
a `khElement` summary holding text nodes. Left alone, the walk turned
`See [[Other]] here` into `text`, `wikiLink`, `text`; the runner then built a
`wiki_link` node inside the `text*` title, ProseMirror refused it, and
Milkdown's `closeNode` swallowed the error and **dropped the whole title**: the
document opened with an empty title and the next save wrote
`<summary></summary>`. Two guards close it, each sufficient on its own:

1. `replaceWikiLinks` (`replace-wiki-links.ts`, shared by the editor's
   `remarkWikiLinks`, the reader's `remarkKnowledgeLinks` and the review
   anchor) does not descend into a summary the subset marked as a toggle
   list's (`TOGGLE_LIST_SUMMARY`), exactly as it does not descend into
   `link`, `code` or `html`. The marker is an mdast **`data` flag** on the
   element (`node.data`), not an `hProperties` key: `hProperties` is what
   `mdast-util-to-hast` turns into DOM attributes, so an `hProperties` marker
   would render as an author-visible attribute on `<summary>`. This mirrors the
   extractor (decision 5): `[[x]]`
   in a toggle list's title is text, shown literally by the reader (where
   `remarkKnowledgeLinks` runs while the summary is still a raw `html` node),
   and no edge. A toggle heading's summary is not marked, so its heading's
   `[[x]]` stays a `wiki_link` and an edge.
2. The runner above writes any child that is not text or a link as its
   written text, so a plugin that later adds a node there costs nothing but
   the node, never the title. A failure inside the title is therefore never
   silent loss.

`[[x]]` and `[[x|y]]` in a title open and save byte for byte, alone or beside a
title link and a body wikilink. The extractor's rule table
(`tests/fixtures/link-markdown.ts`) carries three cases for this — a relative
`.md` link in a title; `[[x]]` in a title, no edge and the text kept; a title
link plus a title `[[x]]` beside a body `[[x]]` — so `editor-wikilinks.test.ts`
and `zz-wikilinks-composer.spec.ts` hold the editor to them (the CLAUDE.md
wikilink invariant).

**A title the editor cannot write back is not taken as a title.** In the
editor (`editing`), the subset recognizes a summary only when every anchor's
decoded href passes `summaryHrefAllowed`. A strict-shape anchor with a refused
href (`tel:`, `javascript:`, a space-led or upper-case address) would otherwise
become a toggle whose title holds the words without the link, and any
unrelated save would rewrite the author's `<a href>` as plain text. Left
unrecognized it is exactly what it was before this change: the opening-line
form stays one raw `html` node written back byte for byte; the block form keeps
`main`'s fallback (an empty title, the raw `<summary>` line in the body). The
reader still recognizes it and shows the words as text (decision 4, §9).

The round-trip test for this form: open
`<details open>\n<summary>Outer <a href="https://example.com">words</a> here</summary>\n\nBody\n\n</details>`,
assert the link mark is on `words` only and `href` is the address, save, and
reopen to the same Markdown.

`parseDOM` needs no rule of its own: the `link` mark's existing `a[href]`
parser applies because the summary now allows the mark, so clipboard HTML
`<summary>Outer <a href="…">words</a></summary>` becomes the link mark too.
Other marks in pasted HTML are stripped by `marks: 'link'`; a link whose href
the title cannot write loses its mark (the words stay), and a link's `title`
attribute is dropped, by decision 6's entry normalizer in the same step.

The Markdown writer (decision 3) is the inverse, so a saved document reopens
with the same title. A round-trip test asserts this for text, link runs at
either end, escaped text, and two links.

### 4. URL policy

`summaryHrefAllowed(href)` checks the **decoded** href (what the reader will
hand the renderer) **exactly as it is held**. It is the one policy, implemented
once in `summary-html.ts`, and every party asks it with the same string: the
reader (`summary()`), the writer (decision 3), the link field and the URL paste
(decision 6), the title fitters and the entry normalizer (`summaryAllowedMarks`,
`normalizeSummaryLinks`), and `canTurnInto`. The policy itself never trims or
lower-cases; a caller may normalize first (`fieldHref`, `pastedUrl`) and then
asks it about the value it will store. Once asked, that same string is what is
written and rendered, so no party can accept a value another refuses. The rule,
in order:

1. **Empty** — refused.
2. **Surrounding whitespace** — refused when `href !== href.trim()`: U+0020,
   a tab, a newline and every other whitespace JavaScript's `trim` removes
   (U+00A0, U+FEFF, U+2028, …) at either end. Not normalized: a leading space
   is not a scheme check's business, and trimming in some places but not
   others is how the reader drew `href=""` for ` https://e.example` while the
   editor showed a link and rewrote the Markdown on save.
3. **A C0 control character, DEL (U+007F) or a backslash anywhere** —
   refused. A tab or newline inside the scheme is how `java\nscript:` is
   hidden (the URL parser removes them); a backslash is a URL-confusion form
   (`http:\\host`, `/\host`).
4. **A protocol-relative `//host`** — refused.
5. **The scheme, by the first colon.** If a `:` occurs and comes before every
   `/`, `?` and `#`, everything before it is the scheme, and it must be
   exactly `http`, `https` or `mailto`, **in lower case**. `HTTPS://x` and
   `MAILTO:x` are refused rather than folded, because the reader's
   `isExternalHref` (`markdown-base.tsx`) is case-sensitive: an upper-case
   scheme would render without `target`, `rel` and the external icon. This is
   the WHATWG "first colon" reading made stricter on purpose: `java script:x`
   or `ja&vascript:x` has no valid WHATWG scheme (it would be a relative path),
   but here it has one, and it is refused.
6. Otherwise the href is relative — `/path`, `./x`, `../x`, `notes/other.md`,
   `notes/my file.md`, `#heading`, `?query`, `a/b:c` — and allowed.

- **Allowed schemes** are the intersection of what react-markdown keeps
  (`safeProtocol` also keeps `irc:`, `ircs:` and `xmpp:`) and what the editor's
  own link mark can draw (`sanitizeLinkHref` keeps `http(s)`, `mailto:`,
  `tel:`, `ftp:`). A protocol outside the intersection would render
  differently in the editor and the reader, so it is not offered in a summary.
  Every other scheme (`javascript:`, `data:`, `vbscript:`, `blob:`, `file:`,
  `tel:`, `ftp:`, `irc:`, `xmpp:`, …) is refused.
- An entity decoded once is not decoded again. `&amp;#x6a;avascript:x`
  decodes to `&#x6a;avascript:x`, whose `#` precedes its colon: it is the
  relative path `&` with a fragment, allowed, and written to the page as that
  literal string (`href="&amp;#x6a;avascript:x"` in the HTML). It never becomes
  a scheme. A raw `&#x6a;` is not a writer entity and is structurally invalid
  (below).
- The decoded value may contain `"`, `<` and `>`; the raw attribute may not.
  `escapeSummaryHref` writes them as `&quot;`, `&lt;`, `&gt;`, and the reader
  decodes them before this check. A path like `notes/a<b.md` therefore
  round-trips: `<a href="notes/a&lt;b.md">…</a>` is written, read back as
  `notes/a<b.md`, and allowed. This is the smaller rule: the attribute class
  stays `[^"<>]*`, and the policy does not have to reject characters a relative
  path can legitimately contain.
- A raw `&` in the attribute is not decoded by the grammar; it is allowed only
  as `&amp;`, `&lt;`, `&gt;` or `&quot;` (decision 3a), so an entity trick such
  as `jav&#x61;script:` never becomes a relative-looking string in the first
  place. It is structurally invalid, and the placement rule decides whether the
  block is text or a "Details" toggle.
- `tel:`/`ftp:` are representable in the editor's mark but the reader's
  renderer strips them; `irc:`/`xmpp:` are the reverse. A summary excludes both
  pairs (the intersection above) rather than writing a link one side cannot
  draw. Recorded as a limitation.
- The rendered external link is `target="_blank"` with
  `rel="noreferrer noopener"` and the external icon, exactly as `MarkdownLink`
  does; a relative `.md` link resolves and renders through `DocumentLink` with
  its existing unresolved/ambiguous handling; `#heading` is the page's own
  anchor.
- No inline event handler is ever parsed: the grammar admits only `href`, and
  the reader constructs the element itself. The CSP remains the second line,
  not the justification.
- The link is a real mdast `link`, so react-markdown's `defaultUrlTransform`
  also runs on the final URL, exactly as for an ordinary Markdown link. That is
  a second line under the policy above, not the first: the grammar and
  `summaryHrefAllowed` already rejected the dangerous values.

Hostile cases to pin in the reader test: `<a href="javascript:alert(1)">`,
`<a href="data:text/html,x">`, `<a href="//evil.example/x">`,
`<a href="https://e.example" onclick="x()">`, `<a HREF="https://e.example">`,
`<a href='https://e.example'>`, `<a href="jav&#x61;script:alert(1)">`,
`<a href="https://e.example">` with an empty text, `<a>` with a child tag, and
a nested `<summary>`. The scheme cases (`javascript:`, `data:`,
`//evil.example`) keep the summary and render the words as text; the
structurally invalid shapes follow the placement rule and leave the block as
text or as a "Details" toggle, as they do today.

The policy's own hostile cases go through the whole reader too (subset, anchor
component, react-markdown's URL transform, to the page), in both placements,
asserting the toggle is kept, the words are text and the page has no `href`: a
leading space, a trailing space, a space before `javascript:`, an upper-case and
a mixed-case scheme, `JaVaScRiPt:`, a tab and a newline inside the scheme, a
leading U+0001, `vbscript:`, `/\evil`, `https:\\evil`, `java script:` and
`tel:`. The entity-encoded forms are pinned as well: a raw `&#x6a;…` or
`&colon;` is no anchor (literal text, opening-line form), and the once-encoded
`&amp;#x6a;avascript:…` / `jav&amp;#x61;script:…` reach the page only as the
literal relative strings above, never as a scheme. These live in
`tests/unit/markdown-renderer-html-subset.test.tsx`, where CLAUDE.md puts the
reader's hostile cases; the policy's unit table is `tests/unit/summary-html.test.ts`.

### 5. Link index

`extractDocumentLinks` uses **the reader's own recognizer** rather than a
second structural walk. The reader's plugin order is
(`markdown-base.tsx`, `markdown-renderer.tsx`): `remarkGfm`,
`remarkBlockLinks`, `remarkReviewPaths`, `remarkHeadingIds`,
`remarkKnowledgeLinks`, `remarkKnownHtml`, then the renderer's
`remarkCallouts`, `remarkHtmlSubset`. The extractor keeps the three that decide
which summaries exist, in that same relative order: after
`parseMarkdown(markdown)` (which is `remark-parse` + `remarkGfm`) it runs
`remarkBlockLinks()`, then `remarkKnownHtml()`, then `remarkHtmlSubset()`.
`remarkBlockLinks` removes block-id marker comments, which can sit between
`<details>` and its summary; `remarkKnownHtml` removes the remaining comments
(and draws `<br>`), and a comment in that gap changes the sibling list the
pairing sees. The page plugins left out change no `html` sibling the pairing
reads: `remarkReviewPaths` and `remarkHeadingIds` annotate nodes,
`remarkCallouts` rewrites a blockquote it recognizes (the pairing inside it is
the same either way), and `remarkKnowledgeLinks` turns `[[x]]` in **text**
nodes into links — which `collect` does for itself. Because
`remarkKnowledgeLinks` runs in the reader **before** the subset, a toggle
list's title is still one raw `html` node when it runs, so `[[x]]` in a title
is literal on the page; that is why the extractor must not read it either
(below). The order is pinned by a test with a comment between the opening and
the summary. After the three, exactly the summaries the
page draws exist as `khElement` nodes, including the pairing rules (a bare
`<summary>` not inside `<details>`, or a `<details>` never closed, is still
text on the page and is still nothing here). The subset's `summary()` builds
each anchor as an mdast `link` node and attaches the html block's `position`:
`html.start` plus `index + segment.offset` (the `summaryInner` index and the
segment's own offset inside the inner content, never `indexOf(text)`), with the
newlines counted to that point. An opening line and its summary are one html
node, so the line arithmetic starts from the block's start line. The ordinary
`visit(tree, "link")` → `addPathLink` path then reads summary anchors with the
right backlink line. `toString(node)` is the link's text, so `display` is
correct too.

One guard follows from the same parity rule: the wiki walk must not read
`[[x]]` in a toggle list's summary's **text**, because the page shows that text
literally (it is raw HTML, not Markdown). The subset marks a summary whose
children are text/link (no heading) — the toggle list's — and `walk` stops
there, exactly as it stops at a `link`. A toggle heading's summary holds the
heading as a child, and its text is real Markdown, so a `[[x]]` in a toggle
heading's title stays an edge as it is today.

Then, for each `link` the subset made (and each ordinary Markdown link):

- `parseDocumentHref(href)` decides whether it is a link to another document.
  A relative `.md`/`.markdown` href becomes a `PATH` link with the decoded
  target, fragment and the anchor's text as `display`;
- an external `http(s)` (or any other scheme) href is **not** a graph edge and
  is skipped;
- the existing limits (`MAX_LINK_TARGET_LENGTH`, display truncation,
  `MAX_LINKS_PER_DOCUMENT`) apply unchanged.

A `[[wikilink]]` written in a summary is text in the rendered page and stays
text here; the walk does not invent an edge for it.

**`LINK_EXTRACTOR_VERSION` changes from 1 to 2, and the reindex is part of the
deploy.** The runbook is `docs/operations/document-link-index-rollout.md`.
Backlinks and the graph read only *valid* index rows, and a row extracted by
version 1 is no longer valid. As that runbook's "What users see before it has
run" says, until the repair script has run every document counts as stale, and
the UI says "Link index is updating (N documents)" instead of showing a list
that looks like a fact; outgoing links and the table of contents do not depend
on the index and keep working. Because the bump makes **every** document stale,
not only those with a title link, `npm run db:reindex-document-links` is run in
the same release window as the deploy, not as a later cleanup (locally,
`make db-reindex-links` is the same script after starting the dev database).
The runbook's "When the extraction rules change" section is amended to say so,
naming version 2. The script is idempotent and resumable and writes the new
version for every current revision.

### 6. `Mod-k`, the Link button, the URL paste and the field's validation

The schema change turns the existing gestures on. Both `linkAllowed`
(`selection-toolbar.ts`) and `urlPasteLinks` (`paste-url.ts`) ask
`node.type.allowsMarkType(link)`, which is now true for `details_summary`.

- `Mod-k` over a selection in a title opens the link field, as in a paragraph;
  the palette's listener yields to the handled event.
- The Link button is enabled, adds a link, and edits or removes one, through
  `toggleLinkCommand` and the existing field. One transaction, one undo; the
  card and "Open link" behave as for any link.
- A URL pasted over selected words links the words and keeps them. At a caret,
  the URL is pasted as a link to itself, in the title. Both are the existing
  `pasteUrlOverSelection` path: the toggle plugin already declines a lone
  address when `urlPasteLinks` is true, so the two agree by construction. When
  a title is in the selection, the address is stored through
  `summaryPastedHref`: kept exactly as pasted when the policy allows it, else
  the form the browser would fetch (`new URL(text).href`: `HTTPS://E.EXAMPLE`
  → `https://e.example/`, `https://e/a\b` → `https://e/a/b`) when that form is
  allowed, else the paste is left to the ordinary text path. `pastedUrl` has
  already trimmed the clipboard text.
- Over a selection that starts in the title and reaches into the body, the lone
  address is the link paste's, as the block-paste spec's decision 10 records:
  the selection's text that may carry a link is linked, no block is added, and
  the toggle stays. It is not the crossing-replacement path.
- One undo restores the words with no link; one redo reapplies the link. The
  URL paste and the link field are each a single transaction, and the toggle
  plugin's `appendTransaction` adds nothing to a paste with no `uiEvent`
  meta.

**The field refuses an address the title cannot write.** A link mark can hold
`tel:`, `ftp:`, `irc:` or a backslash address; the summary writer drops such a
link (decision 3), so saving it in a title would silently lose the link. The
field therefore validates the address it is about to save:

- `saveLink` computes `href` as today, then asks `summaryHrefAllowed(href)`
  when **any** textblock the selection touches is a `details_summary`. The
  field is only reachable over a selection: `Mod-k` requires one, and the link
  card's Edit opens the field over the link's expanded range (a caret is turned
  into that range before the field opens), so there is no bare-caret route to
  guard. If it fails, the field does not
  dispatch; it marks the input `aria-invalid="true"` (which `fieldClasses()`
  draws as the `danger` border, per the design contract's "a field has a name,
  and one way to be wrong"), shows a short message under it ("This address
  can't be written as a link in a toggle title") set in `text-caption` and the
  danger text colour `text-kh-danger`, with `role="alert"` and referenced by the
  input's `aria-describedby` while it shows, and keeps focus in the field. This
  is the contract's Feedback rule (a failure stays next to the field that
  produced it, never a toast); no token is added. `updateLinkActions` also
  disables Save for that state, so the state is visible before the press. The
  field's address is `fieldHref(input)` (trimmed, a scheme added to a bare
  domain), the same string the link is saved with, so the check and the save
  ask the policy about one value.
- A selection that mixes title and body is refused for the same reason: the
  body could take a `tel:` link but the title could not, and a half-written link
  is the silent loss this check exists to prevent. The user can link the body
  alone.
- Removing an existing link, or opening the card, is never blocked.
- The URL paste is held to the policy through `summaryPastedHref` (above).

**Every other way a link reaches a title is normalized where it enters.** The
field and the URL paste are not the only doors: clipboard HTML parses through
the link mark's `a[href]` rule, a Markdown paste such as `[x](tel:1)` goes
through `inlineLine`/`pasteBlocksIntoTitle`, a drag-and-drop inserts a slice,
and a command can add a mark. Without a check at entry the editor would show a
link and the save would silently write plain text. So:

- The title fitters (`inlineLine`, `pasteBlocksIntoTitle`'s inline path,
  `marksAs`, `summaryFromInline`) filter marks through `summaryAllowedMarks`,
  which keeps a link only when `summaryLinkMark` does: the href passes the
  policy, and the mark's `title` is dropped.
- The details plugin's `appendTransaction` runs `normalizeSummaryLinks` after
  every document change that is not an undo or redo: every link mark in every
  toggle list's title is passed through `summaryLinkMark` — removed when its
  href fails (the words stay), rebuilt without `title` when it has one. This
  is the single after-the-fact door for clipboard HTML, drops and commands.
  `appendAfterChange` must not keep its current early return when no paste
  happened: after `restoreToggleHeadingTitles` and `loosenItemsHoldingToggles`,
  run the normalizer on `newState.doc` in the same appended transaction, and
  return that transaction when it changed anything. A command
  or key that adds or keeps a mark in a title is then normalized too, without a
  second change or an extra undo step. A test dispatches a command that puts an
  unrepresentable link (or a `title`-bearing mark) in a title and asserts the
  appended transaction removes/normalizes it. Undo and redo are skipped because
  every state the history returns to was already normalized.
- Consequently no title ever holds an unrepresentable link, the writer's
  text-only branch (decision 3) is a last line rather than a behaviour users
  meet, and what the editor shows is what is saved. A title link's `title`
  attribute is not supported (out of scope, recorded below), and it is dropped
  where it enters rather than at save.
- `canTurnInto`'s `toggle` branch applies the same rule to every link mark on
  the paragraph/heading being converted: any href that fails
  `summaryHrefAllowed` refuses the turn. The block menu's entry is disabled
  (`turnEntry`), the block search omits it by the same predicate, and
  `Mod-Alt-7`'s `turnCurrentInto` still returns true and claims
  the key but does not apply the conversion (it must claim the key even when
  the block cannot turn, or Milkdown's own list command runs), so "Turn into a
  toggle" never drops a link it cannot write and no raw Markdown appears in its
  place. A `tel:` link therefore refuses the conversion; the paragraph keeps it
  until the link is changed or removed.

### 7. Summary interaction: click, focus, keyboard

The summary is a native disclosure whose words edit the title. Adding a link
must not take either behaviour away.

**Reader (rendered Markdown, not contentEditable):**

- The link is a real `<a>` in the summary: it is in the tab order after the
  summary, has the existing link styling and `kh-focus-ring`, and `Enter` on it
  follows it. A screen reader announces it as a link.
- `Enter` or `Space` on the summary itself toggles the disclosure, as today;
  clicking the summary's text outside the link toggles it.
- Clicking the link follows it and does not toggle the disclosure. Browsers
  already exempt an interactive descendant from the summary's activation; if
  one is observed to toggle as well, `stopPropagation` is not the lever (the
  summary's activation is its own default, not a listener). The handler must
  call `preventDefault()` for an anchor target and perform the link's own
  navigation itself: `window.open(target, "_blank", "noopener,noreferrer")` for
  the external links that already open in a new tab, and `location.assign`
  (or the router) for a relative `.md` link. The e2e test pins the browser's
  actual behaviour: open a disclosure, click its title link, assert the
  document opened and the disclosure's open state is unchanged.
- `target="_blank"` links open a new tab, so following one does not take the
  reader's page away; a relative `.md` link navigates in the app.

**Editor (contentEditable):**

- The title's link is text with the link mark, not a focusable anchor. A plain
  click on it edits the title, exactly as clicking any word there does; it does
  not navigate and does not toggle.
- `Mod-click` (`Meta`/`Ctrl`) on it follows it through the existing
  `followLinkOnModifierClick` → `storedLinkTarget` path, which already refuses
  `javascript:` and unresolved document links. This is the editor's rule for
  every link, not a new one.
- `Enter` in the title still opens the body (the toggle plugin's
  `handleKeyDown`); it does not follow a link. `Space` types a space.
- The chevron still toggles: the plugin's `mousedown` only toggles when the
  press is within the first 20px of the summary **and is not on an `<a>`**.
  The link mark renders an `<a>` in the editor, and a link can start at the
  title's very first character, inside that 20px strip; the link must be
  clickable/editable there, so the chevron rule yields to an anchor target.
  Everywhere else the first 20px is the chevron's.
- The link card appears at a caret inside the link, as it does in a paragraph;
  the summary keeps its own `kh-focus-ring`.

### 8. Every path that makes or reads a summary keeps the link

The audit of `summary.textContent`, `details_summary.create` and summary
construction:

| Path | Today | Decision |
| --- | --- | --- |
| `details-node.ts`, `details.toMarkdown` title branch | `escapeSummaryText(textContent)` | Serialize children: text escaped, link runs as `<a>` (decision 3). |
| `details-node.ts`, `details_summary.toMarkdown` | same | Same helper; kept for direct serialization. |
| `details-node.ts`, summary `parseMarkdown` | joins child values as text | `state.openNode(type).next(summaryMarkdownChildren(node.children)).closeNode()`: a link child stays a **link node** so its own runner adds the mark, and any other child is its written text (decision 3b). |
| `remark-html-subset.ts`, editor (`editing`) recognition | n/a | A summary whose anchor fails the policy is not a title in the editor: raw HTML kept byte for byte (decision 3b, §9). |
| `replace-wiki-links.ts`, `replaceWikiLinks` | descends into every parent but `link`, code, `html`, images | Also leaves a toggle list's summary (`TOGGLE_LIST_SUMMARY`) alone, so `[[x]]` in a title stays text in the editor, as in the reader and the index (decision 3b). |
| `details-node.ts`, summary `parseDOM` | mark not allowed, so `<a>` dropped | Parses through the link mark now; other marks still stripped. No code change here; an unrepresentable href or a `title` is normalized by the entry normalizer (next row). |
| `details-node.ts`, `appendTransaction` (`appendAfterChange`) | restores toggle heading titles, loosens items | Also `normalizeSummaryLinks` after **every** non-history change, not only a paste: the early return when no paste is removed, and the normalizer runs after the restore/loosen in the same appended transaction (decision 6). |
| `details-node.ts`, summary `mousedown` (chevron) | toggles on any press in the first 20px | Skip the chevron when the target is an `<a>`, so a link at the title's start is clickable (decision 7). |
| `details-node.ts`, `cutNestedToggleTitle` | `paragraph.create(null, title.content)` | Already preserves the mark; no change. |
| `details-node.ts`, `pasteBlocksIntoTitle` / `inlineLine` | `allowedMarks` drops the link | The same filter now keeps it; the `wiki_link`→body branch is unchanged. This also fixes a Markdown `[words](url)` pasted into a title. |
| `details-node.ts`, `pasteAcrossToggleTitle` prefix | `textBetween` for a summary, dropping marks | Use `title.content.cut(0, parentOffset)` filtered to the paragraph's allowed marks, so a prefix link survives as a paragraph. |
| `details-node.ts`, `restoreToggleHeadingTitles` | `title.textContent` into the heading | Use the summary's inline content filtered to the heading's allowed marks, so a link in the restored heading survives. |
| `details-toggle.ts`, `dissolveDetails` | `paragraph.create(null, text(summary.textContent))` | `paragraph.create(null, summary.content)`; a paragraph allows links. The caret rules are below. |
| `details-toggle.ts`, `convertBlockToDetails` | `insertDetailsSkeleton(..., parent.textContent)` | Refuse unless `canTurnInto(parent, "toggle")`, as every Turn-into entry is; then normalize the inline content through the shared `summaryFromInline` (below) and pass the result. It has no product caller today (the tests use it as the plain conversion); gating it keeps a future caller from dropping a mark. |
| `details-toggle.ts`, `detailsSkeleton` / `insertDetailsSkeleton` | a string summary | Accept a `Fragment` as well as a string; the empty-title callers are unchanged. The fragment must already be normalized. |
| `block-actions.ts`, `toggleFrom` (Turn into, block menu, slash, `Mod-Alt-7`) | `textBetween`, all marks text | The same `summaryFromInline`: hard breaks → a space, a `wiki_link` → its raw text (as today), an image → its alt text, text marks filtered to `link`. |
| `block-actions.ts`, `canTurnInto` target `toggle` | refuses any mark | Allow text whose only marks are `link` **and whose every href passes `summaryHrefAllowed`**; still refuse bold/italic/code, `wiki_link` and an image, which a summary cannot keep. |
| `slash-commands.ts` "/toggle" | empty summary | Unchanged (empty, caret in the title). |
| `notion-keys.ts` `Mod-Enter` | flips open | Unchanged. |
| `selection-toolbar.ts`, `paste-url.ts` | `allowsMarkType` false | Works through the schema. The field adds the summary-only address validation (decision 6). |
| `remark-html-subset.ts`, `summary()` | text only | Build text/link children (decision 3a). |
| `document-links.ts` | raw HTML invisible | Run the reader's pre-subset plugins and the subset, read summary anchors (decision 5). |

**Dissolving a toggle list.** Backspace at the start of a title (or Delete at
its end) dissolves the toggle: the title becomes a paragraph, then the body's
blocks follow. The paragraph must keep the title's link mark:
`paragraph.create(null, summary.content)`. The caret stays where it was:
`detailsPos + 1` for Backspace (the paragraph's start, before all of the
preserved title) and the end of the title's content for Delete. In both cases
the same transaction clears the stored marks (`tr.setStoredMarks([])`) after
placing the selection. Without that, ProseMirror's inclusive-mark rule at a
boundary would continue the link: at the paragraph's start the first text node
is the link, so typed text would join it; at the end the last text node may be
the link, with the same result. Clearing makes typing after a dissolve plain
text, which is what a user dissolving a toggle expects. One undo restores the
toggle with its link.

**Converting into a toggle.** `convertBlockToDetails` (and the same conversion
through Turn into, the block menu, `Mod-Alt-7`, or a slash command that builds
a skeleton) must keep a link. A paragraph `See [notes](notes/other.md)` becomes
a summary whose `notes` is linked, not `See notes` with the link lost.
`canTurnInto` offers the conversion when the only marks are links and every
href passes `summaryHrefAllowed`; a paragraph with bold, code, or a `tel:`-like
link is refused, because a summary cannot keep that mark/address and the
conversion's contract is that it drops nothing. A heading is held to the same
rule: one with a link and no other mark converts and keeps the link; one with
bold, code or an unrepresentable link is refused rather than silently
stripped. One exception, recorded: a link's `title` attribute is not refused
but dropped on conversion (`summaryFromInline` filters marks through
`summaryLinkMark`). It is invisible in both the editor and the reader, and a
summary has no spelling for it (decision 3); refusing a whole conversion for it
would cost more than it keeps. `convertBlockToDetails` is held to the same
`canTurnInto` rule as the other entries.

One helper, `summaryFromInline(content, schema)`, is the single normalizer for
every path that builds a summary from other inline content: it keeps text and
filters its marks to `link`; writes a hard break as a space; writes a
`wiki_link` as its raw `[[…]]` text (never as a node); writes an image as its
alt text; and writes anything else as its text content. It is used by
`toggleFrom`, `convertBlockToDetails`, the skeleton callers that have content,
and anywhere else that constructs `details_summary` from a block. Passing
`parent.content` straight through would be invalid (a `wiki_link` or an image is
not `text*`), so the normalizer is not optional. `canTurnInto` keeps refusing a
paragraph holding a `wiki_link` or an image, because those would lose their
meaning (the node/edge or the image), even though the normalizer could spell
them as text.

### 9. Back-compatibility

- A plain `<summary>Outer words</summary>` is written and read exactly as
  before; no document whose summary holds no `<a>` changes by a byte.
- A literal `[x](y)` in a summary is still literal: the summary parser does not
  parse inline Markdown, and the writer escapes only `&<>`, so the brackets
  round-trip.
- A literal `<a>` in a `<summary>` split the two placements before this change,
  and it still does. **Opening-line form** (`<details><summary><a …>` in one
  block): it used to make the summary unrecognized, so the whole `<details>`
  was text. It is now a real link **only** when it matches the strict shape of
  decision 3a and a safe href. **Block form** (`<details>`, blank line, the
  summary block, blank line, body): it already drew a toggle titled "Details"
  with the raw `<summary>` line in its body; a strict safe anchor now gives it
  a real title/link, and every other shape keeps the "Details" fallback exactly
  as it was. The deliberate meaning change is only the opening-line form (and
  the block form's title); the block form's fallback is untouched.
- **The block form is not byte-for-byte across an editor save.** The editor
  writes `<details>\n<summary></summary>` and moves the raw
  `<summary>…</summary>` line into the body; the reader then shows a "Details"
  title plus that raw line, which is the page the fallback already showed. The
  Markdown changes on the first save; the page does not.
- A strict-shape anchor with an unsafe href keeps the toggle and shows its
  words as text. Any structurally invalid shape (an extra attribute, an event,
  a nested tag, an empty text, a single-quoted href, an uppercase `<A>`/`HREF`,
  a raw `&` entity such as `jav&#x61;script:`) keeps its placement's old
  outcome: literal text for the opening-line form, the "Details" fallback for
  the block form.
- An old document that held `<a href="javascript:…">words</a>` in a summary now
  reads as a toggle whose summary shows `words` as text (the summary is
  structurally ours; the href is not drawn). That is strictly safer than
  either drawing it or losing the toggle.
- **The editor never rewrites an author's href it cannot write.** Before this
  change an opening-line `<details><summary><a href="tel:…">words</a>` was one
  raw `html` node in the editor, written back byte for byte. Had the editor
  taken it as a toggle, the title would hold `words` without the link (the
  writer cannot write `tel:`), and **any** save of the document — an unrelated
  edit three paragraphs down — would have replaced the author's anchor with
  plain text. So in the editor a summary is a title only when every anchor's
  href passes the policy (decision 3b); otherwise it stays what it was on
  `main`: the opening-line form one raw `html` node, byte for byte, and the
  block form `main`'s fallback (empty title, raw line in the body, as before).
  The reader still draws it as a toggle with the words as text. This covers
  every refused href: `tel:`, `ftp:`, `javascript:`, a space-led or upper-case
  address, a backslash.
- **`[[x]]` in a toggle list's title** was text on `main` in the reader, the
  editor and the index, and stays text in all three (decision 3b). Before the
  fix to the editor's wikilink walk, opening such a document emptied the title.
- A `<summary>` holding bold, italic, code or an image stays unrecognized, with
  the placement rule above; this spec does not widen the grammar beyond text
  and a safe `<a href>`.
- No database migration. The revision Markdown format is unchanged for every
  document except those that gain a title link, where `<a>` is the new spelling.
  The link index rule change requires `LINK_EXTRACTOR_VERSION = 2` and the
  reindex as part of the deploy (decision 5).
- The composer's loading preview (`MarkdownBase` without the subset) still shows
  `<details>` as text; that is existing and out of scope.

## Rejected alternatives (summary)

1. **Markdown `[words](url)` in the summary** (approach B): literal brackets on
   GitHub, a second inline parser in the reader and the extractor, and escaping
   rules for literal `[x](y)` text. Rejected.
2. **Keep the title text-only and move the link to the body** (approach C): no
   link in the title, no Notion parity, and the link field still cannot open.
   Rejected.
3. **Turn the title into a paragraph or heading** (approach D): changes the
   Markdown of every toggle and gives up the one-line title. A toggle heading
   already exists for titles that need more. Rejected.
4. **Allow every mark and `wiki_link` in the summary.** A `wiki_link` is a node,
   not a mark; writing it as `[[x]]` inside `<summary>` is text and no edge, and
   bold/italic/code would need new HTML spellings and reader rules. The
   block-paste spec rejected "make a summary accept marks" for its own scope;
   this spec deliberately narrows that rejection to "the `link` mark only".
5. **Write an unsafe href and let the reader decide.** That leaves a hostile
   attribute in the saved Markdown and makes the reader carry a scheme check it
   would otherwise not need. Rejected: the writer emits the words as text
   instead, and the reader's policy is the safety net for hand-written HTML.
6. **Teach the extractor to parse all raw HTML anchors.** An `<a>` outside a
   summary is not a link in the reader (raw HTML is text), so indexing it would
   create an edge the page does not show. Rejected: only the summary shape is
   read.

## Tests

### Schema and writer — `tests/unit/details-toggle.test.ts` (extended) or a new `tests/unit/toggle-title-link.test.ts`

- `details_summary` accepts a link mark and rejects `wiki_link`, `strong`,
  `em`, `inlineCode` and an image; `doc.check()` passes.
- Serializing text + link + text yields the exact
  `<summary>Outer <a href="https://example.com">words</a> here</summary>`.
- Text escaping: `&`, `<`, `>`; href escaping: `&` → `&amp;`, `"` → `&quot;`,
  `<` → `&lt;`, `>` → `&gt;`. The decoded href may contain `"`, `<`, `>`; the
  raw attribute may not. A writer→reader round-trip pins `notes/a<b.md` and
  `x"y.md`.
- Two links; a link at the start and at the end; adjacent runs with the same
  mark become one anchor.
- An unsafe href (`javascript:`, `data:`, `//host`, `/\host`, control char)
  writes the words as escaped text, no `<a>`; a `tel:`/`ftp:`/`irc:` mark does
  the same.
- A plain title writes exactly the old string.
- `summaryFromInline` normalizes: a hard break becomes a space, a `wiki_link`
  its raw text, an image its alt text, bold/italic marks are dropped, a link
  mark is kept; a link mark whose href fails the policy, or that has a `title`,
  is normalized by `summaryLinkMark`.
- `summaryHrefAllowed` (`tests/unit/summary-html.test.ts`): the allowed
  relative forms and lower-case schemes; refused surrounding whitespace
  (U+0020, U+00A0, U+FEFF), upper- and mixed-case schemes, C0/DEL, backslash,
  `//host`, `java script:`, `ja&vascript:` and every other scheme.
- `[[x]]` and `[[x|y]]` in a title, alone, twice, beside a title link, inside a
  title link's text, and beside a body wikilink, open with no `wiki_link` in the
  title and save byte for byte (`toggle-title-link.test.ts`); the three link
  fixtures (decision 3b) run through `editor-wikilinks.test.ts`.
- `summaryMarkdownChildren` directly (`toggle-title-link.test.ts` or a unit in
  the same file): a `link` child comes back a **link node** with its `url` and
  exactly one text child (not flattened); a `wikiLink` and any other unexpected
  child come back as a text node of its written text; an empty text child is
  dropped. A runner-level case feeds a non-wiki unexpected child (a `wikiLink`)
  through the summary's `parseMarkdown` and asserts the title opens with all its
  words and no schema error — the second guard, independent of the
  `replaceWikiLinks` skip, so a future plugin that adds a node there cannot
  empty the title.

### Reader — `tests/unit/markdown-renderer-html-subset.test.tsx` (extended)

- Text + link + text renders `<summary>Outer <a …>words</a> here</summary>` with
  the external `target`/`rel` and classes; a relative `.md` link renders through
  the document-link path (with and without `links`).
- Escaped text and escaped href read back as the characters, including
  `notes/a&lt;b.md` → `notes/a<b.md` and a `&quot;` in the href.
- A summary on the `<details>` opening line and one in a block of its own.
- Two links; a link at either end; an empty summary still reads "Details".
- Uppercase `<DETAILS>`/`<SUMMARY>More</SUMMARY>` still reads as a toggle, as
  the existing test pins; the inner anchor is exact (`<A HREF="…">` and
  single-quoted hrefs are not recognized).
- Hostile, opening-line placement: an attribute, an event, an uppercase
  `<A>`/`HREF`, an empty link text, a nested tag, a nested summary, a raw `&`
  entity (`jav&#x61;script:`) and a single-quoted href leave the whole
  `<details>` as text.
- Hostile, block placement: the same shapes keep today's "Details" toggle with
  the raw `<summary>…</summary>` line in its body.
- Unsafe schemes (`javascript:`, `data:`, `//evil.example`) in a strict-shape
  anchor keep the summary and render the words as text.
- The policy's hostile cases end to end, in both placements, and the
  entity-encoded forms (decision 4's list).
- A document link's page (`/s/:token`, `unresolvedAsText`, no resolutions)
  reads a title's `.md` link as its text and keeps an external one; a folder
  page (only in-folder resolutions) draws a title link into the folder and
  reads one leaving it as its text.
- A `[x](y)` in a summary is literal.
- A 10,000-character unterminated `<summary>` is rejected linearly (no
  backtracking), pinned by a unit case.
- The toggle heading's `<summary><h2>` path is unchanged.

### Link extractor — `tests/unit/document-links-extract.test.ts` (extended)

- A relative `.md` href in a summary is a `PATH` link with its line, display and
  fragment.
- `http(s)` links in a summary are not edges; `javascript:` is not an edge.
- Two anchors in one summary, in order; an anchor on the `<details>` opening
  line; two identical anchors get their own lines (segment offsets, not
  `indexOf(text)`).
- A comment between `<details>` and the summary (the reader removes it before
  pairing) still yields the edge, so the extractor runs `remarkBlockLinks` then
  `remarkKnownHtml` before the subset; a block-id marker comment in the same gap
  does not change it.
- A bare `<summary>` line that is not inside a `<details>`, and a `<details>`
  left unclosed, produce no edge: the page draws them as text, so the index
  must too.
- `[[x]]` inside a toggle list's summary's text is not an edge; the same in a
  toggle heading's summary is, as today.
- `LINK_EXTRACTOR_VERSION` is 2 (a test pins the constant), and the existing
  extractor fixtures still pass.

### Editor — `tests/unit/editor-toggle-details.test.ts`, `tests/unit/editor-links-toolbar.test.ts`, `tests/unit/editor-markdown-paste.test.ts`

- Opening the example document puts the link mark on `words`; saving writes the
  same Markdown; reopening round-trips.
- URL paste over `words` in a title: the words stay, now linked; the Markdown
  is `<summary>Outer <a href="…">words</a></summary>`; one undo removes the
  link and keeps the words; one redo reapplies it.
- URL paste at a caret in a title: a link to itself in the title; one undo
  removes it and one redo reapplies it.
- `Mod-k` over `words`: the link field opens, the event is prevented; typing an
  address and saving writes the `<a>`; the Link button is enabled.
- The field over an existing title link: editing its address writes the new
  href, and Remove returns the plain title; both are one undo each.
- The field in a title refuses `tel:`, `ftp:` and a backslash address
  (`aria-invalid`, Save disabled, no dispatch).
- A title never holds an unrepresentable link: one dispatched there (as
  clipboard HTML, a Markdown paste, a drop or a command would) is taken off in
  the same step, the words kept (`editor-links-toolbar.test.ts`); clipboard HTML
  with `tel:` or an upper-case scheme, Markdown `[me](tel:123)` and
  `[me](HTTPS://E.EXAMPLE)`, and a dropped `tel:` slice each show and save the
  words only; a pasted link's `title` is dropped and two same-href runs with
  different titles save as one anchor, byte-stable from the first save
  (`editor-markdown-paste.test.ts`).
- Opening a strict anchor whose href the title cannot write (`javascript:`,
  `tel:`, a space-led and an upper-case address) gives no title and no link,
  and saves the raw HTML byte for byte, also after an unrelated edit
  (`editor-toggle-details.test.ts`).
- Copying part of a linked title: the plain text is the words (not Markdown);
  the HTML keeps the link, and a paste of it into a paragraph behaves as
  copying part of a plain title does on `main` (ProseMirror's slice context
  brings the toggle along), with the link kept.
- `Mod-k` at a caret in the title: still the palette (no selection), unchanged.
- A Markdown paragraph `See [notes](notes/other.md)` pasted into a title keeps
  the link (the fitter's `allowedMarks` no longer drops it).
- Undo/redo for the link field and the URL paste is one step each.
- Dissolve: Backspace at the title's start and Delete at its end put the link
  into the paragraph, not `textContent`; typing right after does not continue
  the link (stored marks cleared); one undo restores the toggle.
- Convert: a paragraph with a link converted by `convertBlockToDetails`, Turn
  into, the block menu and `Mod-Alt-7` keeps the link; `canTurnInto` refuses a
  paragraph with bold, one with a `tel:` link, one with a `wiki_link`/image, and
  offers one with only a representable link; `Mod-Alt-7` on the refused block
  claims the key, changes nothing and does not fall through to Milkdown's list
  command.
- Normalization after a command: a command or key dispatch that puts an
  unrepresentable link mark, or a `title`-bearing link mark, in a title is
  normalized by the appended transaction (mark removed, words kept; `title`
  dropped), with no second undo step. `appendAfterChange` runs the normalizer on
  a change that is not a paste.
- `restoreToggleHeadingTitles` keeps a link when it turns a refilled
  `details_summary` back into a heading.
- Crossing paste: a selection that starts mid-title with a link before the
  caret keeps that prefix link in the paragraph before the paste.

**Existing expectations that change with this work:**

- `tests/unit/editor-markdown-paste.test.ts` around line 458 ("an address with
  a trailing newline over words in a toggle list's title replaces them as
  text"). Its title is `Outer` with `ute` selected; the old expectation was
  the title `Ohttps://example.comr`. It now expects the title `Outer` with `ute`
  linked to the address, and one undo restores the plain title `Outer`.
- `tests/unit/details-delete.test.ts` around line 21 copies the summary schema
  as `marks: ""`; update the replica to `marks: "link"` (and register the link
  mark it needs) so the deletion tests exercise the real schema.

These two are part of the implementation change, not follow-ups: leaving them
would pin the bug this spec fixes.

### End-to-end — `tests/e2e/zz-toggle-title-link.spec.ts` (new)

A writer creates the example note, selects `words` in the title, writes
`https://example.com` to the real clipboard and presses `ControlOrMeta+V`;
asserts one toggle, the title still reads `Outer words`, the address is a link
(the summary has an `a[href]`), and saves/exports the exact `<a>` Markdown. The
expected Markdown in that assertion uses the writer's opening-line shape
(`<details open>\n<summary>Outer <a href="https://example.com">words</a></summary>\n\nBody\n\n</details>`),
so the first save does not reflow the fixture into a shape the test reads as a
change.
With a fresh note, it selects `words`, presses `ControlOrMeta+K`, asserts the
link field (not the palette) is focused, types `https://example.com`, and saves;
undo once restores the plain title and redo brings the link back. Each gesture
is its own note/save so the undo assertion is not testing the other gesture.
It opens the reader and clicks the summary's link (a popup for an external
link), asserting the disclosure's open state is unchanged, then Tab/Enter reaches
the link. It also converts a paragraph with a link into a toggle and asserts the
link survives in the saved Markdown.

`tests/e2e/zz-wikilinks-composer.spec.ts` (extended) opens a document holding
the fixture "a title link and a title wikilink beside a wikilink in the
toggle's body" in the real composer, asserts the title shows `[[NotALink]]` as
text with no wikilink node and its `<a href>` as a link while the body holds
one wikilink node, edits the paragraph above, and asserts the saved Markdown
holds the toggle exactly as written.

### Hostile-input fuzz — `tests/unit/toggle-title-link-fuzz.test.tsx` (new)

Seeded, so a failure names and reproduces its case. Summaries are built from
hostile text (`[[x]]`, `[[x|y]]`, `</summary>`, `<summary>`, `<b>`, `&`,
`&amp;`, `&quot;`, `&#x6a;`, quotes, backslash, tab, `[x](y)`, …), anchors the
writer could write with hostile hrefs (decision 4's list, `x"onmouseover="y`,
`data:…<script>`), and raw hostile anchors (extra attributes, single quotes,
upper case, empty text, nested tags, `title=`, unquoted). The reader, in all
three placements: no element outside the reader's own set; every `href` passes
the policy. The attribute set is typed by the href: an external `http(s)` link
is an `<a>` with `href` and the anchor component's own `class`,
`target="_blank"`, `rel="noreferrer noopener"`; a relative href renders through
`MarkdownAnchor`'s document path as an internal link (its own class, no
`target`/`rel`) or, with no `links`/unresolved, as a `<span>` — so the fuzz
asserts `target`/`rel` only for external links, not for every anchor. The
editor: a stored plain
title (escaped as the writer stores it) opens and saves byte for byte; a stored
hostile title saves stably from the first save (a second open of the save gives
it back) and, for the opening-line placement, the reader draws the same page
from the save as from the original; a block-form hostile summary asserts its
explicit fallback (a "Details" toggle with the raw `<summary>` line in the
body), not byte identity, because the first save reflows it (decision 9).
A spelling the writer never makes (a raw `&#x6a;` in text) is re-spelled
`&amp;#x6a;` on save, as on `main`, and reads the same.

The two committed before images in
`docs/images/toggle-title-link-paste/` are this PR's evidence; the after images
belong to the stacked implementation PR.

### Verification commands

```bash
npx vitest run --config vitest.config.ts tests/unit/markdown-renderer-html-subset.test.tsx
npx vitest run --config vitest.config.ts tests/unit/document-links-extract.test.ts
npx vitest run --config vitest.config.ts tests/unit/editor-links-toolbar.test.ts
npx vitest run --config vitest.config.ts tests/unit/editor-markdown-paste.test.ts
npx vitest run --config vitest.config.ts tests/unit/editor-toggle-details.test.ts
npx vitest run --config vitest.config.ts tests/unit/toggle-heading.test.ts
npx vitest run --config vitest.config.ts tests/unit/summary-html.test.ts tests/unit/toggle-title-link.test.ts tests/unit/toggle-title-link-fuzz.test.tsx tests/unit/editor-wikilinks.test.ts
make test-unit
make verify
# e2e, isolated DB and production build:
KM_E2E_PORT=3241 KM_E2E_TEAMS_CLOSED_SERVER=false npx tsx \
  scripts/test/e2e.ts tests/e2e/zz-toggle-title-link.spec.ts \
  tests/e2e/zz-toggle-title-paste.spec.ts tests/e2e/zz-wikilinks-composer.spec.ts
```

## Files expected to change, and the implementation plan

Spec-only PR (this one): this document and
`docs/images/toggle-title-link-paste/before-url-paste.png`,
`docs/images/toggle-title-link-paste/before-mod-k.png`.

Implementation PR (stacked on this spec):

- `src/shared/markdown/summary-html.ts` (new) — the one grammar and policy:
  `summaryInner`, `summarySegments`, `summaryHrefAllowed`, `escapeSummaryText`,
  `escapeSummaryHref`, `decodeSummaryText`, `decodeSummaryHref`.
- `src/shared/markdown/remark-html-subset.ts` — the shell + linear scanner
  grammar; `summary()` building text/link mdast children, attaching the html
  block's `position` and marking a text/link-only summary (a toggle list's,
  `TOGGLE_LIST_SUMMARY`) so the extractor and the wikilink walk leave its text
  alone; the marker is an mdast `data` flag, never an `hProperties` key (which
  would render as an author-visible attribute); in the editor, not recognizing
  a summary whose href the writer cannot write (§9); the subset's own doc
  comment ("no attribute from the author but a
  `<details>`'s `open`") amended for the one `href` exception; the
  toggle-heading path is untouched.
- `src/modules/knowledge/domain/replace-wiki-links.ts` — leave a toggle list's
  summary alone (decision 3b).
- `CLAUDE.md` — the "reader never passes HTML through" invariant lists exactly
  `<br>`, comments and seven bare tags; amend that one paragraph, minimally,
  to name the one author attribute read (an exact `<a href>` in a toggle list's
  `<summary>`, as a Markdown link node, its href only through
  `summaryHrefAllowed`) and point here.
- `docs/operations/document-link-index-rollout.md` — "When the extraction
  rules change": run the script in the deploy's release window; version 2.
- `tests/fixtures/link-markdown.ts` — the three toggle-title cases (decision
  3b). Eight unit suites import the list (`document-links-extract`,
  `editor-block-actions`, `editor-block-range`, `editor-find-replace`,
  `editor-links-toolbar`, `editor-notion-keys`, `editor-wikilinks`,
  `escaped-wikilinks`); correct the fixture's own doc comment ("Two suites read
  this list") to name all eight in the implementation change. This spec PR is
  docs-only and does not edit the fixture.
- `src/components/knowledge/editor/summary-content.ts` (new) —
  `summaryFromInline(content, schema)`, the normalizer every path that builds a
  summary uses (decision 8); `summaryLinkMark`, `summaryAllowedMarks`, `marksAs`
  and `normalizeSummaryLinks`, the entry normalization (decision 6).
- `src/components/knowledge/editor/details-node.ts` — `marks: 'link'`; the
  summary writer (the href as held, no trim); the summary parse runner and
  `summaryMarkdownChildren`; `restoreToggleHeadingTitles`;
  `pasteAcrossToggleTitle`'s prefix for a summary; `normalizeSummaryLinks` in
  `appendAfterChange`; the `wiki_link`→body branch stays.
- `src/components/knowledge/editor/paste-url.ts` — `summaryInSelection` and
  `summaryPastedHref` (decision 6).
- `src/components/knowledge/editor/details-toggle.ts` — `detailsSkeleton`,
  `insertDetailsSkeleton`, `convertBlockToDetails` (now gated by
  `canTurnInto`) and `dissolveDetails` keep
  inline content (through `summaryFromInline` where it comes from a block);
  `escapeSummaryText` moves to the shared summary module and is re-exported
  here (or its import in `tests/unit/details-toggle.test.ts` is updated); the
  comments that say a summary is text-only are corrected.
- `src/components/knowledge/editor/block-actions.ts` — `toggleFrom` uses
  `summaryFromInline`; `canTurnInto` keeps a link-only paragraph/heading
  eligible when every href passes `summaryHrefAllowed`, and still refuses one
  holding a `wiki_link`, an image, another mark or an unrepresentable link.
- `src/components/knowledge/editor/selection-toolbar.ts` — `saveLink` and
  `updateLinkActions` refuse an address that a `details_summary` in the
  selection cannot write (`aria-invalid`, `aria-describedby` to the message,
  Save disabled, no dispatch); Remove still works; the URL paste stores
  `summaryPastedHref`. These are the only toolbar changes.
- `src/modules/knowledge/domain/document-links.ts` — run `remarkBlockLinks()`
  then `remarkKnownHtml()` then the reader's `remarkHtmlSubset()` before
  collecting, skip a toggle list's summary text in the wiki walk, bump
  `LINK_EXTRACTOR_VERSION` to 2.
- `src/components/knowledge/markdown-html.tsx` — only if the browser's summary
  activation needs the anchor's `preventDefault` and manual navigation
  (decision 7); no styling change is expected, the existing link classes apply
  inside a summary.
- `docs/superpowers/specs/2026-12-08-toggle-title-block-paste-design.md` —
  amend in place, with a pointer here, decision 6 step 6 (a summary "is
  `text*`"), decision 9's title table (`Content`, `Title text`, `Written`),
  decision 10's "in a toggle list's title the mark is not allowed", the "plain
  text by design" comment, and rejected alternative 6 ("make a summary accept
  marks"), so they do not contradict this spec. The "Related gaps recorded"
  bullet points here and its suggested `[words](url)`-inside-`<summary>`
  Markdown is corrected to the raw `<a href>` shape this spec chose.
- `docs/superpowers/specs/2026-12-05-toggle-heading-design.md` — amend the
  three "a summary is plain text" statements (lines about the toggle list's
  summary, "Deviations, recorded", and Follow-up fix 4) with a pointer here.
- `docs/superpowers/specs/2026-10-12-reader-html-subset-design.md` — amend the
  summary row of the recognised-tags table, "The summary's text is plain: no
  tag and no Markdown", the "Not in this change" bullet "Markdown or tags inside
  a `<summary>`", and the hostile case "a summary that holds a tag", with a
  pointer here: a safe `<a href>` is now text-and-link inside a summary, and
  the block-form fallback is unchanged.
- `docs/superpowers/specs/2026-11-17-editor-notion-gaps-design.md` — amend the
  Turn-into wording "The summary is plain text by design (`details_summary`
  accepts…)" with a pointer here: it accepts the `link` mark.
- `tests/unit/editor-markdown-paste.test.ts` and
  `tests/unit/details-delete.test.ts` — update the two pinned old expectations
  in the same change.
- Tests and the new e2e spec above; after images under
  `docs/images/toggle-title-link-paste/`.

Order (each step red first, then green):

1. Write the schema/serializer tests; watch them fail on `marks` and the
   `<summary>` output. Add the schema change and the writer helper; make them
   green with a byte-identical plain-title test and the `notes/a<b.md`
   writer→reader round-trip.
2. Write the reader tests (text/link, escaping, hostile tags/attributes, href
   policy, uppercase `<SUMMARY>`, opening-line and block-form fallbacks); watch
   the link summary stay text; implement the shell + linear scanner and
   `summary()`; make green.
3. Write the editor parse/round-trip tests; watch the link mark drop on the
   `state.addText(text)` form; implement
   `state.openNode(type).next(node.children).closeNode()`; make green.
4. Write the `Mod-k`, Link button, URL paste (selection and caret), Markdown
   paste and undo tests; watch them fail on `linkAllowed`/`urlPasteLinks`;
   confirm the schema change makes the gestures green. Add the field's
   summary-only validation (`tel:`/`ftp:`/backslash refused) and its tests.
5. Write the dissolve, convert, Turn into, restore and crossing-prefix tests;
   watch the link flatten; implement the content-preserving paths, clear stored
   marks on dissolve, and check every href in `canTurnInto`; make green.
6. Write the extractor tests (relative `.md`, external not an edge, bare
   summary/unclosed details not an edge, duplicate anchors' lines, a comment in
   the gap, toggle heading's wiki edge kept); watch the summary href be
   invisible; run `remarkBlockLinks` + `remarkKnownHtml` + the subset, attach
   positions, skip summary text, and bump the version. Run the reindex script
   locally against a test database, confirm it is idempotent, and put it in the
   deploy steps.
7. Add the e2e spec; run it; run `make verify`; capture the after images in the
   stacked PR.
8. Update the two pinned old tests and amend the four older specs'
   statements listed above in the same change.

## Out of scope, recorded

- Any mark other than `link` in a toggle list's title: bold, italic,
  strike-through, inline code, highlight and `wiki_link` stay out. A title that
  needs them is a toggle heading.
- A `wiki_link` node in a title (still moves to the body), and an image in a
  title (still its alt text).
- `title` on a link mark in a summary; only `href` is written and read. It is
  dropped where a link enters a title (decision 6) and on "Turn into a toggle"
  (decision 8), so the editor never holds one the save would lose.
- Copying part of a title and pasting the HTML into a paragraph brings the
  toggle along (ProseMirror's slice context), as copying part of a plain title
  does on `main`; plain text is the words. Unchanged here, recorded.
- An upper-case scheme in a title link (`HTTPS://…`) is refused rather than
  lower-cased on write; the URL paste stores the browser's lower-cased form,
  the link field shows its refusal.
- `tel:`/`ftp:` (representable in the editor, stripped by the reader) and
  `irc:`/`ircs:`/`xmpp:` (the reverse) in a summary: outside the intersection,
  refused by the field and by `canTurnInto`, taken off as they enter a title,
  kept as raw HTML when a stored document already holds one (§9), and shown as
  text by the reader.
- Links in a toggle heading's title are already supported and unchanged.
- The composer's loading preview still shows `<details>` as text.
- Renaming or restructuring the link index beyond the new summary rule; no
  schema migration is added, but the version-2 reindex is a deploy step.

## Risks for the implementer

The one real risk is the reader's strictness versus hand-written HTML. The
outer `<summary>`/`<details>` shell stays case-insensitive (an existing test
pins `<DETAILS>\n<SUMMARY>More</SUMMARY>`); only the inner `<a href="…">` is
exact. A summary with an extra attribute, an event, a nested tag or an
unrecognized `<a>` must keep its placement's old outcome: literal text for the
opening-line form, the "Details" fallback for the block form. The grammar and
the hostile cases above are the contract; do not widen the regex to "make a
document work" — widen the writer instead, and add the case to the reader test.
The two characters that bite in opposite directions are `<`/`>` (escape them on
write, allow them when decoded) and `&` (only the four writer entities in the
raw attribute).

The second risk is a second recognizer: the extractor must run the reader's
`remarkBlockLinks`, `remarkKnownHtml` and `remarkHtmlSubset` in that order and read
the resulting `link` nodes, not re-implement the summary shape over raw HTML.
Two recognizers would let the graph show an edge the page does not (a bare
`<summary>`, an unclosed `<details>`, a comment between the opening and the
summary), which is exactly the drift the link-index contract forbids.

The third is `summaryMarkdownChildren` and `addText`: `addText` takes one
argument, so the runner hands the children back with
`state.next(summaryMarkdownChildren(node.children))`. The helper must leave a
`link` child a **link node** (its `url` and exactly one text child) so the link
mark's own runner applies; flattening it to its words loses the mark. Anything
else becomes a text node of its written text, and an empty text child is
dropped. Passing marks to `addText` compiles as an error and, if forced,
silently drops the link.

The fourth is the editor's plugin order: its wikilink plugin runs after the
subset, so anything the subset builds that holds text is walked for `[[x]]`.
A toggle list's summary is marked and skipped, and the summary runner writes an
unexpected child as text; a new element of the subset that holds text needs the
same thought, because Milkdown's `closeNode` swallows a schema error and drops
the node's content silently.

## Review fixes, recorded (2026-12-08)

Two independent reviews of the implementation found the following; each is
resolved in this document (amended in place above) and in the implementation
PR:

- **High:** `[[x]]` in a toggle list's title emptied the title on open (§3b).
- **Medium:** whitespace and case in the href policy (decision 4); links that
  entered a title by clipboard HTML, Markdown paste or drop and were dropped on
  save (decision 6); stored author hrefs rewritten as text by an unrelated save
  (§9); the CLAUDE.md invariant and the subset's doc comment (files list); the
  reader's plugin order (decision 5).
- **Low:** the link index rollout wording (decision 5); a wrong expected value
  in an updated test; `restoreToggleHeadingTitles`' file; the decoder sketch
  and the link offset (decision 3a); `convertBlockToDetails` ungated (§8); more
  tests (copying part of a title, editor-side hostile hrefs, share pages); the
  field message's tokens (decision 6); a link `title` lost silently at save
  (decisions 3, 6).
