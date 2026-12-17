import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

/**
 * Find and replace in the rendered editor (2026-11-26 spec). The plugin owns what is found (matches, the current
 * one, the highlights); `find-bar.tsx` draws the bar from the controller's snapshot. Neither reaches the document
 * except through ordinary transactions, so a replacement is an edit like any other.
 */
export type FindMatch = { from: number; to: number };
type FindState = { scope: FindMatch | null; inSelection: boolean; open: boolean; query: string; matchCase: boolean; matches: FindMatch[]; truncated: boolean; current: number };
type FindMeta = { inSelection?: boolean; open?: boolean; query?: string; matchCase?: boolean; current?: number; after?: number; results?: ReturnType<typeof findMatches> };

/** Past this many the rest are not kept: the count says "1000+". */
export const FIND_MATCH_LIMIT = 1000;
/** A selection longer than this, or over two lines, is not a word the writer is looking for. */
const PREFILL_LIMIT = 200;
/** Stands for every non-text inline node (a wikilink, a hard break, an image): one position, never matched. */
const BARRIER = "￼";

const key = new PluginKey<FindState>("khFindReplace");
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const idle: FindState = { scope: null, inSelection: false, open: false, query: "", matchCase: false, matches: [], truncated: false, current: 0 };

/** Matches in each textblock's own text; none spans two blocks, and none crosses or enters a non-text inline node. */
export function findMatches(doc: ProseNode, query: string, matchCase: boolean, scope: FindMatch | null = null): { matches: FindMatch[]; truncated: boolean } {
  const needle = query.split(BARRIER).join("");
  const matches: FindMatch[] = [];
  if (!needle) return { matches, truncated: false };
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "gu" : "giu");
  let truncated = false;
  const { from, to } = scope ?? { from: 0, to: doc.content.size };
  doc.nodesBetween(from, to, (node, pos) => {
    if (truncated) return false;
    if (!node.isTextblock) return true;
    // Clip before matching so an overlapping hit outside the selection cannot hide a valid one inside it.
    const start = Math.max(from, pos + 1);
    const end = Math.min(to, pos + 1 + node.content.size);
    const text = node.textBetween(start - pos - 1, end - pos - 1, undefined, BARRIER);
    pattern.lastIndex = 0;
    for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
      if (matches.length >= FIND_MATCH_LIMIT) { truncated = true; break; }
      matches.push({ from: start + found.index, to: start + found.index + found[0].length });
    }
    return false;
  });
  return { matches, truncated };
}

/** The index of the first match starting at or after `pos`; the first match when none does (wrapping). */
const firstFrom = (matches: FindMatch[], pos: number) => Math.max(0, matches.findIndex(match => match.from >= pos));

