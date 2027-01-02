import { snapshotCache } from "./snapshot";
import { openingDocument, prepareMarkdown, yieldToInput } from "./prepare-markdown";
import { Editor, defaultValueCtx, editorStateTimerCtx, ParserReady, editorViewCtx, serializerCtx, editorViewOptionsCtx, remarkCtx, remarkPluginsCtx, remarkStringifyOptionsCtx, rootCtx } from "@milkdown/kit/core";
import { createTimer, type Ctx, type MilkdownPlugin } from "@milkdown/kit/ctx";
import { history } from "@milkdown/kit/plugin/history";
import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
import { commonmark, blockquoteSchema, codeBlockSchema, hardbreakFilterNodes, imageSchema, inlineCodeSchema, paragraphSchema, syncHeadingIdPlugin } from "@milkdown/kit/preset/commonmark";
import { extendListItemSchemaForTask, gfm, tableSchema, wrapInTaskListInputRule } from "@milkdown/kit/preset/gfm";
import { closeHistory } from "@milkdown/kit/prose/history";
import { Plugin, Selection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { Image } from "mdast";
import { $prose, getMarkdown, replaceAll } from "@milkdown/kit/utils";
import { sourceBounds, sourceCaret } from "./source-caret";
import { mergeSelection } from "./merge-selection";
import { detailsPlugins, detailsRemark } from "./details-node";
import { focusWriting } from "./focus-writing";
import { endStaleComposition } from "./stale-composition";
import { formatMark, configureFormatStringify } from "./format-mark";
import { headingIds } from "./heading-ids";
import { readerHints } from "./reader-hints";
import { keepsImagesInCodeConversion } from "./block-actions";
import { codeBlockBackspace, liftAtDocumentStart, liftFirstListItem, liftListItemOverNested } from "./block-backspace";
import { flipNearestDetails, handleDetailsDeleteKey, inToggleTitle } from "./details-toggle";
import { handleCalloutBackspace } from "./reader-hints";
import { configureEmptyQuoteStringify } from "./empty-quote";
import { configureCellBreakStringify, remarkCellBreaks } from "./table-cell-breaks";
import { flipToggleAtTitle, notionKeys, tickTodo } from "./notion-keys";
import { pasteHtml } from "./paste-html";
import { pasteLinks } from "./paste-links";
import { UNRECORDED_EDIT } from "./unrecorded-edit";
import { canPasteMarkdown, markdownPastePlugins } from "./markdown-paste";
import { TASK_EDITABLE_CHANGED } from "./task-checkbox";
import { configureWikiLinkStringify, wikiLinkPlugins } from "./wiki-link";
import { imageLayoutComment, imageLayoutStyle, imageLayoutValue, parseImageLayout, remarkImageLayout } from "@/shared/markdown/image-layout";
import { remarkImageRow } from "@/shared/markdown/image-row";
import { remarkBlockLinks } from "@/shared/markdown/remark-block-links";
import { blockLinkPlugin, linkedQuote, linkedTable, linkedCodeBlock, linkedListItem, linkedParagraph } from "./block-links";
import type { ImageDropLine, ImageDropPoint, ImagePlace, InsertImages, SourcePoint } from "@/lib/note-images";
import { acceptsImage, imageDropLine, imageInsertionPoint, imagePlaceAt } from "./image-insertion";
import { imageRowEditing } from "./image-row-editing";
import { pendingImages } from "./pending-images";
import { imagePolicyCtx, pastedImageSource, emptyAfterImageRejection, type ImagePolicy } from "./paste-images";

/** The editor could not make a document of this Markdown; the caller should fall back to the source. */
export class EditorParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorParseError";
  }
}

/**
 * A parse that turned a non-empty document into nothing is a failed parse, not
 * an empty document: Milkdown logs the error and carries on with an empty one.
 */
export function parsedIntact(markdown: string, output: string): boolean {
  return markdown.trim() === "" || output.trim() !== "";
}

/**
 * The reader never lets `<img>` fetch a source its policy refuses; neither may
 * the editor. The document keeps the URL — only the element loses its `src`.
 *
 * ProseMirror's clipboard goes through the same `toDOM`/`parseDOM`, so the real
 * source also travels in `data-kh-src`, which no browser loads, and the parser
 * prefers it: copy and paste inside the editor must not blank the URL.
 */
