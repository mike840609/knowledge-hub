type ElementData = { hName?: string; hProperties?: { open?: boolean } };
type MarkdownChild = { type: string; value?: unknown; url?: string; children?: MarkdownChild[] };
import { Fragment, type Mark, type Node as ProseNode, type Schema, Slice } from '@milkdown/kit/prose/model';
import { isHistoryTransaction } from '@milkdown/kit/prose/history';
import type { EditorView } from '@milkdown/kit/prose/view';
import { type EditorState, Plugin, Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import { Mapping } from '@milkdown/kit/prose/transform';
import { $node, $prose, $remark } from '@milkdown/kit/utils';
import { remarkDetailsSubset, TOGGLE_HEADING_CLASS, TOGGLE_HEADING_DEPTHS } from '@/shared/markdown/remark-html-subset';
import { escapeSummaryHref, escapeSummaryText, summaryHrefAllowed } from '@/shared/markdown/summary-html';
import { toggleTitleDepth } from './details-toggle';
import { marksAs, normalizeSummaryLinks, summaryAllowedMarks } from './summary-content';
import { pastedUrl, urlPasteLinks } from './paste-url';

const isSummary = (node: { type: string; data?: unknown }) => node.type === 'khElement' && (node.data as ElementData | undefined)?.hName === 'summary';
/** A summary that holds a heading is a toggle heading's (docs/superpowers/specs/2026-12-05-toggle-heading-design.md). */
const holdsHeading = (node: { children?: MarkdownChild[] }) => node.children?.[0]?.type === 'heading';

/**
 * The inner content of a `<summary>`, as the one writer both `details` and
 * `details_summary` spell it: text escaped, and a run of text carrying an equal
 * `link` mark as one raw `<a href="…">` (2026-12-08 toggle title link spec,
 * decision 3). A href the reader could not draw is written as its escaped text
 * only, so no hostile attribute is saved; only `href` is written.
 */
function summaryHtml(content: Fragment): string {
  let html = '';
  let run: { mark: Mark; href: string; text: string } | null = null;
  const flush = () => {
    if (!run) return;
    html += summaryHrefAllowed(run.href) ? `<a href="${escapeSummaryHref(run.href)}">${escapeSummaryText(run.text)}</a>` : escapeSummaryText(run.text);
    run = null;
  };
  content.forEach(node => {
    if (!node.isText) { flush(); html += escapeSummaryText(node.textContent); return; }
    const mark = node.marks.find(entry => entry.type.name === 'link');
    if (!mark) { flush(); html += escapeSummaryText(node.text!); return; }
    if (run && run.mark.eq(mark)) run.text += node.text!;
    else { flush(); run = { mark, href: String(mark.attrs.href ?? ''), text: node.text! }; }
  });
  flush();
  return html;
}

/** The text a non-text, non-link child was written as: a `wikiLink`'s `value` is its `[[…]]` exactly. */
function writtenText(node: MarkdownChild): string {
  if (node.type === 'break') return ' ';
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map(writtenText).join('');
}

/**
 * The mdast children a summary's `text*` title can hold, for the parse runner:
 * a text child as it is, a link child with its href and only its words as one
 * text child, a `break` as a space (a boundary one is dropped), and any other
 * child — a `wikiLink`, say — as the text it was written as. A child with no
 * words is dropped, so no empty text node is made (decision 3b).
 */
export function summaryMarkdownChildren(children: readonly MarkdownChild[] | undefined): MarkdownChild[] {
  const source = [...(children ?? [])];
  while (source[0]?.type === 'break') source.shift();
  while (source.at(-1)?.type === 'break') source.pop();
  const out: MarkdownChild[] = [];
  for (const child of source) {
    if (child.type === 'break') {
      out.push({ type: 'text', value: ' ' });
      continue;
    }
    if (child.type === 'text') {
      const value = String(child.value ?? '');
      if (value) out.push({ type: 'text', value });
      continue;
    }
    if (child.type === 'link') {
      const words = (child.children ?? []).map(writtenText).join('');
      if (words) out.push({ type: 'link', url: String(child.url ?? ''), children: [{ type: 'text', value: words }] });
      continue;
    }
    const written = writtenText(child);
    if (written) out.push({ type: 'text', value: written });
  }
  return out;
}

export const detailsRemark = $remark('khDetails', () => remarkDetailsSubset);
const details = $node('details', () => ({
  group: 'block', content: '(details_summary | details_heading) details_body', defining: true,
  attrs: { open: { default: false } },
  parseDOM: [{ tag: 'details', getAttrs: dom => ({ open: (dom as HTMLDetailsElement).open }) }],
  toDOM: node => ['details', { class: 'kh-editor-details', ...(node.attrs.open ? { open: '' } : {}) }, 0],
  parseMarkdown: {
    match: node => node.type === 'khElement' && (node.data as ElementData | undefined)?.hName === 'details',
    runner: (state, node, type) => { state.openNode(type, { open: Boolean((node.data as ElementData | undefined)?.hProperties?.open) }).next(node.children).closeNode(); },
  },
  toMarkdown: {
    match: node => node.type.name === 'details',
    runner: (state, node) => {
      const opening = node.attrs.open ? '<details open>' : '<details>';
      const title = node.firstChild!;
      if (title.type.name === 'details_heading') {
        // The heading is written as Markdown between blank lines, so it reads back as a heading everywhere.
        state.addNode('html', undefined, `${opening}\n<summary>`);
        state.next(title.content);
        state.addNode('html', undefined, '</summary>');
      } else {
        state.addNode('html', undefined, `${opening}\n<summary>${summaryHtml(title.content)}</summary>`);
      }
      state.next(node.lastChild!.content);
      state.addNode('html', undefined, '</details>');
    },
  },
}));
const summary = $node('details_summary', () => ({
  content: 'text*', marks: 'link', defining: true,
  parseDOM: [{ tag: 'summary' }],
  toDOM: () => ['summary', { class: 'kh-focus-ring', 'data-placeholder': 'Details' }, 0],
  parseMarkdown: {
    match: node => isSummary(node) && !holdsHeading(node),
    runner: (state, node, type) => { state.openNode(type).next(summaryMarkdownChildren(node.children)).closeNode(); },
  },
  toMarkdown: {
    match: node => node.type.name === 'details_summary',
    runner: (state, node) => { state.addNode('html', undefined, `<summary>${summaryHtml(node.content)}</summary>`); },
  },
}));
/** A toggle heading's title: a summary holding exactly one heading node, drawn as `<summary>` around its `<h1>`–`<h3>`. */
const headingSummary = $node('details_heading', () => ({
  content: 'heading', defining: true,
  parseDOM: [{
    tag: 'summary',
    priority: 60,
    // Only when the summary's first element is the heading: an `<h5>` first (pasted HTML) would make
    // the title level 5, which the level guard refuses, dropping the whole paste. Such a summary is
    // read as a toggle list's instead, and its headings move to the body (toggle heading spec, Follow-up fixes).
    getAttrs: dom => /^H[1-3]$/.test((dom as HTMLElement).firstElementChild?.tagName ?? '') ? {} : false,
  }],
  toDOM: () => ['summary', { class: `kh-focus-ring ${TOGGLE_HEADING_CLASS}`, 'data-placeholder': 'Toggle heading' }, 0],
  parseMarkdown: {
    match: node => isSummary(node) && holdsHeading(node),
    runner: (state, node, type) => { state.openNode(type).next(node.children).closeNode(); },
  },
  toMarkdown: { match: node => node.type.name === 'details_heading', runner: (state, node) => { state.next(node.content); } },
}));
const body = $node('details_body', () => ({
  content: 'block+', defining: true,
  parseDOM: [{ tag: 'div[data-details-body]' }],
  toDOM: () => ['div', { 'data-details-body': '' }, 0],
  parseMarkdown: {
    match: node => node.type === 'khElement' && (node.data as ElementData | undefined)?.hName === 'div',
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.children?.length) state.next(node.children);
      else state.addNode(state.schema.nodes.paragraph);
      state.closeNode();
    },
  },
  toMarkdown: { match: node => node.type.name === 'details_body', runner: (state, node) => { state.next(node.content); } },
}));

