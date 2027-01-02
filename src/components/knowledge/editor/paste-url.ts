import { PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import { withoutImageWidth } from "@/lib/image-sizes";
import { summaryHrefAllowed } from "@/shared/markdown/summary-html";

const PASTED_URL = /^https?:\/\/\S+$/i;

/** The link paste's plugin (`selection-toolbar.ts`): a paste is left to it only in an editor that has it. */
export const pasteUrlKey = new PluginKey("khPasteUrlOverSelection");

/**
 * The web address a plain-text paste is, if it is one: a single http(s) URL with no whitespace inside it, after
 * trimming (a copied address often ends in a newline). The link paste (`selection-toolbar.ts`) and the toggle
 * plugin, which leaves such a paste to it, read this one test (2026-12-08 toggle-title paste spec, decision 10).
 */
export function pastedUrl(text: string): string | null {
  const trimmed = withoutImageWidth(text.trim());
  if (!PASTED_URL.test(trimmed)) return null;
  try { new URL(trimmed); } catch { return null; }
  return trimmed;
}

/**
 * Whether a textblock in the selection — or, for a caret, its parent — is a toggle list's summary.
 * A summary's href policy is stricter than a paragraph's (decision 6).
 */
export function summaryInSelection(state: EditorState): boolean {
  const { selection } = state;
  if (selection.empty) return selection.$from.parent.type.name === "details_summary";
  let found = false;
  state.doc.nodesBetween(selection.from, selection.to, (node) => {
    if (node.isTextblock && node.type.name === "details_summary") found = true;
    return !found;
  });
  return found;
}

/**
 * The href a summary may store for a pasted address, or null. A summary writes `<a href>` only for
 * what `summaryHrefAllowed` accepts; an address it refuses only because of a backslash or a C0
 * control character is retried in the form a browser would fetch (`https://e/a\\b` →
 * `https://e/a/b`). An ordinary address is kept exactly as pasted.
 */
export function summaryPastedHref(text: string): string | null {
  if (summaryHrefAllowed(text)) return text;
  try {
    const normalized = new URL(text).href;
    return summaryHrefAllowed(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

/**
 * Whether the link paste takes an address pasted over the current selection: at a caret, where the text may
 * carry a link and no code mark is in force (it pastes a link to itself); over a selection, when a textblock in
 * it may carry a link (it links the selection, as the Link button does).
 */
export function urlPasteLinks(state: EditorState): boolean {
  const type = state.schema.marks.link;
  if (!type || !pasteUrlKey.get(state)) return false;
  const { selection } = state;
  if (selection.empty) {
    const marks = state.storedMarks ?? selection.$from.marks();
    return selection.$from.parent.type.allowsMarkType(type) && !marks.some((mark) => mark.type.spec.code === true || mark.type.name === "inlineCode");
  }
  let allowed = false;
  state.doc.nodesBetween(selection.from, selection.to, (node) => {
    if (node.isTextblock && node.type.allowsMarkType(type)) allowed = true;
  });
  return allowed;
}