const safeImageSchema = imageSchema.extendSchema((previous) => (ctx) => {
  const spec = previous(ctx);
  const { allowImage, onImageRejected } = ctx.get(imagePolicyCtx.key);
  const toDOM = spec.toDOM;
  if (!toDOM) return spec;
  return {
    ...spec,
    attrs: { ...spec.attrs, layout: { default: "", validate: "string" } },
    parseMarkdown: {
      ...spec.parseMarkdown,
      runner: (state, node, type) => {
        const layout = parseImageLayout((node.data as Image["data"])?.hProperties?.["data-kh-layout"]);
        state.addNode(type, {
          src: node.url, alt: node.alt, title: node.title,
          layout: layout ? imageLayoutValue(layout) : "",
        });
      },
    },
    toMarkdown: {
      ...spec.toMarkdown,
      runner: (state, node) => {
        spec.toMarkdown.runner(state, node);
        const layout = parseImageLayout(node.attrs.layout);
        if (layout) state.addNode("html", undefined, imageLayoutComment(layout));
      },
    },
    parseDOM: [
      {
        tag: "img[src]",
        getAttrs: (dom) => {
          const src = pastedImageSource(dom.getAttribute("data-kh-src") ?? dom.getAttribute("src") ?? "");
          if (src === null) {
            onImageRejected?.();
            return false;
          }
          const alt = dom.getAttribute("alt") || "";
          const layout = parseImageLayout(dom.getAttribute("data-kh-layout"));
          return { src, alt, title: dom.getAttribute("title") ?? alt, layout: layout ? imageLayoutValue(layout) : "" };
        },
      },
    ],
    toDOM: (node) => {
      const [tag, attrs] = toDOM(node) as [string, Record<string, unknown>];
      const source = String(node.attrs.src ?? "");
      const layout = parseImageLayout(node.attrs.layout);
      const dom = { ...attrs, layout: null, src: allowImage(source) ? attrs.src : "", ...(source ? { "data-kh-src": source } : {}) };
      if (!layout) return [tag, dom];
      const { display, width, marginLeft, marginRight } = imageLayoutStyle(layout);
      return [tag, {
        ...dom, "data-kh-layout": imageLayoutValue(layout),
        style: `display:${display};width:${width};margin-left:${marginLeft};margin-right:${marginRight}`,
      }];
    },
  };
});
// Inline code consumes node.text instead of visiting the node. An image
// between two code spans must still run its own Markdown serializer.
const safeInlineCode = inlineCodeSchema.extendSchema(previous => ctx => {
  const spec = previous(ctx);
  return {
    ...spec,
    toMarkdown: {
      ...spec.toMarkdown,
      runner: (state, mark, node) => node.type.name === "image" ? false : spec.toMarkdown.runner(state, mark, node),
    },
  };
});
const commonmarkWithLocalSchemas = commonmark.flatMap(plugin => {
  if (plugin === imageSchema[0] || plugin === imageSchema[1]) return [];
  if (plugin === inlineCodeSchema[0]) return [safeInlineCode[0]];
  if (plugin === inlineCodeSchema[1]) return [safeInlineCode[1]];
  if (plugin === blockquoteSchema[0]) return [linkedQuote[0]];
  if (plugin === blockquoteSchema[1]) return [linkedQuote[1]];
  if (plugin === paragraphSchema[0]) return [linkedParagraph[0]];
  if (plugin === paragraphSchema[1]) return [linkedParagraph[1]];
  if (plugin === codeBlockSchema[0]) return [linkedCodeBlock[0]];
  if (plugin === codeBlockSchema[1]) return [linkedCodeBlock[1]];
  if (plugin === syncHeadingIdPlugin) return [headingIds];
  return [plugin];
});

const scrollableTable = tableSchema.extendSchema(previous => ctx => ({
  ...linkedTable(previous(ctx)),
  toDOM: () => ["div", { class: "kh-markdown-table kh-editor-table", role: "region", "aria-label": "Table" }, ["table", ["tbody", 0]]],
}));
// Without Milkdown's `[ ] ` rule: notion-keys' own covers list items too, and asks which line it is on.
const gfmWithLocalSchemas = gfm.flatMap(plugin => {
  if (plugin === tableSchema[0] || plugin === tableSchema[1] || plugin === wrapInTaskListInputRule) return [];
  if (plugin === extendListItemSchemaForTask[0]) return [linkedListItem[0]];
  if (plugin === extendListItemSchemaForTask[1]) return [linkedListItem[1]];
  return [plugin];
});