/** Whether every toggle heading in `doc` has a level the Markdown reads back as one (1–3). */
export function toggleHeadingLevelsValid(doc: ProseNode): boolean {
  let valid = true;
  doc.descendants(node => {
    if (!valid) return false;
    if (node.type.name === 'details_heading') {
      if (!TOGGLE_HEADING_DEPTHS.has(Number(node.firstChild?.attrs.level))) valid = false;
      return false;
    }
    // Only containers can hold one; a textblock's inline content cannot.
    return !node.isTextblock;
  });
  return valid;
}

/**
 * A replace that reaches into a toggle heading's title from outside it (a selection from a paragraph above
 * into the title, then Backspace) takes the title away, and ProseMirror refills the required title with the
 * first alternative of `details.content`: an empty toggle-list summary. Put the heading back, at its level,
 * keeping any text the refill holds, so a toggle heading stays one (toggle heading spec, Follow-up fixes).
 * The details is followed by its closing token, which such a replace leaves in place.
 *
 * Not on an undo or a redo: the history puts the document back exactly as it was, titles included, and this
 * looks for a toggle heading of the document before the steps whose title the steps left a toggle list's. After
 * an undone paste that title is the original toggle list's, which the restore would turn into a heading, so one
 * undo would not give back the original document.
 */
function restoreToggleHeadingTitles(trs: readonly Transaction[], oldDoc: ProseNode, state: EditorState): Transaction | null {
  if (!trs.some(tr => tr.docChanged) || trs.some(isHistoryTransaction)) return null;
  const mapping = new Mapping();
  for (const tr of trs) mapping.appendMapping(tr.mapping);
  const { details_heading, heading } = state.schema.nodes;
  const repairs: { pos: number; size: number; title: ProseNode }[] = [];
  oldDoc.descendants((node, pos) => {
    if (node.type.name !== 'details') return !node.isTextblock;
    const was = node.firstChild!;
    if (was.type.name !== 'details_heading') return true;
    const end = mapping.mapResult(pos + node.nodeSize, -1);
    const now = end.deletedBefore ? null : state.doc.resolve(end.pos).nodeBefore;
    const title = now?.type.name === 'details' ? now.firstChild! : null;
    if (title?.type.name === 'details_summary') {
      const inline = marksAs(title.content, heading);
      repairs.push({ pos: end.pos - now!.nodeSize + 1, size: title.nodeSize, title: details_heading.create(null, heading.create(was.firstChild!.attrs, inline)) });
    }
    return true;
  });
  if (!repairs.length) return null;
  const tr = state.tr;
  // From the last one back, so each position is still the one found.
  for (const { pos, size, title } of repairs.sort((a, b) => b.pos - a.pos)) tr.replaceWith(pos, pos + size, title);
  return tr;
}

/**
 * The depth, from one side of a pasted slice, of the first toggle on that side that holds its title, or
 * `open` if the slice is not open through one.
 */
function toggleDepth(slice: Slice, side: 'start' | 'end'): number {
  const open = side === 'start' ? slice.openStart : slice.openEnd;
  let node = side === 'start' ? slice.content.firstChild : slice.content.lastChild;
  for (let depth = 0; node && depth < open; depth += 1) {
    const title = node.firstChild?.type.name;
    if (node.type.name === 'details' && (title === 'details_summary' || title === 'details_heading')) return depth;
    node = side === 'start' ? node.firstChild : node.lastChild;
  }
  return open;
}

/** Whether `content` holds a toggle at any depth (one inside a pasted list or quote is as unplaceable as a bare one). */
function containsToggle(content: Fragment): boolean {
  let found = false;
  content.descendants(node => { if (node.type.name === 'details') found = true; return !found; });
  return found;
}

/** Whether a toggle's title holds any inline content: text, but also a wikilink or an image, which have none. */
function titleHoldsInline(toggle: ProseNode): boolean {
  let found = false;
  toggle.firstChild?.descendants(node => { if (node.isInline) found = true; return !found; });
  return found;
}

/** `node` with the body its schema requires, if it is a toggle that holds only its title. */
function completeToggle(node: ProseNode): ProseNode {
  if (node.type.name !== 'details' || node.childCount !== 1 || node.firstChild!.type.name === 'details_body') return node;
  const body = node.type.schema.nodes.details_body.createAndFill();
  return body ? node.copy(node.content.addToEnd(body)) : node;
}

