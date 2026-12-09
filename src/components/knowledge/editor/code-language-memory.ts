import { Mapping } from "@milkdown/kit/prose/transform";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { CARRIES_BLOCKS } from "./block-actions";

/** A fence's info word: what Markdown can keep after the backticks and read back as the language (live code block spec, decision 8). */
export const FENCE_WORD = /^[A-Za-z0-9+#._-]{1,32}$/;

const KEY = "kh:code-language";

/** The language last chosen in this browser, `""` for none (decision 14). Only a fence word is read back: it is written into a document. */
export function rememberedCodeLanguage(): string {
  try {
    const value = localStorage.getItem(KEY) ?? "";
    return FENCE_WORD.test(value) ? value : "";
  } catch {
    return "";
  }
}

/** Remembers a language chosen; `""` is Plain text, and is remembered too. */
export function rememberCodeLanguage(language: string): void {
  if (language !== "" && !FENCE_WORD.test(language)) return;
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // Storage refused (a private window, blocked site data): the next block starts with none, as before.
  }
}

/**
 * Decision 14: a code block the writer has just made, empty and with the caret in it, takes the language chosen last;
 * one made with a language (` ```py ` then Enter or a space) is that choice. A block that was a code block before the
 * change (one emptied, one whose language was set to none), a block moved or duplicated, a paste and an undo are none of this.
 */
export const codeLanguageMemory = () => new Plugin({
  key: new PluginKey("khCodeLanguageMemory"),
  appendTransaction(transactions, previous, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    if (transactions.some(tr => tr.getMeta("uiEvent") === "paste" || tr.getMeta("uiEvent") === "drop" || tr.getMeta("history$") || tr.getMeta(CARRIES_BLOCKS))) return null;
    const { $head } = state.selection;
    const block = $head.parent;
    if (block.type.name !== "code_block" || block.content.size !== 0) return null;
    const at = $head.before();
    const before = previous.doc.nodeAt(new Mapping(transactions.flatMap(tr => tr.mapping.maps)).invert().map(at, 1));
    if (before?.type === block.type) return null;
    const language = String(block.attrs.language ?? "");
    if (language) {
      rememberCodeLanguage(language);
      return null;
    }
    const remembered = rememberedCodeLanguage();
    return remembered ? state.tr.setNodeMarkup(at, undefined, { ...block.attrs, language: remembered }) : null;
  },
});
