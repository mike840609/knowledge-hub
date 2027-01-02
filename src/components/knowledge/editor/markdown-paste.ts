import { editorDocument, prepareMarkdown } from "./prepare-markdown";
import { closeHistory } from "@milkdown/kit/prose/history";
import { parserCtx } from "@milkdown/kit/core";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Fragment, Slice, type Mark, type Node as ProseNode, type Schema } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $inputRule, $prose } from "@milkdown/kit/utils";
import { pasteOverBlockRange, rangeBlocks } from "./block-range";
import { pasteBesideRow } from "./image-row-editing";
import { suppressPasteOptions, smartPaste } from "./smart-paste";
import { pasteSpreadsheet } from "./spreadsheet";
import { sanitizePastedLinks } from "./paste-links";
import { emptyAfterImageRejection, imagePolicyCtx } from "./paste-images";
import { FENCE_WORD } from "./code-language-memory";
import { pasteAcrossToggleTitle, pasteBlocksIntoTitle } from "./details-node";

/**
 * Plain text that reads as Markdown pastes as Markdown (2026-11-19 paste-and-links spec, decision 1).
 * A heading, list, quote, fence or table line, or an inline mark or `[text](url)`, is the sign; text
 * with none of them pastes as ProseMirror pastes text, one paragraph per line. Clipboard HTML keeps
 * its own path (`paste-html.ts`), except VS Code's, whose HTML is styled spans of the Markdown source.
 * The text goes through the editor's own parser, the one a document is opened with, so a `[[wikilink]]`
 * in it becomes the node and is written back as it was read.
 */
export const MARKDOWN_SIGN = /^(?:#{1,6}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t]|>|```|~~~|\|.*\|[ \t]*$)|\*\*[^*\s][^*\n]*\*\*|~~[^~\s][^~\n]*~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|!\[[^\]\n]*\](?:\([^\n)]*\)|\[[^\]\n]*\])/m;

function codeAt(state: EditorState): boolean {
  const { $from } = state.selection;
  const marks: readonly Mark[] = state.storedMarks ?? $from.marks();
  return $from.parent.type.spec.code === true || marks.some((mark) => mark.type.spec.code === true || mark.type.name === "inlineCode");
}

const inCell = (state: EditorState) => state.selection.$from.node(-1)?.type.spec.tableRole !== undefined;

/** Only let the capture handler defer a plain-text transfer when our Markdown parser will handle it. */
export function canPasteMarkdown(view: EditorView, data: DataTransfer, text = data.getData("text/plain")): boolean {
  if (!view.editable || view.composing || data.files?.length || text.includes("\t")) return false;
  if (["text/html", "text/uri-list", "vscode-editor-data"].some(type => data.types?.includes(type) || data.getData(type))) return false;
  return !codeAt(view.state) && !inCell(view.state) && MARKDOWN_SIGN.test(text);
}

/** A web address in running text, as GFM's autolink literal finds one: after a space, a `(` or the start, before trailing punctuation. */
const ADDRESS = /(^|[\s(])(https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]}])/g;