/**
 * `content` with every toggle along its first (`start`) or last (`end`) children given the body it lacks: a copy
 * ending in the title of a toggle inside another toggle's body is cut at each of them, not only at the first.
 */
function completeEdge(content: Fragment, side: 'start' | 'end'): Fragment {
  if (!content.childCount) return content;
  const index = side === 'start' ? 0 : content.childCount - 1;
  const node = content.child(index);
  if (node.isLeaf) return content;
  const inner = completeEdge(node.content, side);
  return content.replaceChild(index, completeToggle(inner === node.content ? node : node.copy(inner)));
}

/**
 * A pasted toggle arrives whole, as a block (toggle heading spec, Follow-up fixes 4). Clipboard HTML from
 * outside the editor is opened as deep as it goes, through the `<details>` into its `<summary>` and into
 * the last paragraph of its body. Pasted into a paragraph, the title's text then runs into the paragraph,
 * which leaves an open toggle without the title its content needs, and ProseMirror throws
 * (`contentMatchAt on a node with invalid content`), dropping the paste. The end runs the rest of the
 * paragraph into the toggle's body. The slice is closed at a toggle that holds its title instead, on each
 * side, as ProseMirror closes one at an isolating node. A toggle copied without its title (text from a
 * body) is the copy's context, not a toggle, and stays open so its text pastes as text.
 *
 * A toggle a copy ended in its title (`…<details><summary>Ti</summary></details>`: the selection ran from
 * a paragraph above to the middle, the start or the end of a title) arrives with no body, which the schema
 * requires, and closing the slice at it would paste an invalid toggle (`doc.check()` throws; the Markdown
 * written from it repeats the title). Each closed toggle is given the empty body it lacks, so the title
 * stays whole and nothing is lost. One whose title is empty (the selection ended where the title starts;
 * a title that holds only a wikilink or an image is not empty) holds nothing: it is the end of the copy, as a block's start is, and becomes the open empty paragraph
 * ProseMirror leaves for a selection that ends at the start of a block.
 */
export function closePastedToggles(slice: Slice): Slice {
  let { content } = slice;
  let { openEnd } = slice;
  const last = content.lastChild;
  if (content.childCount > 1 && openEnd > 0 && last?.type.name === 'details' && last.childCount === 1 && last.firstChild!.type.name !== 'details_body' && !titleHoldsInline(last)) {
    content = content.replaceChild(content.childCount - 1, last.type.schema.nodes.paragraph.create());
    openEnd = 1;
  }
  const open = new Slice(content, slice.openStart, openEnd);
  const start = toggleDepth(open, 'start');
  const end = toggleDepth(open, 'end');
  let complete = completeEdge(completeEdge(content, 'start'), 'end');
  // What was open below a toggle the slice is now closed at is no longer joined to anything: a table cut after
  // its header row would be pasted as it is.
  if (end < openEnd) complete = fillBelowEdge(complete, end);
  return start === slice.openStart && end === slice.openEnd && complete.eq(slice.content) ? slice : new Slice(complete, start, end);
}

/**
 * The inline content of the textblocks of `content`, as they read on one line, for a place that holds only
 * inline content (a table cell, a toggle's title): blocks joined by a space, a wikilink kept as its node, and
 * marks kept where `parent` allows them. Nothing is dropped but markup: a line break (a hard break, or a newline
 * in a code block's text) is a space, since one on a line would be lost or written as a raw newline, and an
 * image is its alt text. Only a place that holds a wikilink gets one here: a cell's paragraph, a toggle
 * heading's title. A toggle list's title keeps text and a representable link; a block holding a wikilink is
 * moved to the body before this runs.
 */
function inlineLine(content: Fragment, schema: Schema, parent: ProseNode): ProseNode[] {
  const out: ProseNode[] = [];
  const add = (node: ProseNode, marks = node.marks) => out.push(node.mark(summaryAllowedMarks(parent.type, marks)));
  const textblocks: ProseNode[] = [];
  content.descendants(node => { if (node.isTextblock) { textblocks.push(node); return false; } return true; });
  textblocks.forEach((block, index) => {
    if (index) out.push(schema.text(' '));
    block.forEach(node => {
      if (node.isText) add(schema.text(node.text!.replace(/[ \t]*\r?\n\s*/g, ' '), node.marks));
      else if (node.type.name === 'wiki_link') add(node);
      else add(schema.text(node.type.name === 'image' && node.attrs.alt ? String(node.attrs.alt) : ' '), node.marks);
    });
  });
  const blank = (node: ProseNode | undefined) => node?.isText && !node.text!.trim();
  while (blank(out[0])) out.shift();
  while (blank(out[out.length - 1])) out.pop();
  if (out[0]?.isText) out[0] = schema.text(out[0].text!.trimStart(), out[0].marks);
  const last = out.length - 1;
  if (out[last]?.isText) out[last] = schema.text(out[last].text!.trimEnd(), out[last].marks);
  return out;
}

/**
 * `children` as the content of `container` once its first textblock has been taken out: `container` with them
 * where its schema allows them. A list item left with a nested list and no paragraph does not (`paragraph
 * block*`), nor does a toggle left with no title, nor a table with no header row, and a node holding what it
 * does not is invalid in the document (`doc.check()` throws, and the Markdown written from it does not read
 * back as it was). Each run of children it can hold stays in a copy of it; the rest goes on as blocks in its
 * place, lifted out of it, and the container above does the same with what it now holds.
 */
function refill(container: ProseNode, children: Fragment): ProseNode[] {
  const { type } = container;
  if (type.validContent(children)) return [container.copy(children)];
  const out: ProseNode[] = [];
  let run: ProseNode[] = [];
  const flush = () => {
    if (run.length) out.push(container.copy(Fragment.fromArray(run)));
    run = [];
  };
  children.forEach(child => {
    if (type.validContent(Fragment.fromArray([...run, child]))) run.push(child);
    else { flush(); out.push(child); }
  });
  flush();
  return out;
}

const TABLE_PARTS = new Set(["table", "table_row", "table_header_row", "table_cell", "table_header"]);

/**
 * How many container levels, from the slice root down the first children, the first textblock is behind: the
 * depth `cutHead` walks to take it. Stops before a table (a table cannot give up its first cell without losing
 * its header row and columns) and before a toggle that arrived with its title (a whole pasted toggle stays one
 * and goes to the body), unless the slice is open through that toggle (a copy that began inside its title).
 * Lists, list items and quotes are walked whether or not `openStart` records them, which is what makes a plain
 * text Markdown list behave like its HTML (2026-12-08 spec, decision 3).
 */