export type FindKeyAction = "open" | "openReplace" | "next" | "previous";
/** What a key does for the bar. Mod-G and Mod-Shift-G are the bar's only while it is open; the browser's otherwise. */
export function findKeyAction(event: KeyboardEvent, open: boolean): FindKeyAction | null {
  if (event.isComposing || event.keyCode === 229) return null;
  const mac = isMac();
  if (!(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return null;
  // By the character, except where it is not the letter: on a Mac Option-F types "ƒ", and a non-Latin layout types a
  // character above 127; then the physical key decides. Windows reports AltGr as Ctrl+Alt, and AltGr+F types "[" on
  // some layouts (ASCII, so never the physical key), which must reach the editor.
  const physical = (mac && event.altKey) || (event.key.charCodeAt(0) > 127 && !event.getModifierState?.("AltGraph"));
  const letter = physical && /^Key[FG]$/.test(event.code) ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
  if (event.altKey) return !event.shiftKey && letter === "f" ? "openReplace" : null;
  if (letter === "f" && !event.shiftKey) return "open";
  if (letter === "g" && open) return event.shiftKey ? "previous" : "next";
  return null;
}

export type FindSnapshot = {
  open: boolean; query: string; matchCase: boolean; replaceOpen: boolean; editable: boolean;
  canScope: boolean; inSelection: boolean;
  total: number; index: number; truncated: boolean;
  /** What the last Replace all did, until the writer searches or steps again. */
  notice: string;
  /** Counts up whenever the query field should take focus (opening, or Mod-F while open). */
  focusToken: number;
};

export type FindController = {
  /** The zero-height sticky anchor the bar is drawn into; the plugin keeps it at the top of the editor's host. */
  mount: HTMLElement;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => FindSnapshot;
  open: (options?: { replace?: boolean }) => void;
  close: () => void;
  setQuery: (query: string, typing?: boolean) => void;
  flushQuery: () => void;
  setInSelection: (inSelection: boolean) => void;
  setMatchCase: (matchCase: boolean) => void;
  setReplaceOpen: (open: boolean) => void;
  step: (direction: 1 | -1) => void;
  replace: (text: string) => void;
  replaceAll: (text: string) => void;
};

export function findReplace(): { plugin: ReturnType<typeof $prose>; controller: FindController } {
  const mount = document.createElement("div");
  mount.className = "kh-find-anchor";
  mount.hidden = true;
  let view: EditorView | null = null;
  let replaceOpen = false;
  let notice = "";
  let focusToken = 0;
  const listeners = new Set<() => void>();
  /** What the bar was showing; a new EditorState (a whole-document replace) starts from it, not from closed. */
  let kept: Pick<FindState, "open" | "query" | "matchCase"> & { from: number } = { ...idle, from: 0 };
  /** The range the bar last selected: only that is ours to collapse, never a selection the writer made. */
  let ours: FindMatch | null = null;
  const stateOf = () => (view ? key.getState(view.state) ?? idle : idle);
  // Keep the current match in the DOM for centring. Dense results can be
  // painted without splitting a thousand text nodes on each input event.
  const paint = (find: FindState) => find.matches.length >= 100 && typeof Highlight !== "undefined"
    && typeof StaticRange !== "undefined" && typeof CSS !== "undefined" && !!CSS.highlights;
  const name = "kh-find-results";
  let painted: StaticRange[] = [];
  const clearPaint = () => {
    if (!painted.length) return;
    const group = CSS.highlights.get(name);
    for (const range of painted) group?.delete(range);
    if (!group?.size) CSS.highlights.delete(name);
    painted = [];
  };
  const updatePaint = () => {
    clearPaint();
    const find = stateOf();
    if (!view || !paint(find)) return;
    const group = CSS.highlights.get(name) ?? new Highlight();
    for (const match of find.matches) {
      if (match === find.matches[find.current]) continue;
      const start = view.domAtPos(match.from, 1);
      const end = view.domAtPos(match.to, -1);
      const range = new StaticRange({ startContainer: start.node, startOffset: start.offset, endContainer: end.node, endOffset: end.offset });
      group.add(range);
      painted.push(range);
    }
    CSS.highlights.set(name, group);
  };
  // Counting hits does not require a view transaction. Show the field and
  // count immediately, then select, scroll and paint once per typing burst.
  let pending: {
    preview: Pick<FindSnapshot, "query" | "index" | "total" | "truncated">;
    doc: ProseNode;
    state: FindState;
    results: ReturnType<typeof findMatches>;
  } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelQuery = () => {
    clearTimeout(timer);
    pending = undefined;
  };
  const flushQuery = () => {
    if (!pending) return;
    const { preview, doc, state, results } = pending;
    // Edits, scope changes and whole-document replacements invalidate offsets.
    if (!view || view.state.doc !== doc || stateOf() !== state) {
      controller.setQuery(preview.query);
      return;
    }
    cancelQuery();
    const current = firstFrom(results.matches, view.state.selection.from);
    const match = results.matches[current];
    // Apply decorations and the selected result together. A second transaction
    // would rebuild every StaticRange for the exact same set of dense results.
    const tr = view.state.tr.setMeta(key, { query: preview.query, current, results } satisfies FindMeta);
    if (match) tr.setSelection(TextSelection.create(doc, match.from, match.to));
    view.dispatch(tr);
    if (match) {
      ours = match;
      reveal();
    } else showCurrent();
    refresh();
  };
  const build = (): FindSnapshot => {
    const state = stateOf();
    return { canScope: !!state.scope, inSelection: state.inSelection, open: state.open, query: state.query, matchCase: state.matchCase, replaceOpen, editable: !!view?.editable, total: state.matches.length, index: state.current, truncated: state.truncated, notice, focusToken, ...pending?.preview };
  };
  let snapshot = build();
  const refresh = () => {
    // The bar's selection stops being ours once the writer (or an edit) moves it.
    if (view && ours && (view.state.selection.from !== ours.from || view.state.selection.to !== ours.to)) ours = null;
    if (view) {
      const { open, query, matchCase, matches, current, inSelection } = stateOf();
      // A new EditorState has no mapping for this range. Close a scoped search without broadening Replace all.
      kept = { open: open && !inSelection, query, matchCase, from: matches[current]?.from ?? 0 };
    }
    const next = build();
    mount.hidden = !next.open;
    if ((Object.keys(next) as (keyof FindSnapshot)[]).every(name => next[name] === snapshot[name])) return;
    snapshot = next;
    listeners.forEach(listener => listener());
  };
  const ensureMounted = () => {
    const host = view?.dom.parentElement;
    if (host && mount.parentElement !== host) host.prepend(mount);
  };
  const dispatchMeta = (meta: FindMeta) => { if (view) view.dispatch(view.state.tr.setMeta(key, meta)); };

  const select = (index: number) => {
    if (!view) return;
    const match = stateOf().matches[index];
    if (!match) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, match.from, match.to)).setMeta(key, { current: index } satisfies FindMeta));
    ours = match;
    reveal();
  };
  /** Centred, not ProseMirror's 5px margin: the pinned header and the bar itself cover the pane's top edge. */
  const reveal = () => { view?.dom.querySelector(".kh-find-current")?.scrollIntoView?.({ block: "center", inline: "nearest" }); };
  /** After a search: the current match is selected and shown, as it is in a browser's find. */
  const showCurrent = () => {
    if (stateOf().matches.length) { select(stateOf().current); return; }
    // Nothing found (a typo, a cleared query): an earlier match must not stay selected for the next keystroke to overwrite.
    if (!view || !ours) return;
    const { from, to } = view.state.selection;
    if (from === ours.from && to === ours.to) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(to), -1)));
    ours = null;
  };
  /** The marks at the match's start: replacing never changes what the text around it was written with. */
  const insert = (tr: Transaction, match: FindMatch, text: string) => {
    if (!text) { tr.delete(match.from, match.to); return; }
    const marks = tr.doc.resolve(match.from).nodeAfter?.marks ?? [];
    tr.replaceWith(match.from, match.to, tr.doc.type.schema.text(text, marks));
  };
  /** One transaction, closed off from the history group on both sides so a quick edit next to it is not merged in. */
  const commit = (change: (tr: Transaction) => void) => {
    if (!view) return;
    const tr = view.state.tr;
    change(tr);
    view.dispatch(closeHistory(tr));
    view.dispatch(closeHistory(view.state.tr));
  };

  const controller: FindController = {
    mount,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    flushQuery,
    open(options) {
      flushQuery();
      if (!view) return;
      ensureMounted();
      // A click that landed before the editor had focus is in the DOM's selection but not yet in the state's (ProseMirror
      // reads it at the next input); the search starts from the caret, so read it now.
      // ponytail: ProseMirror's internal DOMObserver.flush, no public equivalent; harmless if it is ever renamed.
      const observer = (view as unknown as { domObserver?: { forceFlush?: () => void; flush?: () => void } }).domObserver;
      observer?.forceFlush?.(); observer?.flush?.();
      const { selection, doc } = view.state;
      let query: string | undefined;
      const wasOpen = stateOf().open;
      // With the bar open, Mod-F refocuses the query the writer typed rather than overwriting it.
      if (selection instanceof TextSelection && !selection.empty && !stateOf().open) {
        const text = doc.textBetween(selection.from, selection.to, "\n", BARRIER);
        if (text.length <= PREFILL_LIMIT && !/[\n￼]/.test(text)) query = text;
      }
      if (options?.replace) replaceOpen = true;
      focusToken += 1;
      notice = "";
      dispatchMeta({ open: true, ...(query === undefined ? {} : { query }) });
      if (!wasOpen && stateOf().matches.length) select(stateOf().current);
      refresh();
    },
    close() {
      flushQuery();
      if (!view || !stateOf().open) return;
      const match = stateOf().matches[stateOf().current];
      const tr = view.state.tr.setMeta(key, { open: false } satisfies FindMeta);
      // The caret goes to the match only while the selection is still the bar's: not after the writer worked elsewhere.
      const { from, to } = view.state.selection;
      if (match && ours && from === ours.from && to === ours.to) tr.setSelection(TextSelection.create(view.state.doc, match.to)).scrollIntoView();
      ours = null;
      notice = "";
      view.dispatch(tr);
      view.focus();
      refresh();
    },
    setQuery(query, typing) {
      cancelQuery();
      notice = "";
      if (typing && query && view && view.state.doc.content.size >= 12000) {
        const state = stateOf();
        const doc = view.state.doc;
        const results = findMatches(doc, query, state.matchCase, state.inSelection ? state.scope : null);
        const preview = { query, total: results.matches.length, index: firstFrom(results.matches, view.state.selection.from), truncated: results.truncated };
        pending = { doc, state, results, preview };
        timer = setTimeout(flushQuery, 140);
      } else {
        dispatchMeta({ query });
        showCurrent();
      }
      refresh();
    },
    setInSelection(inSelection) {
      flushQuery();
      if (!stateOf().scope) return;
      notice = "";
      dispatchMeta({ inSelection });
      showCurrent();
      refresh();
    },
    setMatchCase(matchCase) { flushQuery(); notice = ""; dispatchMeta({ matchCase }); showCurrent(); refresh(); },
    setReplaceOpen(open) { replaceOpen = open; refresh(); },
    step(direction) {
      flushQuery();
      const { matches, current } = stateOf();
      if (!matches.length) return;
      notice = "";
      select((current + direction + matches.length) % matches.length);
      refresh();
    },
    replace(text) {
      flushQuery();
      if (!view?.editable) return;
      const match = stateOf().matches[stateOf().current];
      if (!match) return;
      notice = "";
      const owned = !!ours && view.state.selection.from === ours.from && view.state.selection.to === ours.to;
      commit(tr => { insert(tr, match, text); tr.setMeta(key, { after: match.from + text.length } satisfies FindMeta); });
      // The bar's own selection is now the replacement; with no match left it is collapsed, not left for a keystroke
      // to overwrite. A selection the writer made elsewhere stays theirs.
      ours = owned ? { from: view.state.selection.from, to: view.state.selection.to } : null;
      showCurrent();
      refresh();
    },
    replaceAll(text) {
      flushQuery();
      if (!view?.editable) return;
      const { matches, truncated } = stateOf();
      if (!matches.length) return;
      commit(tr => { for (let index = matches.length - 1; index >= 0; index -= 1) insert(tr, matches[index], text); });
      notice = `Replaced ${matches.length}${truncated ? ", more remain" : ""}`;
      refresh();
    },
  };

  let previous: { matches: FindMatch[]; current: number; set: DecorationSet } | undefined;
  const plugin = $prose(() => new Plugin<FindState>({
    key,
    state: {
      init: (_config, state) => {
        if (!kept.open || !kept.query) return { ...idle, open: kept.open, query: kept.query, matchCase: kept.matchCase };
        // The current match is the one at or after where it was: a newer revision does not retarget Replace.
        const { matches, truncated } = findMatches(state.doc, kept.query, kept.matchCase);
        return { ...idle, open: kept.open, query: kept.query, matchCase: kept.matchCase, matches, truncated, current: firstFrom(matches, kept.from) };
      },
      apply(tr, previous, _old, state) {
        const meta = tr.getMeta(key) as FindMeta | undefined;
        const search = meta?.inSelection !== undefined || meta?.open !== undefined || meta?.query !== undefined || meta?.matchCase !== undefined;
        let next = previous;
        if (meta) next = { ...previous, open: meta.open ?? previous.open, query: meta.query ?? previous.query, matchCase: meta.matchCase ?? previous.matchCase };
        // Capture before select() moves the editor selection to a match. Refocusing the bar keeps the same range.
        if (meta?.open === false) next = { ...next, scope: null, inSelection: false };
        else if (meta?.open && !previous.open) {
          const selection = state.selection;
          if (selection instanceof TextSelection && !selection.empty) next = { ...next, scope: { from: selection.from, to: selection.to } };
        } else if (next.scope && tr.docChanged) {
          // Keep replacements at either boundary inside the range. An emptied range must stay scoped.
          next = { ...next, scope: { from: tr.mapping.map(next.scope.from, -1), to: tr.mapping.map(next.scope.to, 1) } };
        }
        if (meta?.inSelection !== undefined && next.scope) next = { ...next, inSelection: meta.inSelection };
        if (!next.open || !next.query) return next.matches.length || next.current ? { ...next, matches: [], truncated: false, current: 0 } : next;
        if (!search && !tr.docChanged) return meta?.current === undefined ? next : { ...next, current: Math.min(meta.current, Math.max(0, next.matches.length - 1)) };
        const { matches, truncated } = meta?.results ?? findMatches(state.doc, next.query, next.matchCase, next.inSelection ? next.scope : null);
        let current: number;
        if (meta?.current !== undefined) current = Math.min(meta.current, Math.max(0, matches.length - 1));
        else if (meta?.after !== undefined) current = firstFrom(matches, meta.after);
        else if (search) current = firstFrom(matches, state.selection.from);
        else current = firstFrom(matches, tr.mapping.map(previous.matches[previous.current]?.from ?? 0));
        return { ...next, matches, truncated, current };
      },
    },
    props: {
      decorations(state) {
        const find = key.getState(state);
        if (!find?.open || !find.matches.length) {
          previous = undefined;
          return null;
        }
        const { matches, current } = find;
        if (previous?.matches === matches && previous.current === current) return previous.set;
        const visible = paint(find) ? [matches[current]] : matches;
        const set = DecorationSet.create(state.doc, visible.map(match => Decoration.inline(match.from, match.to, {
          class: match === matches[current] ? "kh-find-match kh-find-current" : "kh-find-match",
        })));
        previous = { matches, current, set };
        return set;
      },
      handleKeyDown(_view, event) {
        const action = findKeyAction(event, stateOf().open);
        if (!action) return false;
        event.preventDefault();
        if (action === "next" || action === "previous") controller.step(action === "next" ? 1 : -1);
        else controller.open({ replace: action === "openReplace" });
        return true;
      },
    },
    view: (editorView) => {
      view = editorView;
      ensureMounted();
      refresh();
      updatePaint();
      return {
        update() {
          refresh();
          // Other plugins can replace DOM nodes even on a metadata transaction.
          updatePaint();
        },
        // A whole-document replace recreates plugin views on the same EditorView: the subscription and the mount
        // (with the focused query field in it) must outlive this one. The host and the mount go with the editor.
        destroy() { cancelQuery(); clearPaint(); previous = undefined; view = null; },
      };
    },
  }));

  return { plugin, controller };
}