type MarkdownNode = { type: string; title?: string | null; children?: MarkdownNode[] };
type DefinitionNode = MarkdownNode & { identifier?: string; url?: string };
type ImageReferenceNode = MarkdownNode & { identifier?: string; alt?: string };

/** Milkdown 7.22 hands a title-less image's `null` title to a ProseMirror attribute that must be a string, and the parse throws. */
const fillNullImageTitles = () => (tree: MarkdownNode) => {
  const walk = (node: MarkdownNode) => {
    if (node.type === "image" && node.title == null) node.title = "";
    node.children?.forEach(walk);
  };
  walk(tree);
};

/**
 * Milkdown 7.22 has no node for `imageReference`: a reference-style image either
 * empties the whole document (the open then fails with `EditorParseError`) or,
 * inside a paragraph, is silently dropped while the text around it survives.
 * Resolve it against the document's definitions before parsing, so `![alt][ref]`
 * becomes an `image` the way reference links already come out inlined; the
 * leftover `definition` nodes are dropped as before. A reference with no
 * matching definition is left alone and keeps its current escaped-text output.
 */
const resolveImageReferences = () => (tree: MarkdownNode) => {
  const definitions = new Map<string, { url: string; title: string }>();
  const collect = (node: MarkdownNode) => {
    if (node.type === "definition") {
      const id = (node as DefinitionNode).identifier?.toLowerCase();
      const url = (node as DefinitionNode).url;
      // Reference definitions use the first match, as the reader does.
      if (id && url && !definitions.has(id)) {
        definitions.set(id, { url, title: node.title ?? "" });
      }
    }
    node.children?.forEach(collect);
  };
  collect(tree);
  const resolve = (node: MarkdownNode) => {
    if (!node.children) return;
    node.children.forEach(resolve);
    node.children = node.children.map((child) => {
      if (child.type !== "imageReference") return child;
      const target = definitions.get((child as ImageReferenceNode).identifier?.toLowerCase() ?? "");
      if (!target) return child;
      return { type: "image", url: target.url, title: target.title, alt: (child as ImageReferenceNode).alt ?? "" };
    });
  };
  resolve(tree);
};

/**
 * A code block that ends the document traps the keyboard: ArrowDown has nowhere to move. Leaving
 * by key inserts the paragraph below on purpose — an explicit exit, the way tables leave on Enter —
 * rather than keeping one there always: a standing trailing paragraph would mark every such
 * document dirty on open and save a whitespace-only revision.
 */
function exitTrailingCodeBlock(view: EditorView): boolean {
  const { state } = view;
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parent.type.name !== "code_block") return false;
  if ($cursor.parentOffset !== $cursor.parent.content.size) return false;
  const after = $cursor.after($cursor.depth);
  if (after !== state.doc.content.size) return false;
  const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)));
  view.dispatch(tr);
  return true;
}

/**
 * Shift+Enter in a table: a line break, always. Milkdown's own command turns a second one at the
 * end of a paragraph into a new paragraph, which a cell cannot hold — the table comes apart in two.
 */
function breakInTable(view: EditorView): boolean {
  const { state } = view;
  const { $from } = state.selection;
  if (!(state.selection instanceof TextSelection)) return false;
  let inTable = false;
  for (let depth = $from.depth; depth > 0; depth -= 1) inTable ||= $from.node(depth).type.name === "table";
  if (!inTable) return false;
  // The meta is Milkdown's: its plugins filter a break out of a code block and clear the marks it would carry.
  view.dispatch(state.tr.setMeta("hardbreak", true).replaceSelectionWith(state.schema.nodes.hardbreak.create()).scrollIntoView());
  return true;
}

