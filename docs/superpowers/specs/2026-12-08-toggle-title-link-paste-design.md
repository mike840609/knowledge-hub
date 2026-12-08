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
- The href is trimmed; if it is empty or fails `summaryHrefAllowed`
  (decision 4), the run is written as its escaped text only — no anchor, and no
  hostile attribute in the saved Markdown. The visible words survive; the
  unrepresentable link does not.
- Only `href` is written. The link mark's optional `title` is not part of the
  summary shape and is dropped.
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
const SUMMARY_LINK_AT = /^<a href="([^"<>]*)">([^<>]+)<\/a>/;
const SUMMARY_ENTITY = /&(amp|lt|gt|quot);/g;

// Scans left to right; at each index either an exact <a href="…">text</a> is
// consumed, or a run up to the next `<`/`>`; any other `<`/`>` fails the whole
// summary. Each link segment records its offset in `inner` for the index's
// line arithmetic. Linear in the summary's length, with no backtracking.
function summarySegments(inner: string): SummarySegment[] | null;
```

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
  reads it as it reads any Markdown link (decision 5). React Markdown then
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

The summary's `parseMarkdown` runner hands its children back to the parser:

```ts
runner: (state, node, type) => { state.openNode(type).next(node.children).closeNode(); }
```

This is the toggle heading's runner shape, and it is the correct one because
Milkdown's `ParserState.addText` takes **one** argument (`addText(text:
string)`); marks come from `openMark`/`closeMark`, not from a second argument.
Passing a marks array to `addText` would be a TypeScript error and, at runtime,
would silently write the words without the mark. `state.next(node.children)`
runs each child's own `parseMarkdown` runner: the commonmark `text` node's
`addText(value)`, and the `link` mark's runner, which does
`openMark(link, { href }).next(children).closeMark(link)`. The result is text
with the link mark on exactly the link's words.

No manual mark construction is added, so a change to the link mark's own
parser is picked up here automatically. If a future child type is not
recognized, the parser throws `parserMatchError` rather than silently
stringifying it, which a test pins as a parse failure rather than a lost word.

The round-trip test for this form: open
`<details open>\n<summary>Outer <a href="https://example.com">words</a> here</summary>\n\nBody\n\n</details>`,
assert the link mark is on `words` only and `href` is the address, save, and
reopen to the same Markdown.

`parseDOM` needs no rule of its own: the `link` mark's existing `a[href]`
parser applies because the summary now allows the mark, so clipboard HTML
`<summary>Outer <a href="…">words</a></summary>` becomes the link mark too.
Other marks in pasted HTML are stripped by `marks: 'link'`.

The Markdown writer (decision 3) is the inverse, so a saved document reopens
with the same title. A round-trip test asserts this for text, link runs at
either end, escaped text, and two links.

### 4. URL policy

`summaryHrefAllowed(decodedHref)` checks the **decoded** href (what the reader
will hand the renderer), with one same-origin restriction this shape needs:

- **Allowed:** any relative address with no scheme — `/path`, `./x`, `../x`,
  `notes/other.md`, `#heading`, `?query`; and `http:`, `https:`, `mailto:` —
  the intersection of what react-markdown keeps (`safeProtocol` also keeps
  `irc:`, `ircs:` and `xmpp:`) and what the editor's own link mark can draw
  (`sanitizeLinkHref` keeps `http(s)`, `mailto:`, `tel:`, `ftp:`). A protocol
  outside the intersection would render differently in the editor and the
  reader, so it is not offered in a summary.
- **Rejected:** every other scheme (`javascript:`, `data:`, `vbscript:`,
  `blob:`, `file:`, `tel:`, `ftp:`, `irc:`, `xmpp:`, …), a protocol-relative
  `//host`, a backslash (URL-confusion forms such as `http:\\host` or `/\host`),
  an empty href, and any C0 control character (including newlines and tabs,
  which is how `java\nscript:` is hidden).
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

### 5. Link index