function cutDepth(content: Fragment, openStart: number): number {
  let depth = 0;
  let node = content.firstChild;
  while (node && !node.isLeaf && !node.isTextblock) {
    if (TABLE_PARTS.has(node.type.name)) break;
    const first = node.firstChild?.type.name;
    // A toggle that arrived with its title is context only when the slice is open through it.
    if (node.type.name === "details" && (first === "details_summary" || first === "details_heading") && depth >= openStart) break;
    depth += 1;
    node = node.firstChild;
  }
  return depth;
}

/**
 * The first textblock of a pasted slice's open start, taken out of the blocks that hold it, with what is left
 * (a list loses its first item's paragraph, a quote its first paragraph). What a paste writes into a title is
 * that textblock's inline content, whichever block it came in: a heading, a list, a quote, a code block. What
 * is left of a block that held it is `refill`ed, so it is never a block its schema does not allow.
 */
function cutHead(content: Fragment, open: number): { head: ProseNode; rest: Fragment } | null {
  const first = content.firstChild;
  if (!first) return null;
  if (first.isTextblock) return { head: first, rest: content.cut(first.nodeSize) };
  if (open <= 0 || first.isLeaf) return null;
  const inner = cutHead(first.content, open - 1);
  if (!inner) return null;
  const after = content.cut(first.nodeSize);
  return { head: inner.head, rest: inner.rest.size ? Fragment.fromArray(refill(first, inner.rest)).append(after) : after };
}

/**
 * `content` without the branch of its open start that holds nothing: a pasted `<ul><li></li><li>b</li></ul>` is
 * open through its first item, which is an item with no paragraph (not a valid one, and no text to take), and
 * a container left with nothing in it goes too. Inserted as it is, the item would be an invalid node in the document.
 */
function dropEmptyHead(content: Fragment): Fragment {
  const first = content.firstChild;
  if (!first || first.isLeaf || first.isTextblock) return content;
  if (!first.childCount) return content.cut(first.nodeSize);
  const inner = dropEmptyHead(first.content);
  if (inner === first.content) return content;
  return inner.size ? content.replaceChild(0, first.copy(inner)) : content.cut(first.nodeSize);
}

/**
 * What a toggle's body can hold of `content`, block by block. What a body holds stays as it is. The context a
 * copy carries (a toggle without its title, with only its body) is not a block of its own: its blocks are.
 * Anything else a body does not hold (a stray table row, a title) is lifted out of what holds it: a textblock
 * as a paragraph of its text, any other node as the blocks it held. Nothing is lost but structure, and a toggle
 * in `content` stays one.
 */
export function asBodyBlocks(content: Fragment, schema: Schema): Fragment {
  const { details_body, paragraph } = schema.nodes;
  const out: ProseNode[] = [];
  content.forEach(node => {
    if (node.type.name === 'details' && node.firstChild?.type.name === 'details_body') out.push(...asBodyBlocks(node.firstChild.content, schema).content);
    else if (details_body.validContent(Fragment.from(node))) out.push(node);
    else if (node.isTextblock) out.push(paragraph.create(null, node.content));
    else out.push(...asBodyBlocks(node.content, schema).content);
  });
  return Fragment.fromArray(out);
}

/**
 * `content` with the children a copy cut off at its end given back to each node that needs them: a table copied
 * through its header row is `table(header row)`, and the schema wants a row after it. Inserted as it is, that table
 * is invalid in the document (`doc.check()` throws); ProseMirror's own paste fills it, `tr.insert` does not.
 * A node whose content is wrong anywhere but at its end is left as it is.
 */
function fillClosedEnds(content: Fragment): Fragment {
  const out: ProseNode[] = [];
  content.forEach(node => {
    if (node.isLeaf) { out.push(node); return; }
    let inner = fillClosedEnds(node.content);
    const match = node.type.contentMatch.matchFragment(inner);
    const fill = match && !match.validEnd ? match.fillBefore(Fragment.empty, true) : null;
    if (fill) inner = inner.append(fill);
    out.push(node.copy(inner));
  });
  return Fragment.fromArray(out);
}

/** `content` with `fillClosedEnds` applied to the node `depth` levels down its last children. */
function fillBelowEdge(content: Fragment, depth: number): Fragment {
  const index = content.childCount - 1;
  if (index < 0) return content;
  const node = content.child(index);
  return content.replaceChild(index, depth > 0 ? node.copy(fillBelowEdge(node.content, depth - 1)) : fillClosedEnds(Fragment.from(node)).firstChild!);
}

/**
 * Dispatches the paste `build` makes, if it makes one and the document it leaves is valid (`doc.check()`), and
 * answers whether it did. When that cannot be built or is not valid, `fallback` (the body-only form of the same
 * paste) is tried. Answers false when neither was dispatched, so a caller that must not fall through to
 * ProseMirror's own paste can still swallow it. A paste this plugin takes over must never leave a document the
 * schema rejects, whatever the clipboard held.
 */