export type EditorOptions = {
  root: HTMLElement;
  /** Per-reader document identity for inline editors with a stable schema. */
  initialDocumentKey?: string;
  openingSignal?: AbortSignal;
  takeOpening?: () => { markdown: string; pending: ReturnType<typeof prepareMarkdown> } | undefined;
  markdown: string;
  /** Classes for the editable element (the reader's prose classes). */
  className: string;
  ariaLabel: string;
  editable: boolean;
  /**
   * A change made by the person typing — not the initial parse, not `replaceMarkdown`, not a transaction
   * marked `addToHistory: false` unless it is also marked `UNRECORDED_EDIT`. Synchronous.
   * It can fire more than once for one keystroke (transactions appended to it pass through as well),
   * and it runs inside ProseMirror's state update: do not call back into the editor from it —
   * `getMarkdown()` there would read the document from before the edit.
   */
  onUserEdit: () => void;
  /**
   * The document as Markdown, after a change has settled (Milkdown debounces this by ~200 ms).
   * It always describes the document as it is when delivered: an emission that the document has
   * moved past is dropped, so a change made by a route the listener does not see (`replaceMarkdown`,
   * a transaction marked `addToHistory: false`) leaves no stale value behind. A `getMarkdown()` call
   * does not cancel a pending emission; the settled value still arrives once, equal to what it returned.
   */
  onMarkdown?: (markdown: string) => void;
  allowImage: ImagePolicy["allowImage"];
  onImageRejected?: () => void;
  extraPlugins?: MilkdownPlugin[];
  /** Runs with the editor context while it is being configured — for the extra plugins' settings. */
  configure?: (ctx: Ctx) => void;
};

export type MarkdownEditor = {
  /** Whether a plain-text paste here goes through the Markdown image filter. */
  canPasteMarkdown?: (clipboard: DataTransfer) => boolean;
  imageDropLine: (point: ImageDropPoint) => ImageDropLine | null;
  /** Keep the intended position for images that are stored already, and insert them together. */
  prepareImageInsertion: (point?: ImageDropPoint) => InsertImages | null;
  /**
   * Places for images on their way, each with an element for its card: at the caret, under a pointer, or where a place
   * was in this Markdown. The caret goes behind the cards, except for a place that is only carried over from Markdown.
   */
  claimImagePlaces: (count: number, at?: ImageDropPoint | SourcePoint) => ImagePlace[] | null;
  /** A place for the card of an image that will take another's. It stands at this position and never takes the caret. */
  placeImageCard: (pos: number) => ImagePlace;
  /** The document as Markdown right now, without waiting for the debounce (a pending `onMarkdown` still arrives once, with the same value). */
  getMarkdown: () => string;
  /** Warm the next autosave without mutating the editor or delaying an explicit flush. */
  prepareSnapshot?: (current: () => boolean) => Promise<void>;
  /** Includes nested headings since they also consume slugs. */
  headingKey: () => string;
  sourceOffset: (markdown: string) => number;
  restoreSourceCaret: (markdown: string, offset: number) => void;
  /**
   * Replaces the whole document. Emits no `onUserEdit` and no `onMarkdown` — not even for an edit still waiting out its debounce — and clears the undo history.
   * Throws `EditorParseError` when non-empty Markdown comes out as nothing (the open path's rule); the editor then holds that empty document and should be discarded.
   */
  replaceMarkdown: (markdown: string, options?: { returningFromSource?: boolean; preserveTrailingInput?: boolean; preserveSelection?: boolean }) => void;
  setEditable: (editable: boolean) => void;
  /** Focus with the selection where it is. */
  focus: () => void;
  /** Focus with the caret at the very start of the document. */
  focusStart: () => void;
  /** Caret at the end. By default, make room to type in a new paragraph. */
  focusEnd: (appendParagraph?: boolean) => void;
  action: <T>(fn: (ctx: Ctx) => T) => T;
  destroy: () => Promise<void>;
};

/** Tears down a half-built editor without letting a failure of the teardown hide the error that caused it. */
async function destroyAfterFailure(editor: Editor): Promise<void> {
  try {
    await editor.destroy();
  } catch {
    // The original failure is the one the caller needs to see.
  }
}

// Keep only the validated opening document. Selections, plugins, undo history
// and later edits always belong to the individual view. The authoritative
// Markdown (including any recovered draft) must still match byte for byte.
type Opening = { markdown: string; json: import("@milkdown/kit/transformer").JSONRecord; timer: ReturnType<typeof setTimeout> };
const openings = new Map<string, Opening>();

function forgetOpening(key: string) {
  clearTimeout(openings.get(key)?.timer);
  openings.delete(key);
}

function rememberOpening(key: string, markdown: string, view: EditorView) {
  forgetOpening(key);
  if (markdown.length > 250_000 || markdown.length < 1024) return;
  if (openings.size >= 3) forgetOpening(openings.keys().next().value!);
  openings.set(key, {
    markdown,
    json: view.state.doc.toJSON(),
    timer: setTimeout(() => forgetOpening(key), 120_000),
  });
}

