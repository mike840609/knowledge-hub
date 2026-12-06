type ElementData = { hName?: string; hProperties?: { open?: boolean } };
type MarkdownChild = { type?: string };
import { Fragment, type Node as ProseNode, type Schema, Slice } from '@milkdown/kit/prose/model';
import { isHistoryTransaction } from '@milkdown/kit/prose/history';
import type { EditorView } from '@milkdown/kit/prose/view';
import { type EditorState, Plugin, Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import { Mapping } from '@milkdown/kit/prose/transform';
import { $node, $prose, $remark } from '@milkdown/kit/utils';
import { remarkDetailsSubset, TOGGLE_HEADING_CLASS, TOGGLE_HEADING_DEPTHS } from '@/shared/markdown/remark-html-subset';
import { escapeSummaryText, toggleTitleDepth } from './details-toggle';

const isSummary = (node: { type: string; data?: unknown }) => node.type === 'khElement' && (node.data as ElementData | undefined)?.hName === 'summary';
/** A summary that holds a heading is a toggle heading's (docs/superpowers/specs/2026-12-05-toggle-heading-design.md). */
const holdsHeading = (node: { children?: MarkdownChild[] }) => node.children?.[0]?.type === 'heading';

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
        state.addNode('html', undefined, `${opening}\n<summary>${escapeSummaryText(title.textContent)}</summary>`);
      }
      state.next(node.lastChild!.content);
      state.addNode('html', undefined, '</details>');
    },
  },
}));
const summary = $node('details_summary', () => ({
  content: 'text*', marks: '', defining: true,
  parseDOM: [{ tag: 'summary' }],
  toDOM: () => ['summary', { class: 'kh-focus-ring', 'data-placeholder': 'Details' }, 0],
  parseMarkdown: {
    match: node => isSummary(node) && !holdsHeading(node),
    runner: (state, node, type) => {
      state.openNode(type);
      const text = (node.children ?? []).map(child => String(child.value ?? "")).join("");
      if (text) state.addText(text);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === 'details_summary',
    runner: (state, node) => { state.addNode('html', undefined, `<summary>${escapeSummaryText(node.textContent)}</summary>`); },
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
      const text = title.textContent ? state.schema.text(title.textContent) : undefined;
      repairs.push({ pos: end.pos - now!.nodeSize + 1, size: title.nodeSize, title: details_heading.create(null, heading.create(was.firstChild!.attrs, text)) });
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
 * heading's title (a toggle list's title is given only the text of a block that has none in it).
 */
function inlineLine(content: Fragment, schema: Schema, parent: ProseNode): ProseNode[] {
  const out: ProseNode[] = [];
  const add = (node: ProseNode, marks = node.marks) => out.push(node.mark(parent.type.allowedMarks(marks)));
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
 * answers whether it did. A paste this plugin takes over must never leave a document the schema rejects, whatever
 * the clipboard held: when what it built is not valid (or cannot be built) nothing is dispatched, and the paste goes
 * the way ProseMirror's own does, which fits what it inserts to the schema.
 */
function dispatchIfValid(view: EditorView, build: () => Transaction | null): boolean {
  let tr: Transaction | null;
  try {
    tr = build();
    tr?.doc.check();
  } catch {
    return false;
  }
  if (!tr) return false;
  view.dispatch(tr.setMeta('uiEvent', 'paste').scrollIntoView());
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
  if (!trs.some(pasted)) return restored;
  const tr = restored ?? newState.tr;
  return loosenItemsHoldingToggles(tr) || restored ? tr : null;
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
    //   in two. Its text is pasted into the cell instead, on one line, so the table stays whole.
    // - In a toggle's title, a toggle cannot stay in the title, and ProseMirror would split the toggle
    //   around it, leaving the body under a new toggle with no title. It goes to the top of the body
    //   instead, opened, as Enter in the title goes there. A paste that starts with open text keeps that
    //   text in the title, and the blocks after it go to the body. A paste with no toggle is none of this
    //   (Out of scope in the spec): it goes the way it does on `main`, Markdown parsing included.
    handlePaste(view, _event, slice) {
      if (!view.editable || !containsToggle(slice.content)) return false;
      const { selection, schema } = view.state;
      const { $from } = selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const name = $from.node(depth).type.name;
        if (name !== 'table_cell' && name !== 'table_header') continue;
        // A cell selection is not a caret to write at: leave the table as it is.
        const line = inlineLine(slice.content, schema, $from.parent);
        // An invalid result is not dispatched, and the table is still not split by the default paste.
        if (selection instanceof TextSelection && line.length) dispatchIfValid(view, () => view.state.tr.replaceSelection(new Slice(Fragment.from(line), 0, 0)));
        return true;
      }
      if (toggleTitleDepth($from) === null) return false;
      // A paste that starts open takes its first textblock, whichever block it came in, as the title's own
      // text; the blocks after it are what goes to the body. One that starts with a whole block puts all of it
      // there, and so does one open through a block with no textblock to take (`<ul><li>` cut before its item's
      // text): the lifting below makes blocks of what it holds.
      const cut = slice.openStart > 0 ? cutHead(slice.content, slice.openStart) : null;
      let head = cut?.head ?? null;
      let rest = cut ? cut.rest : slice.openStart > 0 ? dropEmptyHead(slice.content) : slice.content;
      // Open through a block that holds nothing to take and nothing to drop (a list item that starts with a
      // toggle: the copy began at its title): inserted as blocks it would be an item with no paragraph. ProseMirror's own paste fits it.
      if (slice.openStart > 0 && !cut && rest === slice.content) return false;
      // A toggle list's title is `text*`: a wikilink cannot be a node there, and written as text in `<summary>`
      // the link index would not count it. That text goes to the body as its own paragraph, link and marks intact.
      if (head && $from.parent.type.name === 'details_summary' && head.content.content.some(node => node.type.name === 'wiki_link')) {
        rest = Fragment.from(schema.nodes.paragraph.create(null, head.content)).append(rest);
        head = null;
      }
      const blocks = fillClosedEnds(asBodyBlocks(rest, schema));
      // No toggle past the title's text: ProseMirror's own paste takes it, as it does for any paste with none.
      if (!blocks.size || !containsToggle(blocks)) return false;
      return dispatchIfValid(view, () => {
        const tr = view.state.tr.deleteSelection();
        const depth = toggleTitleDepth(tr.selection.$from);
        // The selection reached out of the title (from its start, through the toggle and past it): deleting it
        // took the toggle with it, and there is no title to write at. The paste goes on as ProseMirror's own.
        if (depth === null) return null;
        const line = head ? inlineLine(Fragment.from(head), schema, tr.selection.$from.parent) : [];
        if (line.length) tr.replaceSelection(new Slice(Fragment.from(line), 0, 0));
        const start = tr.selection.$from.before(depth);
        const toggle = tr.doc.nodeAt(start)!;
        const bodyStart = start + 1 + toggle.firstChild!.nodeSize + 1;
        tr.setNodeMarkup(start, undefined, { ...toggle.attrs, open: true }).insert(bodyStart, blocks);
        return tr.setSelection(Selection.near(tr.doc.resolve(bodyStart + blocks.size), -1));
      });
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