function dispatchIfValid(view: EditorView, build: () => Transaction | null, fallback?: () => Transaction | null): boolean {
  for (const make of fallback ? [build, fallback] : [build]) {
    let tr: Transaction | null;
    try {
      tr = make();
      tr?.doc.check();
    } catch {
      continue;
    }
    if (!tr) continue;
    view.dispatch(tr.setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
  }
  return false;
}

/** How deep `content` is open along its first (`start`) or last (`end`) children, at most `limit` levels. */
function openDepth(content: Fragment, side: 'start' | 'end', limit: number): number {
  let depth = 0;
  for (let node = side === 'start' ? content.firstChild : content.lastChild; node && !node.isLeaf && depth < limit; depth += 1) {
    node = side === 'start' ? node.firstChild : node.lastChild;
  }
  return depth;
}

/** The blocks of a table's cells, row by row and left to right, without the textblocks that hold nothing. */
function cellBlocks(table: ProseNode): ProseNode[] {
  const out: ProseNode[] = [];
  table.forEach(row => row.forEach(cell => cell.forEach(block => { if (!block.isTextblock || block.content.size) out.push(block); })));
  return out;
}

/**
 * `content` with the first table on its open start (the copy began inside one of its cells) replaced by its
 * cells' blocks, or null when there is none. The editor's own copy of a cell's text comes back re-wrapped in its
 * `table > table_row > table_cell` context, which has no header row: as a table it cannot be completed (a header
 * cannot be prepended), and its text would be swallowed (2026-12-08 spec, decision 2c).
 */
function flattenOpenTable(content: Fragment, open: number): Fragment | null {
  const first = content.firstChild;
  if (!first || open <= 0 || first.isLeaf || first.isTextblock) return null;
  if (first.type.name === 'table') return Fragment.fromArray(cellBlocks(first)).append(content.cut(first.nodeSize));
  const inner = flattenOpenTable(first.content, open - 1);
  if (!inner) return null;
  // A container left with nothing (a list item whose table held only empty cells) goes with it.
  return inner.size ? content.replaceChild(0, first.copy(inner)) : content.cut(first.nodeSize);
}

/** `content` without the empty textblocks at either end: the line end a copy or a trailing newline carries. */
function dropEndEmpties(content: Fragment): Fragment {
  const empty = (node: ProseNode | null) => Boolean(node?.isTextblock && !node.content.size);
  let out = content;
  while (out.childCount > 1 && empty(out.lastChild)) out = out.cut(0, out.size - out.lastChild!.nodeSize);
  while (out.childCount > 1 && empty(out.firstChild)) out = out.cut(out.firstChild!.nodeSize);
  return out;
}

/**
 * The slice a title or a crossing selection is given (2026-12-08 spec, decision 2c): closed at its toggles, a table
 * the copy began inside flattened to its cells' blocks, and the empty paragraphs at its ends dropped (`foo\n` is
 * `p("foo") p()`). The slice itself when none of that changed it.
 */
export function prepareSlice(slice: Slice): Slice {
  const closed = closePastedToggles(slice);
  const flat = flattenOpenTable(closed.content, closed.openStart);
  const content = dropEndEmpties(flat ?? closed.content);
  if (content === closed.content) return closed;
  return new Slice(content, openDepth(content, 'start', closed.openStart), openDepth(content, 'end', closed.openEnd));
}

/**
 * The deletion of a paste whose selection starts in a toggle's title and does not cross the toggle (2026-12-08
 * spec, decision 2b). A selection inside the title is ProseMirror's `deleteSelection`. One that ends in the body
 * deletes the body's selected part and the title from the caret to its end, and puts the caret back where the
 * selection started: the toggle stays, the body keeps its text after the selection as its own block, and nothing
 * below the title is joined into it (`deleteSelection` made `Ou|ter` … `Bo|dy` the title `Oudy`, so the blocks
 * pasted at the body's head came after `dy`, and a code block's rest put a newline in the title).
 */
export function deleteSelectionInTitle(state: EditorState): Transaction {
  const { selection } = state;
  const { $from } = selection;
  const tr = state.tr;
  const depth = toggleTitleDepth($from);
  if (depth === null || selection.to <= $from.end()) return tr.deleteSelection();
  const bodyStart = $from.before(depth) + 1 + $from.node(depth).firstChild!.nodeSize + 1;
  if (selection.to > bodyStart) tr.delete(bodyStart, selection.to);
  tr.delete($from.pos, $from.end());
  return tr.setSelection(TextSelection.create(tr.doc, $from.pos));
}

/** Whether a non-empty selection starts in a toggle's title and reaches its toggle's end or past it. */
export function selectionCrossesToggleTitle(state: EditorState): boolean {
  return toggleCrossing(state) !== null;
}

/**
 * The range a crossing paste replaces (2026-12-08 spec, decision 6), or null when the selection is not one: a
 * non-empty selection that starts in a toggle's title and reaches the toggle's end or past it, or that starts at
 * the title's start and leaves nothing inline after it in the toggle (the whole toggle's content is selected,
 * which a drag to the end of its body makes). The range runs from the toggle's start to the selection's end, or
 * to the toggle's end when the selection stops inside it.
 */
export function toggleCrossing(state: EditorState): { from: number; to: number } | null {
  const { selection, doc } = state;
  if (!(selection instanceof TextSelection) || selection.empty) return null;
  const { $from } = selection;
  const titleDepth = toggleTitleDepth($from);
  if (titleDepth === null) return null;
  const from = $from.before(titleDepth);
  const end = from + $from.node(titleDepth).nodeSize;
  if (selection.to >= end) return { from, to: selection.to };
  // The whole toggle: from the title's start to past the title, with nothing inline left after the selection. A
  // selection of the title's text alone is the title's, even when the body holds no text (a new toggle's empty
  // paragraph, a rule): the paste replaces the title and the toggle stays.
  if ($from.parentOffset > 0 || selection.to <= $from.end()) return null;
  let inline = false;
  doc.nodesBetween(selection.to, end, node => { if (node.isInline) inline = true; return !inline; });
  return inline ? null : { from, to: end };
}

/**
 * Removes the block at `pos` when the deletion emptied it: the first textblock down its first children is empty,
 * and it goes with every wrapper that held only it (a list item, then its list or quote if that is all it held),
 * as long as its parent may lose it (2026-12-08 spec, decision 2b). A list item's empty first paragraph with a
 * nested list after it stays, since a list item must start with a paragraph.
 */
function removeEmptiedHead(tr: Transaction, pos: number) {
  const chain: ProseNode[] = [];
  for (let node = tr.doc.nodeAt(pos); node; node = node.isTextblock ? null : node.firstChild) chain.push(node);
  const textblock = chain.at(-1);
  if (!textblock?.isTextblock || textblock.content.size) return;
  let top = chain.length - 1;
  while (top > 0 && chain[top - 1].childCount === 1) top -= 1;
  const at = pos + top;
  const $at = tr.doc.resolve(at);
  if (!$at.parent.canReplace($at.index(), $at.index() + 1)) return;
  tr.delete(at, at + chain[top].nodeSize);
}

/** Whether `fragment` holds anything but whitespace and line breaks. */
function inlineHasContent(fragment: Fragment): boolean {
  let found = false;
  fragment.forEach(node => {
    if (node.isText ? Boolean(node.text!.trim()) : node.type.name !== 'hardbreak') found = true;
  });
  return found;
}

const LIST_PARTS = new Set(['bullet_list', 'ordered_list', 'list_item']);

/**
 * The title and remaining blocks of a toggle that is the first block of a slice inside a list item (the
 * wrapper the copy began at). A list item cannot keep a toggle as its first block (it starts with a
 * paragraph), and the copy's title is its context: its text becomes the head and its body, with whatever
 * followed it, becomes the rest (2026-12-08 spec, decision 5). Null elsewhere, including a toggle at the
 * slice root (a whole pasted toggle is a block and goes to the body with its title, decision 3) and one
 * inside a quote (a whole pasted quote stays one).
 */
function cutNestedToggleTitle(content: Fragment, root = true): { head: ProseNode; rest: Fragment } | null {
  const first = content.firstChild;
  if (!first || first.isLeaf || first.isTextblock) return null;
  if (first.type.name === 'details') {
    if (root) return null;
    const title = first.firstChild;
    if (title?.type.name !== 'details_summary' && title?.type.name !== 'details_heading') return null;
    const body = first.lastChild;
    if (body?.type.name !== 'details_body') return null;
    const head = title.type.name === 'details_summary'
      ? first.type.schema.nodes.paragraph.create(null, title.content)
      : title.content.firstChild;
    if (!head) return null;
    return { head, rest: body.content.append(content.cut(first.nodeSize)) };
  }
  if (!LIST_PARTS.has(first.type.name)) return null;
  const inner = cutNestedToggleTitle(first.content, false);
  if (!inner) return null;
  return { head: inner.head, rest: inner.rest.append(content.cut(first.nodeSize)) };
}

/**
 * Routes a paste whose selection starts inside a toggle's title, and does not cross the toggle, into that toggle:
 * the first textblock becomes the title's text at the caret, and the blocks after it go to the top of the body,
 * in one transaction. The toggle is never split and the body is never replaced (2026-12-08 spec, decisions 2–5).
 *
 * Answers false only when ProseMirror's own paste (or Markdown's replace) does what this would, as on `main`: an
 * unchanged open single paragraph over a selection inside the title (decision 2a). A single textblock is inline
 * content for the title whatever the slice's open ends, so a closed paragraph runs in too, written here.
 * Everything else in a title is owned, including a paste that carries nothing (swallowed: an empty paragraph must
 * not split the toggle) and one whose transactions cannot be made valid (swallowed rather than left to
 * ProseMirror's own paste, which is exactly the split). A toggle list's title with a first textblock holding a
 * wikilink sends that block whole to the body, because a summary holds text and the link mark only: the node
 * cannot live there, and written as text it would lose its edge.
 */
export function pasteBlocksIntoTitle(view: EditorView, slice: Slice): boolean {
  const { state } = view;
  const { selection, schema } = state;
  if (!(selection instanceof TextSelection)) return false;
  const { $from } = selection;
  const titleDepth = toggleTitleDepth($from);
  if (titleDepth === null) return false;
  // A selection that reaches past the toggle is the crossing selection's (decision 6), not this one's.
  if (selectionCrossesToggleTitle(state)) return false;
  // A selection that ends in the body is deleted without joining the body's rest into the title (decision 2b).
  const inTitle = selection.to <= $from.end();
  const closed = prepareSlice(slice);
  const depth = cutDepth(closed.content, closed.openStart);
  const cut = cutHead(closed.content, depth);
  let head = cut?.head ?? null;
  let rest = cut ? cut.rest : closed.openStart > 0 ? dropEmptyHead(closed.content) : closed.content;
  // A copy that began at a toggle inside a wrapper (a list item) arrives with that toggle as the wrapper's
  // first block, which no list item can hold. Its title text is the copy's context: take it as the head and
  // the toggle's body as the rest, dropping the wrapper (decision 5).
  if (!cut) {
    const nested = cutNestedToggleTitle(closed.content);
    if (nested) { head = nested.head; rest = nested.rest; }
  }
  // A toggle list's title is `text*`: a wikilink cannot be a node there, and written as text in `<summary>`
  // the link index would not count it. That block goes to the body as its own paragraph, link and marks intact.
  if (head && $from.parent.type.name === 'details_summary' && head.content.content.some(node => node.type.name === 'wiki_link')) {
    rest = Fragment.from(schema.nodes.paragraph.create(null, head.content)).append(rest);
    head = null;
  }
  const blocks = fillClosedEnds(asBodyBlocks(rest, schema));
  const line = head ? inlineLine(Fragment.from(head), schema, $from.parent) : [];
  // Nothing to write anywhere: an empty paragraph (and the empty paragraph an HTML table with only a header
  // row parses to) must not insert a block at a title position. Over a caret the document is unchanged;
  // over a selection it is deleted, as pasting nothing does.
  if (!line.length && !blocks.size) {
    if (!selection.empty) view.dispatch(deleteSelectionInTitle(state).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
  }
  // A single paragraph whose inline content can live on one title line runs in at the caret (decision 2a). A hard
  // break or an image cannot: the fitter writes the break as a space and the image as its alt text (decision 4).
  // A summary-first wikilink is already on the body above, and a heading title keeps its link.
  const runsIn = inTitle
    && head?.type.name === 'paragraph'
    && !blocks.size
    && depth === 0
    && !head.content.content.some(node => node.type.name === 'hardbreak' || node.type.name === 'image');
  if (runsIn) {
    // A summary stores a link only where it can write it: never leave ProseMirror's own paste to add a
    // mark the writer would silently drop (a `tel:` link, say). The inline path below filters it.
    let unrepresentableLink = false;
    if ($from.parent.type.name === 'details_summary') {
      head!.content.forEach(node => {
        if (node.marks.some(mark => mark.type.name === 'link' && !summaryHrefAllowed(String(mark.attrs.href ?? '')))) unrepresentableLink = true;
      });
    }
    // Unchanged and open at both ends: ProseMirror's own paste (or Markdown's replace) runs it in, as on `main`.
    if (!unrepresentableLink && closed === slice && slice.openStart > 0 && slice.openEnd > 0) return false;
    // Closed (`0 0`), or changed by `prepareSlice` (a trailing newline's empty paragraph, a table cell around
    // it): ProseMirror would place it as a block and split the toggle. Its inline content is written here, as it
    // is, with only the marks the title allows.
    const inline: ProseNode[] = [];
    head!.content.forEach(node => inline.push(node.mark(summaryAllowedMarks($from.parent.type, node.marks))));
    dispatchIfValid(view, () => state.tr.replaceSelection(new Slice(Fragment.fromArray(inline), 0, 0)));
    return true;
  }
  const build = (bodyOnly: boolean) => () => {
    const tr = deleteSelectionInTitle(state);
    const at = toggleTitleDepth(tr.selection.$from);
    if (at === null) return null;
    if (!bodyOnly && line.length) tr.replaceSelection(new Slice(Fragment.from(line), 0, 0));
    const start = tr.selection.$from.before(at);
    const toggle = tr.doc.nodeAt(start)!;
    const bodyStart = start + 1 + toggle.firstChild!.nodeSize + 1;
    const inserted = bodyOnly ? fillClosedEnds(asBodyBlocks(closed.content, schema)) : blocks;
    if (inserted.size) {
      tr.setNodeMarkup(start, undefined, { ...toggle.attrs, open: true }).insert(bodyStart, inserted);
      // The body block the selection ended in, emptied by the deletion, held only selected text: the pasted
      // blocks take its place.
      const after = bodyStart + inserted.size;
      if (!inTitle) removeEmptiedHead(tr, after);
      tr.setSelection(Selection.near(tr.doc.resolve(after), -1));
    }
    return tr;
  };
  // The body-only form is the net when the title insertion cannot be built valid; the final swallow is the
  // net under that, because ProseMirror's own paste is the split this removes.
  dispatchIfValid(view, build(false), build(true));
  return true;
}

/**
 * Every textblock of `content` as a block of its own: a code block as it is, any other as a paragraph of its inline
 * content. The last resort of a crossing paste, which can always be placed and keeps every character.
 */
function textBlocks(content: Fragment, schema: Schema): ProseNode[] {
  const { paragraph } = schema.nodes;
  const out: ProseNode[] = [];
  content.descendants(node => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code === true) out.push(node);
    else {
      const inline: ProseNode[] = [];
      node.content.forEach(child => inline.push(child.mark(paragraph.allowedMarks(child.marks))));
      out.push(paragraph.create(null, inline));
    }
    return false;
  });
  return out;
}