`extractDocumentLinks` uses **the reader's own recognizer** rather than a
second structural walk. After `parseMarkdown(markdown)` it runs the reader's
pre-subset HTML transformers in the reader's order — `remarkBlockLinks()`, then
`remarkKnownHtml()` — and then `remarkHtmlSubset()`, the same plugins the page
runs. `remarkKnownHtml` matters: it removes comments, and a comment between
`<details>` and its summary changes the sibling list the pairing sees.
`remarkBlockLinks` removes block-id marker comments, which can sit in the same
gap. The remaining page plugins (`remarkReviewPaths`, `remarkHeadingIds`,
`remarkKnowledgeLinks`, `remarkCallouts`) only annotate or transform blocks for
display and do not change HTML pairing; that is pinned by a test with a comment
between the opening and the summary. After the three, exactly the summaries the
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
deploy.** `loadValidEdges` and every other read join on
`extractor_version = LINK_EXTRACTOR_VERSION`; a version-1 row is not "kept as
an old answer", it is excluded. Immediately after deploy, before the reindex,
backlinks, outgoing links, local graph and the link index panel read as **empty
for every document**, not just for documents with a summary link. So
`npm run db:reindex-document-links` (or `make db-reindex-links`) is a required
deploy step, run in the same release window, not a later cleanup. State that in
the PR/runbook. The reindex is idempotent and writes the new version for every
current revision; until it finishes, the graph is incomplete rather than
wrongly resolved.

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
  address when `urlPasteLinks` is true, so the two agree by construction.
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
  when **any** textblock the selection touches — or the caret's parent for an
  empty selection — is a `details_summary`. If it fails, the field does not
  dispatch; it marks the input `aria-invalid="true"`, shows a short message
  under it ("This address can't be written as a link in a toggle title"), and
  keeps focus in the field. `updateLinkActions` also disables Save for that
  state, so the state is visible before the press.
- A selection that mixes title and body is refused for the same reason: the
  body could take a `tel:` link but the title could not, and a half-written link
  is the silent loss this check exists to prevent. The user can link the body
  alone.
- Removing an existing link, or opening the card, is never blocked: an
  unrepresentable mark that arrived from pasted HTML can always be taken out.
- The URL paste needs no check of its own: `pastedUrl` accepts only
  `http(s)`, which passes the policy, so a pasted address is always
  representable.
- `canTurnInto`'s `toggle` branch applies the same rule to every link mark on
  the paragraph/heading being converted: any href that fails
  `summaryHrefAllowed` refuses the turn (the block menu does not offer it, and
  the shortcut returns false), so "Turn into a toggle" never drops a link it
  cannot write. A `tel:` link therefore refuses the conversion; the paragraph
  keeps it until the link is changed or removed.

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
| `details-node.ts`, summary `parseMarkdown` | joins child values as text | `state.openNode(type).next(node.children).closeNode()`, so the link mark's own parser adds the mark (decision 3b). |
| `details-node.ts`, summary `parseDOM` | mark not allowed, so `<a>` dropped | Parses through the link mark now; other marks still stripped. No code change. |
| `details-node.ts`, summary `mousedown` (chevron) | toggles on any press in the first 20px | Skip the chevron when the target is an `<a>`, so a link at the title's start is clickable (decision 7). |
| `details-node.ts`, `cutNestedToggleTitle` | `paragraph.create(null, title.content)` | Already preserves the mark; no change. |
| `details-node.ts`, `pasteBlocksIntoTitle` / `inlineLine` | `allowedMarks` drops the link | The same filter now keeps it; the `wiki_link`→body branch is unchanged. This also fixes a Markdown `[words](url)` pasted into a title. |
| `details-node.ts`, `pasteAcrossToggleTitle` prefix | `textBetween` for a summary, dropping marks | Use `title.content.cut(0, parentOffset)` filtered to the paragraph's allowed marks, so a prefix link survives as a paragraph. |
| `details-toggle.ts`, `restoreToggleHeadingTitles` | `title.textContent` into the heading | Use the summary's inline content filtered to the heading's allowed marks, so a link in the restored heading survives. |
| `details-toggle.ts`, `dissolveDetails` | `paragraph.create(null, text(summary.textContent))` | `paragraph.create(null, summary.content)`; a paragraph allows links. The caret rules are below. |
| `details-toggle.ts`, `convertBlockToDetails` | `insertDetailsSkeleton(..., parent.textContent)` | Normalize the paragraph/heading's inline content through the shared `summaryFromInline` (below) and pass the result. |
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
stripped.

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
  mark is kept.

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
  pairing) still yields the edge, so the extractor runs `remarkKnownHtml` before
  the subset; a block-id marker comment in the same gap does not change it.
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
  (`aria-invalid`, Save disabled, no dispatch), and still removes an existing
  unrepresentable link.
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
  offers one with only a representable link.
