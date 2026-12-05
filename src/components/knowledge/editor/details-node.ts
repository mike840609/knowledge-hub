type ElementData = { hName?: string; hProperties?: { open?: boolean } };
type MarkdownChild = { type?: string };
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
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
    getAttrs: dom => (dom as HTMLElement).querySelector(':scope > h1, :scope > h2, :scope > h3') ? {} : false,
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

// The native disclosure owns its visual state; reflect the user's click in the document so
// save/undo agree with it. Clicking summary text edits it; only its chevron toggles.
const interaction = $prose(() => new Plugin({
  // A toggle heading of level 4–6 would be written as text the reader does not draw (toggle heading spec,
  // decision 4): Milkdown's `Mod-Alt-4` or a typed `####` there is refused rather than saved.
  filterTransaction: tr => !tr.docChanged || toggleHeadingLevelsValid(tr.doc),
  props: {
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