/**
 * Replaces a selection that starts in a toggle's title and ends at or past its toggle's end with the title's
 * prefix (as its own paragraph, or a heading of the same level) followed by the pasted blocks, at the toggle's
 * block boundary, in one transaction. Nothing is fitted into the deleted title: that is what left an empty
 * toggle ahead of the paste (2026-12-08 spec, decision 6). Not conditioned on the slice holding a toggle: a
 * list, a heading, a table or several paragraphs over this selection all take this path. The open context a copy
 * carries is resolved as for a toggle's body: an open list or quote stays one, a table the copy began inside is
 * its cells' paragraphs, a toggle's body context is its blocks. The prefix and what follows the selection's end
 * stay blocks of their own, never joined to the paste.
 */
export function pasteAcrossToggleTitle(view: EditorView, slice: Slice): boolean {
  const { state } = view;
  const { selection, schema } = state;
  const crossing = toggleCrossing(state);
  if (!crossing) return false;
  const { $from } = selection;
  const title = $from.parent;
  let prefix: ProseNode | null = null;
  if (title.type.name === 'heading') {
    const inline = title.content.cut(0, $from.parentOffset);
    if (inlineHasContent(inline)) prefix = schema.nodes.heading.create({ level: title.attrs.level }, inline);
  } else if (title.type.name === 'details_summary') {
    // A summary keeps its link: the prefix becomes a paragraph, which allows every mark a summary could hold.
    const inline = marksAs(title.content.cut(0, $from.parentOffset), schema.nodes.paragraph);
    if (inlineHasContent(inline)) prefix = schema.nodes.paragraph.create(null, inline);
  } else {
    const text = title.textBetween(0, $from.parentOffset);
    if (text.trim()) prefix = schema.nodes.paragraph.create(null, schema.text(text));
  }
  const closed = prepareSlice(slice);
  // Pasting nothing deletes the selection only, as ProseMirror does, in one undo step.
  // Pasting nothing replaces the range with the prefix alone, in one undo step: as for any slice, nothing below the
  // toggle is joined into what is left of it. Where that leaves no block at all, an empty line takes the toggle's place.
  if (closed.content.size === 0) {
    const replace = (nodes: ProseNode[]) => () => state.tr.replaceWith(crossing.from, crossing.to, nodes);
    dispatchIfValid(view, replace(prefix ? [prefix] : []), replace([prefix ?? schema.nodes.paragraph.create()]));
    return true;
  }
  const build = (textOnly: boolean) => () => {
    const blocks = textOnly ? textBlocks(closed.content, schema) : [...fillClosedEnds(asBodyBlocks(closed.content, schema)).content];
    const nodes = prefix ? [prefix, ...blocks] : blocks;
    const tr = state.tr.replaceWith(crossing.from, crossing.to, nodes);
    const end = crossing.from + nodes.reduce((size, node) => size + node.nodeSize, 0);
    tr.setSelection(Selection.near(tr.doc.resolve(end), 1));
    return tr;
  };
  dispatchIfValid(view, build(false), build(true));
  return true;
}