/** `text` cut at the web addresses in it (2026-11-20 decision 4): each address its own piece, `href` set, a `)` that closes a `(` inside it kept. */
export function splitAddresses(text: string): { text: string; href?: string }[] {
  const pieces: { text: string; href?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(ADDRESS)) {
    let url = match[2];
    const start = match.index + match[1].length;
    // `https://x.com/Foo_(bar)` keeps its `)`; the one in `(see https://x.com)` does not.
    let end = start + url.length;
    while (text[end] === ")" && url.split("(").length > url.split(")").length) { url += ")"; end += 1; }
    try { new URL(url); } catch { continue; }
    if (start > last) pieces.push({ text: text.slice(last, start) });
    pieces.push({ text: url, href: url });
    last = end;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}

/** The fragment with every address in plain text linked; code, a link already made, and a wikilink are left as they are. */
function linkAddresses(fragment: Fragment, schema: Schema): Fragment {
  const link = schema.marks.link;
  const nodes: ProseNode[] = [];
  fragment.forEach((node) => {
    if (node.isText) {
      if (!link || node.marks.some((mark) => mark.type === link || mark.type.spec.code === true || mark.type.name === "inlineCode")) { nodes.push(node); return; }
      for (const piece of splitAddresses(node.text!)) nodes.push(schema.text(piece.text, piece.href ? [...node.marks, link.create({ href: piece.href })] : node.marks));
    } else if (node.type.spec.code === true || node.isLeaf) nodes.push(node);
    else nodes.push(node.copy(linkAddresses(node.content, schema)));
  });
  return Fragment.fromArray(nodes);
}

/** VS Code's language modes whose fence word is another name (live code block spec, decision 13); `plaintext` has none. */
const VSCODE_FENCE: Record<string, string> = { typescriptreact: "tsx", javascriptreact: "jsx", shellscript: "bash", jsonc: "json", plaintext: "" };

/**
 * The fence word for code copied in VS Code, from the language it puts on the clipboard; `null` when the clipboard is not
 * VS Code's, or is its Markdown, which pastes as Markdown. A mode that is not a fence word gives a block with none.
 */
export function vscodeCodeLanguage(editorData: string): string | null {
  let mode: unknown;
  try {
    mode = (JSON.parse(editorData) as { mode?: unknown }).mode;
  } catch {
    return null;
  }
  if (typeof mode !== "string" || mode === "markdown") return null;
  const word = Object.hasOwn(VSCODE_FENCE, mode) ? VSCODE_FENCE[mode] : mode;
  return FENCE_WORD.test(word) ? word : "";
}

/**
 * Blocks pasted where the caret is: across a toggle's title, into one, over a chosen range of blocks, or in place of the
 * empty line the caret is on; otherwise they split the line. A paragraph at either open end runs into its line.
 */
function pasteBlocks(view: EditorView, slice: Slice): void {
  if (pasteAcrossToggleTitle(view, slice)) return;
  if (pasteBlocksIntoTitle(view, slice)) return;
  if (pasteOverBlockRange(view, slice)) return;
  if (pasteBesideRow(view, slice)) return;
  const { state } = view;
  const { $from, empty } = state.selection;
  const tr = empty && $from.parent.isTextblock && $from.parent.content.size === 0 && slice.openStart === 0 && $from.depth > 0
    ? state.tr.replaceRange($from.before(), $from.after(), slice)
    : state.tr.replaceSelection(slice);
  view.dispatch(closeHistory(tr).setMeta("uiEvent", "paste").scrollIntoView());
}

const markdownPaste = $prose(
  (ctx) => {
    let cancelPending: (() => void) | undefined;

    function insertMarkdown(view: EditorView, event: ClipboardEvent | null, text: string, prepared?: ProseNode) {
      const { state } = view;
      const parsed = prepared ?? ctx.get(parserCtx)(text);
      if (!parsed || typeof parsed === "string" || parsed.content.size === 0) return false;
      // The parser leaves an address in a sentence as text, which is written back `https\://…`: link it.
      const linked = /https?:\/\//.test(text) ? linkAddresses(parsed.content, state.schema) : parsed.content;
      // Not through `transformPasted`, which this paste does not run: a link the editor would not draw is dropped here.
      const { content, rejectedImage } = sanitizePastedLinks(linked, state.schema);
      event?.preventDefault();
      if (rejectedImage) {
        ctx.get(imagePolicyCtx.key).onImageRejected?.();
        if (event) suppressPasteOptions(event);
        if (emptyAfterImageRejection(content)) return true;
      }
      const doc = parsed.copy(content);
      // A paragraph at either end runs into the line it lands in; any other block (a heading, a list)
      // stays the block it is, splitting that line, and takes the place of an empty one.
      const paragraph = state.schema.nodes.paragraph;
      pasteBlocks(view, new Slice(doc.content, doc.content.firstChild?.type === paragraph ? 1 : 0, doc.content.lastChild?.type === paragraph ? 1 : 0));
      return true;
    }
    function preparePaste(view: EditorView, text: string) {
      const { doc, selection } = view.state;
      const owner = view.dom.ownerDocument;
      const controller = new AbortController();
      const { signal } = controller;
      const status = owner.createElement("div");
      status.setAttribute("role", "status");
      status.className = "fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-kh-bg px-3 py-2 text-body-sm text-kh-text shadow-popover";
      status.textContent = "Preparing paste… Press Escape to cancel.";
      owner.body.append(status);
      let prepared: ProseNode | undefined;
      function cancel() {
        controller.abort();
        status.remove();
        cancelPending = undefined;
      }
      function commit() {
        if (signal.aborted) return;
        cancel();
        if (view.isDestroyed || !view.editable) return;
        if (view.state.doc !== doc || !view.state.selection.eq(selection)) {
          // A remote replacement must never receive another document's paste.
          status.textContent = "The document changed. Please paste again.";
          owner.body.append(status);
          setTimeout(() => status.remove(), 3500);
          return;
        }
        if (!insertMarkdown(view, null, text, prepared)) {
          view.dispatch(closeHistory(view.state.tr.insertText(text)).scrollIntoView());
        }
        view.dispatch(closeHistory(view.state.tr));
      }
      cancelPending = cancel;
      // Preserve input order. If a new edit or navigation outruns the worker,
      // finish the original paste first using the existing synchronous path.
      const options = { capture: true, signal };
      owner.addEventListener("keydown", event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        } else if (!["Control", "Alt", "Shift", "Meta"].includes(event.key)) commit();
      }, options);
      for (const type of ["pointerdown", "paste", "beforeinput", "compositionstart", "blur"]) {
        view.dom.addEventListener(type, commit, options);
      }
      owner.defaultView?.addEventListener("pagehide", commit, options);
      void prepareMarkdown(text, signal).then(tree => {
        if (signal.aborted) return;
        if (tree) {
          try { prepared = editorDocument(ctx, tree, text); }
          catch { /* Fall back to the regular editor parser. */ }
        }
        // Keep DOM insertion in one undoable transaction, after yielding.
        setTimeout(commit, 0);
      });
    }

    return new Plugin({
      key: new PluginKey("khMarkdownPaste"),
      view: () => ({ destroy: () => cancelPending?.() }),
      props: {
        // ProseMirror builds a temporary HTML document and parses every line
        // before handlePaste. Avoid constructing that unused slice when we
        // already know the Markdown parser owns this paste.
        handleDOMEvents: {
          paste(view, event) {
            const data = event.clipboardData;
            if (!data) return false;
            const text = data.getData("text/plain");
            if (text.length < 12000 || !canPasteMarkdown(view, data, text)) return false;
            if (typeof Worker !== "undefined") {
              event.preventDefault();
              preparePaste(view, text);
              return true;
            }
            const handled = insertMarkdown(view, event, text);
            if (handled) view.dispatch(closeHistory(view.state.tr));
            return handled;
          },
        },
        handlePaste(view, event) {
          const data = event.clipboardData;
          if (!view.editable || !data) return false;
          const editorData = data.getData("vscode-editor-data");
          const fromCode = /"mode"\s*:\s*"markdown"/.test(editorData);
          const text = data.getData("text/plain");
          const { state } = view;
          // A table cell holds one line of text; a pasted block has nowhere to go in it.
          const cell = inCell(state);
          if (codeAt(state)) return false;
          // Native HTML tables keep their formatting. Spreadsheet applications also supply
          // TSV, which lets us extend a destination table without inserting a nested table.
          const html = data.getData("text/html");
          if (!editorData && (!html || (cell && /<table\b/i.test(html))) && pasteSpreadsheet(view, text, pasteBlocks)) {
            event.preventDefault();
            return true;
          }
          if (cell) return false;
          // Lines of code copied in VS Code: one code block in its language, the code exactly as copied (decision 13).
          const language = editorData ? vscodeCodeLanguage(editorData) : null;
          const code = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
          if (language !== null && code.includes("\n") && code.trim() !== "" && state.schema.nodes.code_block) {
            event.preventDefault();
            pasteBlocks(view, new Slice(Fragment.from(state.schema.nodes.code_block.create({ language }, state.schema.text(code))), 0, 0));
            return true;
          }
          if (html && !fromCode) return false;
          // Plain text with an address in it: one paragraph per line as ProseMirror pastes it, the addresses linked
          // (2026-11-20 decision 4). An address alone is the link toolbar's paste, and keeps that path.
          if (!MARKDOWN_SIGN.test(text)) {
            // On a block range, parse lines independently of the anchor's list context. Otherwise
            // ProseMirror may wrap multiple pasted paragraphs in one list item.
            if (!rangeBlocks(state) && (!/https?:\/\//.test(text) || /^\s*https?:\/\/\S+\s*$/.test(text) || !state.schema.marks.link)) return false;
            const lines = text.split(/(?:\r\n?|\n)+/).filter((line) => line !== "");
            // As ProseMirror's own text paste does, the text takes the marks in force at the caret.
            if (!lines.length) return false;
            const marks = state.storedMarks ?? state.selection.$from.marks();
            const paragraphs = lines.map((line) => state.schema.nodes.paragraph.create(null, linkAddresses(Fragment.from(state.schema.text(line, marks)), state.schema)));
            let slice = new Slice(Fragment.fromArray(paragraphs), 1, 1);
            // Dispatching here skips the editor's own paste hooks, so they are run by hand: the one that makes a
            // pasted `[[x]]` a wikilink node (`wiki-link.ts`) is what keeps its edge when the text also holds an address.
            view.someProp("transformPasted", (transform) => { slice = transform(slice, view, true); return undefined; });
            event.preventDefault();
            if (pasteAcrossToggleTitle(view, slice)) return true;
            if (pasteBlocksIntoTitle(view, slice)) return true;
            if (pasteBesideRow(view, slice)) return true;
            if (!pasteOverBlockRange(view, slice)) view.dispatch(state.tr.replaceSelection(slice).setMeta("uiEvent", "paste").scrollIntoView());
            return true;
          }
          return insertMarkdown(view, event, text);
        },
      },
    });
  },
);

/** A typed or pasted web address ends before trailing punctuation, as GFM's autolink literal does. */
// \ufffc is how an input rule sees an inline node (a wikilink, a line break): never part of a link.
const URL_TAIL = String.raw`https?:\/\/[^\s<>\ufffc]*[^\s<>.,;:!?'")\]}\ufffc]`;

/** `https://…` then a space: the address becomes a link (decision 3), punctuation after it left out. */
const autolinkRule = $inputRule(
  () =>
    new InputRule(new RegExp(String.raw`(?:^|[\s(\ufffc])(${URL_TAIL})([.,;:!?'")\]}]*)\s$`), (state, match, _start, typedAt) => {
      const link = state.schema.marks.link;
      // A space typed over a selection replaces it: the text before the caret is not what was matched.
      if (!link || !state.selection.empty || codeAt(state) || !state.selection.$from.parent.type.allowsMarkType(link)) return null;
      // A `)` closing a `(` inside the address is part of it, as GFM keeps it (`…/Foo_(bar)`).
      let [, url, tail] = match;
      while (tail.startsWith(")") && url.split("(").length > url.split(")").length) { url += ")"; tail = tail.slice(1); }
      // The match ends with the space being typed, which is not in the document yet.
      const end = typedAt - tail.length;
      const from = end - url.length;
      if (state.doc.rangeHasMark(from, end, link)) return null;
      try { new URL(url); } catch { return null; }
      const tr = state.tr.addMark(from, end, link.create({ href: url })).insertText(match[0].slice(-1), typedAt);
      return tr.removeMark(end, typedAt + 1, link).setStoredMarks(state.selection.$from.marks().filter((mark) => mark.type !== link));
    }),
);

/**
 * `[text](url)` typed: the text, linked (2026-11-19 decision 4; the text keeps its formatting, 2026-11-20 decision 3). `![alt](src)` stays as typed: an image is not made here.
 * The text keeps the formatting it was typed with: `[**bold**](url)` is a bold link, not a plain one.
 */
const markdownLinkRule = $inputRule(
  () =>
    new InputRule(/(?<![!\\[])\[([^\][\n\ufffc]+)\]\(([^()\s\ufffc]+)\)$/, (state, match, start, end) => {
      const link = state.schema.marks.link;
      if (!link || codeAt(state) || !state.selection.$from.parent.type.allowsMarkType(link)) return null;
      const marks = state.doc.resolve(start).marks().filter((mark) => mark.type !== link);
      // The document holds `[text](url` (the `)` is being typed): take out `](url` and the `[`, link what is left.
      const textEnd = start + 1 + match[1].length;
      const tr = state.tr.delete(textEnd, end).delete(start, start + 1);
      return tr.addMark(start, start + match[1].length, link.create({ href: match[2] })).setStoredMarks(marks);
    }),
);

export const markdownPastePlugins = [markdownPaste, autolinkRule, markdownLinkRule, smartPaste(MARKDOWN_SIGN)];
