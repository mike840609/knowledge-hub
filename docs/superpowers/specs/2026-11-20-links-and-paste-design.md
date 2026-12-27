# Editor: links, paste and the page's name (Notion parity, fifth group)

The 2026-11-20 gap analysis listed what is left between the edit page's links and
paste and Notion's. This spec decides each. It amends
`2026-11-19-paste-and-links-design.md` (decisions 3 and 4, and its "Out of scope"
on addresses in pasted text) and the `[[` list of the daily-driver spec §6.1
(`2026-09-29-personal-daily-driver-design.md`). Everything is written through the rendered editor and read back
through the link extractor, as the wikilink rule (CLAUDE.md) asks. No colour,
radius or elevation token is added.

> **Amended (2026-12-27):** the last row of the `[[` list reads `Create document "…"` (`2026-12-27-new-document-titles-and-places-design.md` §12).

## Decisions

1. **`[[` offers to create the page.** When a query nothing answers to is typed,
   the list ends with a row, `Create page "Name"`. It is never the row Enter
   takes by default: a writer who types `[[abc` and presses Enter gets a line
   break, as before, and no page. The row is chosen by an arrow key (a new query
   un-chooses it) and then taken with Enter or Tab, or by a press. "Nothing answers to it" means: the
   list is whole (a list cut at the most recent documents may hold the very page,
   and a second one would be a duplicate), the name can be written as a link
   (`isWritableAsWikiLink`), and no title in the list matches it as the list
   matches (full-width letters folded) or as the resolver does. Choosing writes
   the `[[Name]]` node at once, as a pick does, and makes the page in the
   background: `POST /api/workspaces/:id/documents` with the title and an empty
   body, the Workspace's default Hub source at its top, the place a new note goes.
   The editor remembers the titles it has made or is making, so while the list
   catches up the same name is not offered a second time (a failed attempt forgets
   it again). The link resolves from the moment the page exists; no write waits on the
   request. If it fails (a read-only member, a lost connection), the link stays,
   as typed text would, and a toast says "Couldn't create the page". Only the
   authorization the endpoint already checks decides who may create: the list
   grants nothing and discloses nothing it did not.
2. **The browser tab names the page.** On a document page the tab reads
   `Title · Knowledge Hub`, following the title as it is typed (the unsaved
   title, like the breadcrumb, which already followed it), and goes back to the
   app's name when the page is left. Before, the tab said "Knowledge Hub" on every
   page.
3. **A typed `[text](url)` keeps the text's formatting.** `[**bold**](url)` is a
   bold link, not a plain one; the rule links the text where it stands instead of
   writing it again.
4. **An address in pasted text is linked, in both paste paths.** Plain text with
   an address in a sentence or on any line pastes one paragraph per line (as
   before) with each address a link. Pasted Markdown has the addresses in its
   plain text linked after parsing. Code, a link already made, an inline node
   and an address that is not one (`http://` alone, `httpx://`) are left as they
   are; trailing punctuation stays out of the link and a `)` closing a `(` inside
   the address stays in. Plain text takes the marks in force at the caret, and goes through the editor's
   own paste hooks, so a `[[wikilink]]` pasted beside an address stays the node it
   is. An address alone keeps the link toolbar's paste, and a
   table cell, which holds one line, keeps the text paste. Before, such an address
   was written `https\://…`, the defect the 2026-11-19 audit named.

## Out of scope, recorded

- Undoing a pick that made a page takes the link back, not the page: the page is
  already made, as it is when any other editor action reaches a server.

- A page made from `[[` goes to the top of the default source, not next to the
  document being written: a folder is a Source path, and the list knows only
  Workspace titles.
- Single newlines in Markdown pasted as Markdown still follow Markdown (the
  2026-11-19 decision stands); plain text with no Markdown in it already pastes
  one paragraph per line.
- Bold carrying past an autolinked address is the stored mark doing what it
  should. Pasting a list into the middle of a list item is a separate defect, not
  decided here.
- `@` mentions and a link preview: no embeds, and the mention needs a Markdown
  form and an authorization design (2026-10-27 audit).

## Verification

- `tests/unit/wikilink-suggest.test.ts` ("creating a page…"): the row, its keys
  and press, the failure, and the five cases that offer no row.
- `tests/unit/editor-markdown-paste.test.ts`: addresses in sentences, lines,
  parentheses and Markdown, the negatives, and the bold link.
- `tests/e2e/zz-links-and-paste.spec.ts`: a page made from `[[`, and found in the
  link targets afterwards; an address in a pasted sentence in the saved
  Markdown; the tab title and the breadcrumb following the title field.
- `make verify`.

## Amendment 2026-12-24: the tab on open, and pasted links the editor will not draw

An edit-mode scan found decision 2 unmet on open and a paste path that stored what nobody saw.

- **Decision 2, on open.** The tab read "Knowledge Hub" until the title was typed in: the layout's `<title>` is
  streamed and React commits it after the page has named the tab, writing it into the first `<title>` or putting a
  new one in front. The page now holds the tab while it is open (`use-tab-title.ts`): a title anyone else writes is
  taken as the app's name and the page's name goes back in front of it, compared as the browser reads a title back
  (whitespace collapsed). One page names the tab at a time.
- **Decision 5: a pasted link keeps its address only if the editor draws it.** The allowlist is Milkdown's
  `sanitizeLinkHref`, the rule the editor's own link view applies: no scheme (a path, a `.md` document link,
  `#anchor`) or `http:`, `https:`, `mailto:`, `tel:`, `ftp:`. Any other link keeps its text and loses the link, in
  HTML, Markdown and drop pastes alike (`paste-links.ts`). The editor drew such a link with no address, so the person
  pasting never saw that `[text](javascript:…)` was being saved, and the saved Markdown is what exports and agents
  are given. App schemes (`obsidian://`, `notion://`) go too; the reader opens none of them, so only an export loses
  them. A link written in the Markdown source is kept as written: that is the author's text, not a clipboard's.

Verification adds: `tests/unit/use-tab-title.test.tsx`; the hostile, app-scheme and kept-link cases in
`tests/unit/editor-paste-html.test.ts` and the Markdown case in `tests/unit/editor-markdown-paste.test.ts`; and in
`tests/e2e/zz-links-and-paste.spec.ts`, the tab named as soon as a document opens.