/**
 * A toggle pasted or dropped into a tight list item would be written without blank lines around it and read
 * back as raw HTML in a paragraph; its item goes loose, as a block put there by a list command makes it
 * (2026-11-21 list commands spec, "A block put inside a list item makes that item loose"). Loosens the items of
 * `tr.doc` in `tr` itself, and answers whether it did.
 */
function loosenItemsHoldingToggles(tr: Transaction): boolean {
  const items: number[] = [];
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'list_item' && !node.attrs.spread) {
      let holdsToggle = false;
      node.forEach(child => { if (child.type.name === 'details') holdsToggle = true; });
      if (holdsToggle) items.push(pos);
    }
    return !node.isTextblock;
  });
  for (const pos of items) tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, spread: true });
  return items.length > 0;
}

const pasted = (tr: Transaction) => tr.docChanged && (tr.getMeta('uiEvent') === 'paste' || tr.getMeta('uiEvent') === 'drop');

/**
 * What the plugin appends to a change: a toggle heading's title put back, and after a paste or drop the items that
 * hold a toggle made loose. A plugin is not offered its own appended transaction, so both go in one: a paste that
 * took a title (and so was restored) still loosens the item it put a toggle into.
 */
function appendAfterChange(trs: readonly Transaction[], oldState: EditorState, newState: EditorState): Transaction | null {
  const restored = restoreToggleHeadingTitles(trs, oldState.doc, newState);
  let tr = restored;
  let changed = Boolean(restored);
  // Restore and loosen first, then normalize on that same transaction/doc, so every position is current. Every
  // non-history change runs it: a paste, a drop, clipboard HTML, a command or a keyed mark change, not only paste.
  if (trs.some(pasted)) {
    const target = tr ?? newState.tr;
    if (loosenItemsHoldingToggles(target)) { tr = target; changed = true; }
  }
  if (!trs.some(isHistoryTransaction) && trs.some(change => change.docChanged)) {
    const target = tr ?? newState.tr;
    if (normalizeSummaryLinks(target)) { tr = target; changed = true; }
  }
  return changed ? tr! : null;
}