- `restoreToggleHeadingTitles` keeps a link when it turns a refilled
  `details_summary` back into a heading.
- Crossing paste: a selection that starts mid-title with a link before the
  caret keeps that prefix link in the paragraph before the paste.

**Existing expectations that change with this work (L10):**

- `tests/unit/editor-markdown-paste.test.ts` around line 458 ("an address with
  a trailing newline over words in a toggle list's title replaces them as
  text") now expects the words kept and linked: the title text is `Outer words`
  (not `Ohttps://example.comr`) and the address is a link on `words`; one undo
  restores the plain title.
- `tests/unit/details-delete.test.ts` around line 21 copies the summary schema
  as `marks: ""`; update the replica to `marks: "link"` (and register the link
  mark it needs) so the deletion tests exercise the real schema.

These two are part of the implementation change, not follow-ups: leaving them
would pin the bug this spec fixes.

### End-to-end — `tests/e2e/zz-toggle-title-link.spec.ts` (new)

A writer creates the example note, selects `words` in the title, writes
`https://example.com` to the real clipboard and presses `ControlOrMeta+V`;
asserts one toggle, the title still reads `Outer words`, the address is a link
(the summary has an `a[href]`), and saves/exports the exact `<a>` Markdown.
With a fresh note, it selects `words`, presses `ControlOrMeta+K`, asserts the
link field (not the palette) is focused, types `https://example.com`, and saves;
undo once restores the plain title and redo brings the link back. Each gesture
is its own note/save so the undo assertion is not testing the other gesture.
It opens the reader and clicks the summary's link (a popup for an external
link), asserting the disclosure's open state is unchanged, then Tab/Enter reaches
the link. It also converts a paragraph with a link into a toggle and asserts the
link survives in the saved Markdown.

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
make test-unit
make verify
# e2e, isolated DB and production build:
KM_E2E_PORT=3241 KM_E2E_TEAMS_CLOSED_SERVER=false npx tsx \
  scripts/test/e2e.ts tests/e2e/zz-toggle-title-link.spec.ts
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
  block's `position` and marking a text/link-only summary (a toggle list's) so
  the extractor can leave its text alone; the toggle-heading path is untouched.
- `src/components/knowledge/editor/summary-content.ts` (new, or a function in
  `details-toggle.ts`) — `summaryFromInline(content, schema)`, the normalizer
  every path that builds a summary uses (decision 8).
- `src/components/knowledge/editor/details-node.ts` — `marks: 'link'`; the
  summary writer; the summary parse runner; `restoreToggleHeadingTitles`;
  `pasteAcrossToggleTitle`'s prefix for a summary; the `wiki_link`→body branch
  stays.
- `src/components/knowledge/editor/details-toggle.ts` — `detailsSkeleton`,
  `insertDetailsSkeleton`, `convertBlockToDetails` and `dissolveDetails` keep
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
  selection cannot write (`aria-invalid`, Save disabled, no dispatch); Remove
  still works. This is the only toolbar change.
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
  (L10) in the same change.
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
8. Update the two pinned old tests (L10) and amend the four older specs'
   statements listed above in the same change.

## Out of scope, recorded

- Any mark other than `link` in a toggle list's title: bold, italic,
  strike-through, inline code, highlight and `wiki_link` stay out. A title that
  needs them is a toggle heading.
- A `wiki_link` node in a title (still moves to the body), and an image in a
  title (still its alt text).
- `title` on a link mark in a summary; only `href` is written and read.
- `tel:`/`ftp:` (representable in the editor, stripped by the reader) and
  `irc:`/`ircs:`/`xmpp:` (the reverse) in a summary: outside the intersection,
  refused by the field and by `canTurnInto`, written as text by the writer, and
  shown as text by the reader.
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
`remarkBlockLinks`, `remarkKnownHtml` and `remarkHtmlSubset` in order and read
the resulting `link` nodes, not re-implement the summary shape over raw HTML.
Two recognizers would let the graph show an edge the page does not (a bare
`<summary>`, an unclosed `<details>`, a comment between the opening and the
summary), which is exactly the drift the link-index contract forbids.

The third is `addText`: it takes one argument. The summary parser must hand the
children back with `state.next(node.children)` (or open/close the mark
explicitly); passing marks to `addText` compiles as an error and, if forced,
silently drops the link.
