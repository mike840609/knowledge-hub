import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";

type Runs = { from: number; to: number; classes: string[] }[] | null;

/**
 * What colours a code block, handed in once the highlighter's module has loaded (live code block spec, decisions 2-3).
 * This file imports no highlighter: the composer's first load must not reach it.
 */
export type CodeColour = {
  runs: (text: string, language: string) => Runs;
  /** What the reader spends of its document budget on a block, or `null` where it passes the block by without spending. */
  cost: (text: string, language: string) => number | null;
  /** The reader's whole-document budget: blocks past it stay plain. */
  maxDocumentChars: number;
};

type ColourState = { set: DecorationSet; stale: boolean };

export const codeColourKey = new PluginKey<ColourState>("khCodeColour");

/** Sent with a transaction to colour the document again, as when the highlighter arrives. */
export const RECOLOUR = "recolour";

/** How long typing must pause before a block typed in is coloured again. */
export const RECOLOUR_AFTER_MS = 150;

/**
 * Colours every code block as the reader does, as decorations: classes on spans around the text the document already
 * holds, so nothing becomes markup and the Markdown is untouched. One decoration per level of the highlighter's spans,
 * all on the same run, so the view nests them as the reader's `<span>`s nest (a rule such as
 * `.hljs-meta .hljs-keyword` reads them alike).
 *
 * A block's runs are kept by its node: an untouched block is the same node after a change and reuses them. A block
 * typed in is a new node; it keeps its old colour, moved with the edit, until typing pauses, so no keystroke waits on
 * the highlighter (decision 3). Nor does it while an input method is composing.
 */
export function codeColourPlugin(colour: () => CodeColour | undefined): Plugin<ColourState> {
  const cache = new WeakMap<ProseNode, Runs>();
  const build = (doc: ProseNode, previous?: DecorationSet): ColourState => {
    const given = colour();
    if (!given) return { set: DecorationSet.empty, stale: false };
    const decorations: Decoration[] = [];
    let stale = false;
    let spent = 0;
    doc.descendants((node, pos) => {
      if (node.type.name !== "code_block") return true;
      const text = node.textContent;
      const language = String(node.attrs.language ?? "");
      // The reader's order: a block it passes by costs nothing; one it tries costs what it costs, coloured or not.
      const cost = given.cost(text, language);
      if (cost === null || spent + cost > given.maxDocumentChars) return false;
      spent += cost;
      let runs = cache.get(node);
      if (runs === undefined && previous) {
        stale = true;
        decorations.push(...previous.find(pos + 1, pos + node.nodeSize - 1));
        return false;
      }
      if (runs === undefined) {
        runs = given.runs(text, language);
        cache.set(node, runs);
      }
      // Innermost level first: the view wraps a run in its decorations last to first, so this order nests them outermost out.
      for (const run of runs ?? []) for (let level = run.classes.length - 1; level >= 0; level--) decorations.push(Decoration.inline(pos + 1 + run.from, pos + 1 + run.to, { nodeName: "span", class: run.classes[level] }));
      return false;
    });
    return { set: DecorationSet.create(doc, decorations), stale };
  };
  return new Plugin<ColourState>({
    key: codeColourKey,
    state: {
      init: (_, state) => build(state.doc),
      apply: (tr, previous, _, state) => tr.getMeta(codeColourKey) === RECOLOUR ? build(state.doc)
        : tr.docChanged ? build(state.doc, previous.set.map(tr.mapping, tr.doc))
          : previous,
    },
    props: { decorations: state => codeColourKey.getState(state)?.set },
    view: () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const later = (view: EditorView) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (view.composing) later(view);
          else if (codeColourKey.getState(view.state)?.stale) view.dispatch(view.state.tr.setMeta(codeColourKey, RECOLOUR));
        }, RECOLOUR_AFTER_MS);
      };
      return {
        update: view => { if (codeColourKey.getState(view.state)?.stale) later(view); },
        destroy: () => clearTimeout(timer),
      };
    },
  });
}
