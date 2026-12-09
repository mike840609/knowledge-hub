import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

/**
 * What colours a code block, handed in once the highlighter's module has loaded (live code block spec, decisions 2-3).
 * This file imports no highlighter: the composer's first load must not reach it.
 */
export type CodeColour = {
  runs: (text: string, language: string) => { from: number; to: number; classes: string[] }[] | null;
  /** The reader's whole-document budget: blocks past it stay plain. */
  maxDocumentChars: number;
};

export const codeColourKey = new PluginKey<DecorationSet>("khCodeColour");

/** Sent with a transaction to colour the document again, as when the highlighter arrives. */
export const RECOLOUR = "recolour";

/**
 * Colours every code block as the reader does, as decorations: classes on spans around the text the document already
 * holds, so nothing becomes markup and the Markdown is untouched. One decoration per level of the highlighter's spans,
 * all on the same run, so the view nests them as the reader's `<span>`s nest (a rule such as
 * `.hljs-meta .hljs-keyword` reads them alike). A block's runs are kept by its language and text, so typing in one block
 * colours that block again and the others reuse theirs.
 */
export function codeColourPlugin(colour: () => CodeColour | undefined): Plugin<DecorationSet> {
  // ponytail: the whole document is walked on every change; map the old set and rebuild only touched blocks if that shows up in a profile.
  let cache = new Map<string, ReturnType<CodeColour["runs"]>>();
  const build = (doc: ProseNode): DecorationSet => {
    const given = colour();
    if (!given) return DecorationSet.empty;
    const decorations: Decoration[] = [];
    let spent = 0;
    doc.descendants((node, pos) => {
      if (node.type.name !== "code_block") return true;
      const text = node.textContent;
      const language = String(node.attrs.language ?? "");
      if (!language || spent + text.length > given.maxDocumentChars) return false;
      spent += text.length;
      const key = `${language}\n${text}`;
      let runs = cache.get(key);
      if (runs === undefined) {
        if (cache.size > 256) cache = new Map();
        runs = given.runs(text, language);
        cache.set(key, runs);
      }
      // Innermost level first: the view wraps a run in its decorations last to first, so this order nests them outermost out.
      for (const run of runs ?? []) for (let level = run.classes.length - 1; level >= 0; level--) decorations.push(Decoration.inline(pos + 1 + run.from, pos + 1 + run.to, { nodeName: "span", class: run.classes[level] }));
      return false;
    });
    return DecorationSet.create(doc, decorations);
  };
  return new Plugin<DecorationSet>({
    key: codeColourKey,
    state: {
      init: (_, state) => build(state.doc),
      apply: (tr, previous, _, state) => (tr.docChanged || tr.getMeta(codeColourKey) === RECOLOUR ? build(state.doc) : previous),
    },
    props: { decorations: state => codeColourKey.getState(state) },
  });
}