// The native disclosure owns its visual state; reflect the user's click in the document so
// save/undo agree with it. Clicking summary text edits it; only its chevron toggles.
const interaction = $prose(() => new Plugin({
  // A toggle heading of level 4–6 would be written as text the reader does not draw (toggle heading spec,
  // decision 4): Milkdown's `Mod-Alt-4` or a typed `####` there is refused rather than saved.
  filterTransaction: tr => !tr.docChanged || toggleHeadingLevelsValid(tr.doc),
  appendTransaction: appendAfterChange,
  props: {
    transformPasted: closePastedToggles,
    // A toggle pasted where it cannot be placed as a block is not pasted as one (Follow-up fixes 4):
    // - In a table cell or header, a toggle cannot fit; ProseMirror would lift it out and split the table
    //   in two. Its text is pasted into the cell instead, on one line, so the table stays whole. A paste
    //   with no toggle in a cell is ProseMirror's own and must remain so.
    // - In a toggle's title, the first textblock becomes the title's text and the blocks after it go to
    //   the top of the body (`pasteBlocksIntoTitle`); a selection that reaches past the toggle is replaced
    //   at its block boundary (`pasteAcrossToggleTitle`). Neither ever splits the toggle or leaves it with
    //   an empty title because the paste was fitted at the old title's position (2026-12-08 spec).
    handlePaste(view, event, slice) {
      if (!view.editable) return false;
      const { selection, schema } = view.state;
      // A lone web address in plain text is the link paste's wherever it would take it, a trailing newline or
      // not: it links the selected words, as on `main` (2026-12-08 spec, decision 10).
      const data = event.clipboardData;
      if (data && !data.getData('text/html') && pastedUrl(data.getData('text/plain')) && urlPasteLinks(view.state)) return false;
      const { $from } = selection;
      if (containsToggle(slice.content)) {
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const name = $from.node(depth).type.name;
          if (name !== 'table_cell' && name !== 'table_header') continue;
          // A cell selection is not a caret to write at: leave the table as it is.
          const line = inlineLine(slice.content, schema, $from.parent);
          // An invalid result is not dispatched, and the table is still not split by the default paste.
          if (selection instanceof TextSelection && line.length) dispatchIfValid(view, () => view.state.tr.replaceSelection(new Slice(Fragment.from(line), 0, 0)));
          return true;
        }
      }
      if (pasteAcrossToggleTitle(view, slice)) return true;
      return pasteBlocksIntoTitle(view, slice);
    },
    // Milkdown's `#…␣` heading rule adds the typed hashes to a heading's level. In a toggle heading's
    // title, a level past 3 is refused by the filter above, but the rule has already claimed the space,
    // so `### ` would leave `###Title`. Type it as text instead, space included (Follow-up fixes).
    // This plugin's props run before the input rules, which Milkdown adds after every prose plugin.
    handleTextInput(view, from, to, text) {
      const { $from } = view.state.selection;
      if (!/^\s$/.test(text) || from !== to || from !== $from.pos || $from.parent.type.name !== 'heading' || $from.depth < 2 || $from.node(-1).type.name !== 'details_heading') return false;
      const hashes = /^#+$/.exec($from.parent.textBetween(0, $from.parentOffset));
      if (!hashes || TOGGLE_HEADING_DEPTHS.has(Number($from.parent.attrs.level) + hashes[0].length)) return false;
      view.dispatch(view.state.tr.insertText(text, from, to));
      return true;
    },
    handleDOMEvents: {
      mousedown(view, event) {
        const target = event.target as HTMLElement;
        const summary = target.closest("summary");
        const disclosure = summary?.parentElement;
        if (event.button !== 0 || !summary || disclosure?.tagName !== "DETAILS" || !view.dom.contains(summary) || summary.closest('[contenteditable="false"]')) return false;
        // A link may start inside the chevron's strip: it is the link's press, not the chevron's.
        if (target.closest("a")) return false;
        if (event.clientX > summary.getBoundingClientRect().left + 20) return false;
        event.preventDefault();
        if (!view.editable) return true;
        const start = view.posAtDOM(disclosure, 0) - 1;
        const node = view.state.doc.nodeAt(start);
        if (node?.type.name !== "details") return false;
        const tr = view.state.tr.setNodeMarkup(start, undefined, { open: !node.attrs.open });
        tr.setSelection(TextSelection.near(tr.doc.resolve(start + 2)));
        view.dispatch(tr);
        view.focus();
        return true;
      },
      click(view, event) {
        const summary = (event.target as HTMLElement).closest("summary");
        if (!summary || !view.dom.contains(summary) || summary.closest('[contenteditable="false"]')) return false;
        // Native click toggling would bypass the document and undo history.
        event.preventDefault();
        return true;
      },
    },
    handleKeyDown(view, event) {
      const { $from } = view.state.selection;
      if (!view.editable || event.key !== 'Enter' || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;
      const depth = toggleTitleDepth($from);
      if (depth === null) return false;
      const start = $from.before(depth);
      const node = $from.node(depth);
      const tr = view.state.tr.setNodeMarkup(start, undefined, { open: true });
      tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1 + node.firstChild!.nodeSize + 2)));
      view.dispatch(tr.scrollIntoView());
      return true;
    },
  },
}));
export const detailsPlugins = [details, summary, headingSummary, body, interaction];