export async function createMarkdownEditor(options: EditorOptions): Promise<MarkdownEditor> {
  let editable = options.editable;
  let pendingImage: { pos: number; doc: EditorView["state"]["doc"] } | null = null;
  let rejectedImage = false;
  const pending = pendingImages((doc, pos, markdown) => editor.action(ctx => sourceCaret(doc, markdown, boundsIn(ctx, markdown), "editor", pos)));
  const editWatcher = $prose(
    () =>
      new Plugin({
        filterTransaction: keepsImagesInCodeConversion,
        state: {
          init: () => null,
          apply: (transaction) => {
            if (pendingImage && pendingImage.doc !== transaction.before) pendingImage = null;
            if (pendingImage && transaction.docChanged) {
              // Keep text typed at the drop point after the new image.
              const { mapping } = transaction;
              const at = transaction.before.resolve(pendingImage.pos);
              const mapped = mapping.mapResult(at.pos, -1);
              // Replacing a paragraph's entire contents also deletes its
              // two edge carets, which deletedAcross alone does not detect.
              const replaced = at.parent.content.size > 0 && mapping.mapResult(at.start()).deleted && mapping.mapResult(at.end(), -1).deleted;
              if (mapped.deletedAcross || replaced) pendingImage = null;
              else {
                pendingImage.pos = mapped.pos;
                pendingImage.doc = transaction.doc;
              }
            }
            if (transaction.docChanged && (transaction.getMeta("addToHistory") !== false || transaction.getMeta(UNRECORDED_EDIT))) options.onUserEdit();
            return null;
          },
        },
      }),
  );

  const key = options.onMarkdown ? undefined : options.initialDocumentKey;
  const previous = key ? openings.get(key) : undefined;
  const opening = previous?.markdown === options.markdown ? previous : undefined;
  const early = options.takeOpening?.();
  const prepared = key && !opening && options.markdown.length >= 12000
    ? await (early?.markdown === options.markdown ? early.pending : prepareMarkdown(options.markdown, options.openingSignal))
    : undefined;
  options.openingSignal?.throwIfAborted();

  // Gate the initial state only. All later commands still use the editor's
  // normal parser. Yield between the schema transform and mounting the DOM.
  const prepareOpening: MilkdownPlugin = ctx => {
    const ready = createTimer("PreparedOpening");
    ctx.record(ready);
    ctx.update(editorStateTimerCtx, timers => [...timers, ready]);
    return async () => {
      await ctx.wait(ParserReady);
      try {
        if (prepared) {
          const doc = await openingDocument(ctx, prepared, options.markdown, options.openingSignal);
          ctx.set(defaultValueCtx, { type: "json", value: doc.toJSON() });
        }
      } catch {
        // Do not reparse the entire source synchronously on a cancelled
        // opening. The abort check after create() disposes this hidden view.
        if (options.openingSignal?.aborted) ctx.set(defaultValueCtx, "");
        // For other failures Milkdown still has the original Markdown.
      }
      if (!options.openingSignal?.aborted) await yieldToInput();
      ctx.done(ready);
    };
  };
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, options.root);
      ctx.set(defaultValueCtx, opening ? { type: "json", value: opening.json } : options.markdown);
      ctx.set(imagePolicyCtx.key, {
        allowImage: options.allowImage,
        onImageRejected: () => {
          // The DOM parser and handlePaste run synchronously in the same event.
          // Clear the flag even for a drop, which has no handlePaste call.
          if (rejectedImage) return;
          rejectedImage = true;
          queueMicrotask(() => { rejectedImage = false; });
          options.onImageRejected?.();
        },
      });
      // Milkdown's defaults are `*` and `***`; most documents here use `-` and `---`.
      ctx.update(remarkStringifyOptionsCtx, (previous) => ({ ...previous, bullet: "-" as const, rule: "-" as const }));
      // A `[[wikilink]]` is a node here, and has to be written back as it was: both halves are needed, and
      // this is the half that cannot be a plugin (the stringify options are read when the editor is built).
      configureWikiLinkStringify(ctx);
      configureFormatStringify(ctx);
      configureCellBreakStringify(ctx);
      configureEmptyQuoteStringify(ctx);
      // Milkdown also refuses Shift+Enter in a table, where a break could only be written as a space. Here it has a writing.
      ctx.set(hardbreakFilterNodes.key, ["code_block"]);
      ctx.update(remarkPluginsCtx, (previous) => [
        ...previous,
        { plugin: remarkBlockLinks, options: {} },
        { plugin: resolveImageReferences, options: {} },
        { plugin: remarkImageLayout, options: {} },
        { plugin: remarkImageRow, options: {} },
        { plugin: fillNullImageTitles, options: {} },
        { plugin: remarkCellBreaks, options: {} },
      ] as typeof previous);
      ctx.update(editorViewOptionsCtx, (previous) => ({
        ...previous,
        editable: () => editable,
        handleDOMEvents: {
          ...previous.handleDOMEvents,
          keydown(view, event) {
            // Returning true here skips ProseMirror keymaps without preventing
            // native candidate selection. Process/Dead still release block ranges.
            if ((view.composing || event.isComposing || event.keyCode === 229) &&
                event.key !== "Process" && event.key !== "Dead") return true;
            return previous.handleDOMEvents?.keydown?.(view, event);
          },
        },
        handlePaste: (view, event, slice) => {
          // An empty slice would replace the selection. Ignore empty wrappers
          // left by refused images, but keep any text or other inline nodes.
          if (rejectedImage && emptyAfterImageRejection(slice.content)) return true;
          return Boolean(previous.handlePaste?.(view, event, slice));
        },
        // ⌘/Ctrl Enter saves; the form handles it as the key bubbles out. ProseMirror would first
        // "exit" a code block or table on it, inserting an empty paragraph (written as `<br />`).
        // A direct prop runs before every plugin's keymap; claiming the key stops those, not the bubbling.
        // ArrowDown out of a trailing code block likewise leaves here: nowhere else handles it.
        // Shift+Enter in a table is taken here too, before Milkdown's command can split the table.
        handleKeyDown: (view, event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            // Only on the document page: in a form (the composer) Mod-Enter saves, and must not change a to-do as it does.
            if (!event.shiftKey && !event.altKey && !event.isComposing && view.dom.closest("[data-tab-stays]")) { if (!tickTodo(view.state, view.dispatch, view)) flipToggleAtTitle(view); }
            return true;
          }
          // Backspace/Delete cannot cross a toggle's defining boundary: without this the caret
          // is stuck and the toggle undeletable. A direct prop runs before every plugin's keymap.
          if ((event.key === "Backspace" || event.key === "Delete") && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && handleDetailsDeleteKey(view, event.key)) return true;
          // Backspace at the start of a callout body would merge visible text into the hidden
          // marker paragraph instead. Drop the marker: the callout becomes a plain quote.
          if (event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && handleCalloutBackspace(view)) return true;
          // Backspace at a code block's start: an empty one becomes a paragraph, one with code stays put (live code block spec, decision 12).
          if (event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && codeBlockBackspace(view)) return true;
          // Milkdown's Backspace only joins textblocks: a list item holding nested items, and a quote
          // opening the document, would otherwise stay put or leave an empty bullet behind.
          if (event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && (liftListItemOverNested(view) || liftFirstListItem(view) || liftAtDocumentStart(view))) return true;
          if (event.key === "Enter" && event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && flipNearestDetails(view, view.state.selection.$from.pos, inToggleTitle(view.state.selection.$from))) return true;
          if (event.key === "Enter" && event.shiftKey && !event.altKey && !event.isComposing && event.keyCode !== 229 && breakInTable(view)) return true;
          if (
            event.key === "ArrowDown" &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.shiftKey &&
            !event.isComposing &&
            event.keyCode !== 229 &&
            exitTrailingCodeBlock(view)
          ) {
            return true;
          }
          return Boolean(previous.handleKeyDown?.(view, event));
        },
        attributes: {
          ...(typeof previous.attributes === "object" ? previous.attributes : {}),
          class: `editor ${options.className}`,
          "aria-label": options.ariaLabel,
          "aria-multiline": "true",
          spellcheck: "false",
        },
      }));
      options.configure?.(ctx);
      // Document autosave reads on its own schedule. Avoid installing a second
      // serializer (including an extra initial serialization) for those editors.
      if (!options.onMarkdown) return;
      ctx.get(listenerCtx).markdownUpdated((current, markdown, previous) => {
        if (markdown === previous) return;
        // The debounced emission serialises the last change the listener saw. If the
        // document has moved on by a route it does not see, that value is stale.
        if (markdown !== getMarkdown()(current)) return;
        options.onMarkdown?.(markdown);
      });
    })
    .use(detailsRemark)
    .use(commonmarkWithLocalSchemas)
    // Before the toggle plugin: a plain-text paste the Markdown plugin recognises is parsed first, so raw
    // Markdown (`- x`) can never reach a title as text (2026-12-08 spec, decision 1).
    .use(markdownPastePlugins)
    .use(detailsPlugins)
    .use(safeImageSchema)
    .use(imagePolicyCtx)
    .use(gfmWithLocalSchemas)
    .use(scrollableTable)
    // In every host of the editor, not an extra: a document with a wikilink must survive being opened in it.
    .use(wikiLinkPlugins)
    .use(formatMark)
    .use(readerHints)
    .use(blockLinkPlugin)
    .use(pasteHtml)
    .use(pasteLinks)
    .use(imageRowEditing)
    .use(notionKeys)
    .use(focusWriting)
    .use(history)
    .use(options.onMarkdown ? [listener] : [])
    .use(prepared ? [prepareOpening] : [])
    .use(editWatcher)
    .use(pending.plugin)
    .use(endStaleComposition)
    .use(options.extraPlugins ?? [])
    .create();

  const snapshot = snapshotCache();
  const read = key ? (ctx: Ctx) => snapshot.read(ctx.get(editorViewCtx).state.doc, ctx.get(serializerCtx)) : getMarkdown();
  // A rejected `create()` propagates untouched and is not followed by `destroy()`: Milkdown then
  // stays in its "OnCreate" status and `destroy()` would wait for it forever. The caller owns
  // `root` and discards it on that path. Once created, every way out but success destroys the editor.
  if (!opening) {
    try {
      // Skip serialization and the opening cache write if navigation
      // detached the view during creation or while yielding to input.
      options.openingSignal?.throwIfAborted();
      // The document page keeps this editor hidden until validation completes.
      // Let pending input run between mounting the long note and its first read.
      if (key && options.markdown.length >= 12000 && options.root.closest("[hidden]")) {
        await yieldToInput();
        options.openingSignal?.throwIfAborted();
      }
      const initial = editor.action(read);
      if (!parsedIntact(options.markdown, initial)) throw new EditorParseError("The editor produced an empty document from non-empty Markdown.");
      if (key) rememberOpening(key, options.markdown, editor.action(ctx => ctx.get(editorViewCtx)));
    } catch (error) {
      await destroyAfterFailure(editor);
      throw error;
    }
  }

  // Keep offsets only while the source field is open. The immutable doc
  // identity also catches a concurrent replacement in the hidden editor.
  let source: { markdown: string; doc: EditorView["state"]["doc"]; bounds: ReturnType<typeof sourceBounds> } | undefined;
  const boundsIn = (ctx: Ctx, markdown: string) => source?.markdown === markdown ? source.bounds : sourceBounds(ctx.get(remarkCtx).parse(markdown));
  return {
    canPasteMarkdown: clipboard => editor.action(ctx => canPasteMarkdown(ctx.get(editorViewCtx), clipboard)),
    imageDropLine: point => editor.action(ctx => imageDropLine(ctx.get(editorViewCtx), point)),
    prepareImageInsertion: point => editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      const place = imageInsertionPoint(view, point);
      if (!place) return null;
      const { state } = view;
      const anchor = { pos: place.pos, doc: state.doc };
      pendingImage = anchor;
      view.focus();
      return (images => {
        if (pendingImage !== anchor) return false;
        pendingImage = null;
        if (!images.length || view.isDestroyed || !view.editable || view.state.doc !== anchor.doc ||
          !acceptsImage(view.state.doc.resolve(anchor.pos))) return false;
        const nodes = images.map(({ url, alt }) => state.schema.nodes.image.create({ src: url, alt, title: "" }));
        const tr = view.state.tr.insert(anchor.pos, nodes);
        if (view.state.doc === state.doc && view.state.selection.eq(state.selection)) {
          tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(anchor.pos)), -1));
          tr.scrollIntoView();
        }
        // A fast upload must not undo adjacent typing with the image batch.
        view.dispatch(closeHistory(tr));
        view.dispatch(closeHistory(view.state.tr));
        return true;
      }) satisfies InsertImages;
    }),
    claimImagePlaces: (count, at) => editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      if (!at || "left" in at) {
        const place = imageInsertionPoint(view, at);
        return place && pending.claim(view, place.pos, count, true);
      }
      const { doc } = view.state;
      const place = imagePlaceAt(doc.resolve(sourceCaret(doc, at.markdown, boundsIn(ctx, at.markdown), "source", at.offset)));
      return place && pending.claim(view, place.pos, count, false);
    }),
    placeImageCard: pos => editor.action(ctx => pending.claim(ctx.get(editorViewCtx), pos, 1, false)[0]),
    getMarkdown: () => editor.action(read),
    prepareSnapshot: key ? current => editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      const doc = view.state.doc;
      return snapshot.prepare(doc, ctx.get(serializerCtx), () => current() && !view.isDestroyed && view.state.doc === doc);
    }) : undefined,
    headingKey: () => editor.action(ctx => snapshot.headingKey(ctx.get(editorViewCtx).state.doc)),
    sourceOffset: markdown => editor.action(ctx => {
      const { doc, selection } = ctx.get(editorViewCtx).state;
      source = { doc, markdown, bounds: sourceBounds(ctx.get(remarkCtx).parse(markdown)) };
      return sourceCaret(doc, markdown, source.bounds, "editor", selection.head);
    }),
    restoreSourceCaret: (markdown, offset) => editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      const { doc, tr } = view.state;
      const bounds = boundsIn(ctx, markdown);
      source = undefined;
      const pos = sourceCaret(doc, markdown, bounds, "source", offset);
      view.dispatch(tr.setSelection(Selection.near(doc.resolve(pos))).setMeta("addToHistory", false).scrollIntoView());
    }),
    replaceMarkdown: (markdown, { returningFromSource, preserveTrailingInput, preserveSelection } = {}) => {
      if (returningFromSource && source?.markdown === markdown && source.doc === editor.action(ctx => ctx.get(editorViewCtx).state.doc)) return;
      const previous = preserveSelection ? editor.action(ctx => {
        const view = ctx.get(editorViewCtx);
        return { selection: view.state.selection, focused: view.hasFocus() };
      }) : null;
      pendingImage = null;
      editor.action(replaceAll(markdown, true));
      if (!parsedIntact(markdown, editor.action(getMarkdown()))) {
        throw new EditorParseError("The editor produced an empty document from non-empty Markdown.");
      }
      if (previous?.selection instanceof TextSelection) editor.action(ctx => {
        const view = ctx.get(editorViewCtx);
        const { doc } = view.state;
        const { $anchor, anchor, head } = previous.selection;
        const range = mergeSelection($anchor.doc, doc, anchor, head);
        if (range) view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, range.anchor, range.head)).setMeta("addToHistory", false));
        if (previous.focused && !view.hasFocus()) view.focus();
      });
      const suffix = preserveTrailingInput ? markdown.match(/[ \t\n]+$/)?.[0] : undefined;
      if (!suffix) return;
      // Markdown parsing drops terminal whitespace, but the starter's writer is still at that caret.
      editor.action(ctx => {
        const view = ctx.get(editorViewCtx);
        const { doc, schema } = view.state;
        const { $from: end } = Selection.atEnd(doc);
        const [spaces, ...lines] = suffix.split("\n");
        const tr = view.state.tr;
        if (spaces && end.parent.type === schema.nodes.paragraph) {
          const kept = end.parent.textContent.match(/[ \t]+$/)?.[0].length ?? 0;
          if (spaces.length > kept) tr.insertText(spaces.slice(kept), end.pos);
        }
        for (const line of lines) tr.insert(tr.doc.content.size, schema.nodes.paragraph.create(null, line ? schema.text(line) : null));
        if (tr.docChanged) view.dispatch(tr.setMeta("addToHistory", false));
      });
    },
    setEditable: (next) => {
      if (!next) pendingImage = null;
      editable = next;
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.setProps({ editable: () => editable });
        // Decorations that depend on editability (a to-do's control) are rebuilt from a new state.
        view.dispatch(view.state.tr.setMeta(TASK_EDITABLE_CHANGED, next));
      });
    },
    focus: () => editor.action((ctx) => ctx.get(editorViewCtx).focus()),
    focusStart: () =>
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)));
        view.focus();
      }),
    focusEnd: (appendParagraph = true) =>
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { doc, schema } = view.state;
        const last = doc.lastChild;
        const tr = view.state.tr;
        // Not an edit: the empty line is room to type in, and a press that writes nothing must not save a revision or start the autosave.
        if (appendParagraph && view.editable && !(last?.type.name === "paragraph" && last.content.size === 0)) tr.insert(doc.content.size, schema.nodes.paragraph.create()).setMeta("addToHistory", false);
        view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView());
        view.focus();
      }),
    action: (fn) => editor.action(fn),
    destroy: async () => {
      pendingImage = null;
      pending.loseAll();
      await editor.destroy();
    },
  };
}
