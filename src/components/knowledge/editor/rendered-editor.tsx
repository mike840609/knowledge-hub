"use client";

import { analyze } from "./document-analysis";
import type { CanonicalReviewBlock } from "@/modules/knowledge/domain/review-anchor";
import { useContext, useLayoutEffect, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { InlineReviewContext } from "../inline-review-context";
import { readReviewRange, reviewBlockAnchor, selectionAnchorInBlock } from "../review-selection";
import { isAllowedMarkdownImageSrc } from "@/components/knowledge/markdown-image-policy";
import { MARKDOWN_PROSE } from "@/components/knowledge/markdown-prose";
import { governanceRequest } from "@/components/workspaces/governance-error";
import { readerDocumentPath } from "./editor-location";
import { documentIdInPath } from "@/lib/document-shortcuts";
import type { TransferHost } from "./block-transfer";
import { blockGutter } from "./block-gutter";
import { mobileFormatBar } from "./mobile-format-bar";
import { tableActions } from "./table-actions";
import { imageActions, ImageActions, type ImageTarget, type ReplaceImage } from "./image-actions";
import { slashCommands } from "./slash-commands";
import { atMentionSuggest } from "./at-mention-suggest";
import { emojiSuggest } from "./emoji-suggest";
import { taskCheckbox } from "./task-checkbox";
import { FindBar } from "./find-bar";
import { findReplace, type FindController } from "./find-replace";
import type { LinkTargetsView } from "@/modules/knowledge/application/knowledge-link-service";
import { createMarkdownEditor, type MarkdownEditor, type EditorOptions } from "./editor-core";
import { selectionToolbar, storedLinkTarget } from "./selection-toolbar";
import { wikiLinkSuggest } from "./wikilink-suggest";
import { codeColourPlugin, codeColourKey, RECOLOUR, type CodeColour } from "./code-colour";
import { codeLanguageMemory, rememberCodeLanguage } from "./code-language-memory";

import { editorViewCtx, editorViewOptionsCtx } from "@milkdown/kit/core";
import { editorReviewBlockElement, editorReviewPathsPlugin, preserveEditorSelection, updateEditorReviewPaths } from "./review-paths";
import { createPortal } from "react-dom";
import { caretMemory } from "./caret-memory";
import { NodeSelection, Plugin, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { DocumentMetaSlot } from "../document-meta";
import { $prose } from "@milkdown/kit/utils";
import { MarkdownAnchor } from "../markdown-base";
import type { RenderedLinks } from "../rendered-links";
import { parseWikiLinkParts } from "@/modules/knowledge/domain/document-links";
import { headingSlug } from "@/shared/markdown/heading-slug";
import { WIKILINK_TARGET, WIKILINK_FRAGMENT, WIKILINK_ANCHOR } from "../remark-knowledge-links";

/** Only a diagram is shown in place of its code; every other block is its code, always (live code block spec, decisions 1, 5). */
const isDiagram = (language: string) => language === "mermaid";
/** Closes an open diagram's code: in the corner beside the language, or alone where the corner is not drawn. */
const doneButton = (entry: { setEditing: (value: boolean) => void }, place: string) => <button type="button" className={`whitespace-nowrap text-caption text-kh-text-muted hover:text-kh-text ${place}`} onClick={() => entry.setEditing(false)}>Done editing code</button>;
/** The React key of a wiki link or a code block drawn in the note, its own for as long as it stands there. Its place among the
 * others would not do: that changes when an earlier one goes, and React then draws every later one anew, diagrams too. */
let places = 0;
const nextPlace = () => String(places++);

export type RenderedEditorProps = ({
  /** The Workspace whose documents `[[` offers. */
  workspaceId: string;
  localTargets?: never;
} | {
  /** A tab-local editor has no server identity. The caller supplies the other pages with unique titles. */
  workspaceId?: never;
  localTargets: readonly { title: string; sourceName: string }[];
}) & {
  takeOpening?: EditorOptions["takeOpening"];
  caretKey?: string;
  transfer?: TransferHost;
  links?: RenderedLinks;
  reviewMarkdown?: string;
  snapshotPending?: boolean;
  renderCode?: (code: string, language: string) => ReactNode;
  /**
   * The corner over a block's code: its language field and Copy (live code block spec, decision 4), given the code, its
   * language, what to call with a new one ("" for plain text; none to return to the code) and what else the corner holds (a diagram's Done). Supplied
   * with `renderCode`, from the same lazily loaded module, because the languages are the reader's highlighter's and the
   * composer's first load must not reach it.
   */
  renderCorner?: (code: string, language: string, onLanguage: ((language?: string) => void) | undefined, extra: ReactNode) => ReactNode;
  /** Colours code as it is typed, from the same lazily loaded module; plain until it is given (live code block spec, decision 3). */
  colourCode?: CodeColour;
  /** The document being edited, when there is one: `[[` does not offer it to itself. */
  documentId?: string;
  /** The title the document being written saves with: `[[` and `@` bind a pick of a page with that title (same-title page picks spec). */
  writtenTitle?: string;
  /** What to open with. Later changes go in through the handle `onReady` gave. */
  markdown: string;
  editable: boolean;
  /**
   * The editor is built. `openedWith` is exactly the Markdown it was built from: `markdown` may
   * have moved on while it was building, and the caller then has to bring the editor up to date.
   */
  onReady: (editor: MarkdownEditor, openedWith: string) => void;
  /** The editor could not be built (or made nothing of a non-empty document). */
  onFail: () => void;
  onUserEdit: () => void;
  onImageRejected?: () => void;
  onReplaceImage?: ReplaceImage;
  onMarkdown?: (markdown: string) => void;
  /** Where a failure of something the editor does beside editing is said (a page `[[` offered to create). Without it, nothing is. */
  onNotice?: (message: string) => void;
  /** Draw the page's meta line (`DocumentMetaSlot`) right under the first `#` heading, where the document opens with one. */
  titleMeta?: boolean;
};

/**
 * The rendered editing surface (composer spec §11). It is imported once a page
 * is in the browser, so Milkdown and ProseMirror stay out of the first bundle
 * and never run on the server.
 *
 * It builds the editor once. Props other than `editable` are read through a ref
 * at the moment they are needed, so a re-render never rebuilds the editor.
 */
export function RenderedEditor(props: RenderedEditorProps) {
  const review = useContext(InlineReviewContext);
  const preparePaths = useRef<(() => void) | undefined>(undefined);
  const reviewRef = useRef(review);
  reviewRef.current = review;
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkdownEditor | null>(null);
  const [wikiViews, setWikiViews] = useState<{ key: string; dom: HTMLElement; raw: string }[]>([]);
  const [codeViews, setCodeViews] = useState<{ key: string; dom: HTMLElement; preview: HTMLElement; pre: HTMLElement; code: string; language: string; editing: boolean; setEditing: (value: boolean) => void; setLanguage: (language?: string) => void }[]>([]);
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [finder, setFinder] = useState<FindController | null>(null);
  const [image, setImage] = useState<ImageTarget | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    // The toolbar belongs to ProseMirror rather than React, so a React selection
    // validity update must explicitly refresh its visibility.
    const commentGroup = containerRef.current?.querySelector<HTMLElement>("[data-review-comment-control]");
    if (commentGroup) commentGroup.hidden = !review?.available;
  }, [review?.available]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // Its own host, so the two editors a Strict Mode double-mount briefly
    // builds never share a node, and the loser leaves nothing behind.
    const host = document.createElement("div");
    container.appendChild(host);
    let cancelled = false;
    const { localTargets } = latest.current;
    const toolbar = selectionToolbar({
      available: () => !!reviewRef.current?.available,
      run: view => {
        const native = view.dom.ownerDocument.getSelection();
        // A pointer preserves the native range; keyboard activation uses the
        // editor's stored selection after Tab has moved focus into the toolbar.
        const range = native && !native.isCollapsed && native.rangeCount && view.dom.contains(native.anchorNode)
          ? native.getRangeAt(0).cloneRange() : (() => {
            const from = view.domAtPos(view.state.selection.from);
            const to = view.domAtPos(view.state.selection.to);
            const selected = document.createRange();
            selected.setStart(from.node, from.offset); selected.setEnd(to.node, to.offset);
            return selected;
          })();
        reviewRef.current?.request(markdown => {
          updateEditorReviewPaths(view, markdown);
          return readReviewRange(view.dom, markdown, range).anchor ?? null;
        });
      },
    }, () => latest.current.links, { allowNavigation: !localTargets });
    const suggest = wikiLinkSuggest(localTargets ? {
      // Both [[ and @ use this same catalog. There is no create action or page ID to bind to.
      loadTargets: async () => ({
        targets: localTargets.map(({ title, sourceName }) => ({ title, sourceName, documentId: "", sourceId: "", editedAt: "" })),
        truncated: false,
      }),
    } : {
      // Read through the ref at the moment of use, like every other prop here.
      loadTargets: () => governanceRequest<LinkTargetsView>(`/api/workspaces/${latest.current.workspaceId}/link-targets`),
      excludeDocumentId: () => latest.current.documentId,
      writtenTitle: () => latest.current.writtenTitle,
      // A page made from `[[`: the Workspace's default Hub source, at its top (the same place a new note goes).
      createPage: async (title) => { await governanceRequest(`/api/workspaces/${latest.current.workspaceId}/documents`, "POST", { title, markdown: "" }); },
      onCreateFailed: (title) => latest.current.onNotice?.(`Couldn't create the document "${title}". The link is kept.`),
    });
    const slash = slashCommands();
    const gutter = blockGutter({
      available: (view, pos) => {
        const markdown = latest.current.reviewMarkdown;
        if (!reviewRef.current?.blockAvailable || markdown === undefined) return false;
        preparePaths.current?.();
        const element = editorReviewBlockElement(view, pos);
        return !!element && !!reviewBlockAnchor(element, markdown);
      },
      run: (view, pos) => reviewRef.current?.request(markdown => {
        updateEditorReviewPaths(view, markdown);
        const element = editorReviewBlockElement(view, pos);
        const anchor = element && reviewBlockAnchor(element, markdown);
        if (!anchor) {
          latest.current.onNotice?.("The block changed. Open its menu to try commenting again.");
          return null;
        }
        return selectionAnchorInBlock(view.dom, markdown, anchor, view.dom.ownerDocument.getSelection()) ?? anchor;
      }),
    }, () => {
      const { pathname } = window.location;
      const documentId = latest.current.documentId;
      return documentId && documentIdInPath(pathname) === documentId ? readerDocumentPath(container) : undefined;
    }, () => latest.current.transfer);
    const find = findReplace();
    // Keep Mod-F available immediately, but mount the form only on first use.
    const stopWaiting = find.controller.subscribe(() => {
      if (cancelled || !find.controller.getSnapshot().open) return;
      stopWaiting();
      setFinder(find.controller);
    });
    const emoji = emojiSuggest();
    const mention = atMentionSuggest({ targets: suggest.targets, excludeDocumentId: () => latest.current.documentId, writtenTitle: () => latest.current.writtenTitle });
    const links = $prose(() => new Plugin({ props: { nodeViews: {
      wiki_link(node) {
        const dom = document.createElement("span");
        dom.setAttribute("data-kh-wiki-raw", String(node.attrs.raw));
        dom.contentEditable = "false";
        const entry = { key: nextPlace(), dom, raw: String(node.attrs.raw) };
        queueMicrotask(() => { if (!cancelled) setWikiViews(previous => [...previous, entry]); });
        return { dom, ignoreMutation: () => true,
          stopEvent: event => !!(event.target as HTMLElement).closest("a"),
          destroy() { queueMicrotask(() => { if (!cancelled) setWikiViews(previous => previous.filter(item => item !== entry)); }); },
        };
      },
    } } }));
    // A widget after the opening `#` title, which is a slot React fills: the place the reader draws the same line.
    // It is no part of the document, and no key or click in it reaches the editor.
    const titleMeta = $prose(() => new Plugin({ props: { decorations(state) {
      const first = state.doc.firstChild;
      if (!first || first.type.name !== "heading" || first.attrs.level !== 1) return null;
      return DecorationSet.create(state.doc, [Decoration.widget(first.nodeSize, () => {
        const dom = document.createElement("div");
        dom.contentEditable = "false";
        dom.setAttribute("data-title-meta", "");
        queueMicrotask(() => { if (!cancelled) setTitleSlot(dom); });
        return dom;
      }, { key: "kh-title-meta", side: -1, ignoreSelection: true, stopEvent: () => true, destroy: (dom) => queueMicrotask(() => { if (!cancelled) setTitleSlot(current => current === dom ? null : current); }) })]);
    } } }));
    const codeControllers = new Map<HTMLElement, () => void>();
    const codes = $prose(() => new Plugin({
      props: {
        handleDOMEvents: {
          focus() { requestAnimationFrame(() => codeControllers.forEach(sync => sync())); return false; },
          blur() { requestAnimationFrame(() => codeControllers.forEach(sync => sync())); return false; },
        },
        nodeViews: {
          code_block(node, view, getPos) {
            const dom = document.createElement("div");
            // Holds the corner over the block (below).
            dom.className = "relative";
            const preview = document.createElement("div");
            preview.contentEditable = "false";
            // A diagram's Edit code shows when the block is pointed at (below).
            preview.className = "group/code";
            const pre = document.createElement("pre");
            pre.hidden = isDiagram(String(node.attrs.language ?? ""));
            const contentDOM = document.createElement("code");
            pre.appendChild(contentDOM);
            dom.append(preview, pre);
            const setEditing = (editing: boolean) => {
              current = { ...current, editing };
              pre.hidden = isDiagram(current.language) && !editing;
              publish();
              const pos = getPos();
              if (!editing && pos !== undefined) {
                // Done hides the caret's DOM. Leave the selection on the block,
                // as Escape does, before focus can re-enter the stale text selection.
                const { doc, selection, tr } = view.state;
                const block = doc.nodeAt(pos);
                if (block && selection.from > pos && selection.to < pos + block.nodeSize) {
                  view.dispatch(tr.setSelection(NodeSelection.create(doc, pos)));
                }
              }
              if (editing) {
                if (pos !== undefined) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)));
                view.focus();
              }
            };
            // A press on a drawn diagram is a press into its code, as Notion's is; the corner's own
            // buttons still handle their press and must not toggle twice.
            preview.addEventListener("mousedown", event => {
              if (!view.editable || event.button !== 0 || !isDiagram(current.language) || current.editing) return;
              // A drawn diagram can hold its own controls: its source disclosure, a link. A press on one is for it.
              if (event.target instanceof Element && event.target.closest("button, a, summary, input, select, textarea, label, [role='button']")) return;
              event.preventDefault();
              setEditing(true);
            });
            // Rewrites the fence's language: the attribute is what Markdown writes after the backticks, and "" writes none.
            // Without one it only returns to the code, as Escape in the field does. The code takes the focus only from
            // the corner, never from wherever a field left by a click elsewhere let it go.
            const setLanguage = (language?: string) => {
              const pos = getPos();
              const actual = pos === undefined ? null : view.state.doc.nodeAt(pos);
              if (pos === undefined || actual?.type.name !== "code_block" || !view.editable) return;
              // A language taken in the field is the one a new block starts with (decision 14), even when it is the block's already.
              if (language !== undefined) rememberCodeLanguage(language);
              if (language !== undefined && String(actual.attrs.language ?? "") !== language) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...actual.attrs, language }));
              if (!preview.contains(document.activeElement)) return;
              // Back to the code, at its end when the caret was elsewhere.
              const block = view.state.doc.nodeAt(pos)!;
              const { from, to } = view.state.selection;
              if (!(from > pos && to < pos + block.nodeSize)) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + block.nodeSize - 1)));
              view.focus();
            };
            let current = { key: nextPlace(), dom, preview, pre, code: node.textContent, language: String(node.attrs.language ?? ""), editing: false, setEditing, setLanguage };
            const publish = () => queueMicrotask(() => { if (!cancelled) setCodeViews(previous => previous.some(item => item.dom === dom) ? previous.map(item => item.dom === dom ? current : item) : [...previous, current]); });
            const sync = () => {
              const pos = getPos();
              if (pos === undefined) return;
              // The caret on the block's first line is where the corner sits: the corner steps aside (globals.css).
              const block = view.state.doc.nodeAt(pos);
              const { head } = view.state.selection;
              const firstLine = !!block && view.hasFocus() && head > pos && head < pos + block.nodeSize && !block.textBetween(0, head - pos - 1).includes("\n");
              dom.toggleAttribute("data-caret-first-line", firstLine);
              if (!isDiagram(current.language)) return;
              // Escape in the code selects the block: that ends the editing state, as "Done editing code" does.
              if (current.editing) {
                if (view.state.selection instanceof NodeSelection && view.state.selection.from === pos) setEditing(false);
                return;
              }
              if (!view.hasFocus()) return;
              const actual = view.state.doc.nodeAt(pos);
              const { from, to } = view.state.selection;
              if (actual && from > pos && to < pos + actual.nodeSize) {
                pre.hidden = false;
                current = { ...current, editing: true };
                publish();
              }
            };
            codeControllers.set(dom, sync);
            publish();
            return { dom, contentDOM,
              update(next) {
                if (next.type !== node.type) return false;
                const language = String(next.attrs.language ?? "");
                if (next.textContent !== current.code || language !== current.language) {
                  // A block made a diagram is being worked on: it stays open until it is closed. Any other is its code.
                  const editing = isDiagram(language) && (current.editing || !isDiagram(current.language));
                  current = { ...current, code: next.textContent, language, editing };
                  pre.hidden = isDiagram(language) && !editing;
                  publish();
                }
                return true;
              },
              stopEvent: event => preview.contains(event.target as Node),
              ignoreMutation: mutation => mutation.type !== "selection" && !contentDOM.contains(mutation.target),
              destroy() {
                codeControllers.delete(dom);
                queueMicrotask(() => { if (!cancelled) setCodeViews(previous => previous.filter(item => item.dom !== dom)); });
              },
            };
          },
        },
      },
      view: () => ({ update: () => codeControllers.forEach(sync => sync()) }),
    }));
    const colour = $prose(() => codeColourPlugin(() => latest.current.colourCode));
    const caretKey = latest.current.caretKey;
    const languageMemory = $prose(codeLanguageMemory);
    const openedWith = latest.current.markdown;
    const opening = new AbortController();
    createMarkdownEditor({
      openingSignal: opening.signal,
      takeOpening: latest.current.takeOpening,
      root: host,
      initialDocumentKey: caretKey ? JSON.stringify([latest.current.workspaceId, caretKey]) : undefined,
      markdown: openedWith,
      className: `kh-editor ${MARKDOWN_PROSE}`,
      ariaLabel: "Content",
      editable: latest.current.editable,
      onUserEdit: () => latest.current.onUserEdit(),
      onImageRejected: () => latest.current.onImageRejected?.(),
      onMarkdown: latest.current.onMarkdown ? markdown => latest.current.onMarkdown?.(markdown) : undefined,
      allowImage: (src) => !localTargets && isAllowedMarkdownImageSrc(src, { origin: window.location.origin }),
      extraPlugins: [editorReviewPathsPlugin, ...(caretKey ? [$prose(() => caretMemory(caretKey))] : []), ...toolbar.plugins, ...suggest.plugins, ...slash.plugins, ...emoji.plugins, ...mention.plugins, ...(latest.current.titleMeta ? [titleMeta] : []), ...(latest.current.links ? [links] : []), ...(latest.current.renderCode ? [codes, colour, languageMemory] : []), find.plugin, gutter, mobileFormatBar, tableActions(), taskCheckbox(), imageActions(setImage)],
      configure: (ctx) => {
        // Keep the original Markdown, but give the browser no URL to load or follow, even
        // through middle-click or its context menu. The saved reader resolves local wiki links.
        if (localTargets) ctx.update(editorViewOptionsCtx, previous => ({
          ...previous,
          markViews: { ...previous.markViews, link: () => ({ dom: document.createElement("span") }) },
          nodeViews: { ...previous.nodeViews, image: node => {
            const dom = document.createElement("span");
            dom.textContent = `[${node.attrs.alt || "Image"} · images disabled]`;
            dom.className = "text-kh-text-muted";
            return { dom };
          } },
        }));
        toolbar.configure(ctx);
        suggest.configure(ctx);
        slash.configure(ctx);
        emoji.configure(ctx);
        mention.configure(ctx);
      },
    }).then(
      (editor) => {
        if (cancelled) {
          void editor.destroy().catch(() => undefined);
          return;
        }
        editorRef.current = editor;
        // `editable` may have changed while the editor was building, when the effect below had no handle yet.
        editor.setEditable(latest.current.editable);
        // And the highlighter may have arrived then too.
        if (latest.current.colourCode) editor.action(ctx => { const view = ctx.get(editorViewCtx); view.dispatch(view.state.tr.setMeta(codeColourKey, RECOLOUR)); });
        latest.current.onReady(editor, openedWith);
      },
      () => {
        if (!cancelled) latest.current.onFail();
      },
    );
    return () => {
      cancelled = true;
      opening.abort();
      stopWaiting();
      const editor = editorRef.current;
      editorRef.current = null;
      if (editor) void editor.destroy().catch(() => undefined);
      host.remove();
    };
  }, []);

  useEffect(() => {
    editorRef.current?.setEditable(props.editable);
  }, [props.editable]);

  // The highlighter arrives after the editor is built: colour what is already there.
  useEffect(() => {
    editorRef.current?.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setMeta(codeColourKey, RECOLOUR));
    });
  }, [props.colourCode]);

  useLayoutEffect(() => {
    editorRef.current?.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(preserveEditorSelection(view, view.state.tr));
    });
  }, [review]);

  useLayoutEffect(() => {
    const root = containerRef.current;
    const editor = editorRef.current;
    if (!root || !editor) return;
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const doc = view.state.doc;
    const large = doc.childCount >= 1000;
    // Decorations are discarded by the first document change. Rebuilding
    // thousands of review paths during a burst can take longer than the
    // interval between snapshots. Explicit comment actions still prove
    // their selection synchronously against the latest text.
    if (props.snapshotPending) return;
    let frame: number | undefined;
    let prepared = false;
    const controller = new AbortController();
    let projection: CanonicalReviewBlock[] | undefined;
    function refresh() {
      if (prepared || view.isDestroyed || view.state.doc !== doc) return;
      prepared = true;
      if (updateEditorReviewPaths(view, props.reviewMarkdown, projection)) {
        frame = requestAnimationFrame(() => root?.dispatchEvent(new CustomEvent("kh:review-dom-ready", { bubbles: true })));
      }
    }
    // In long notes without discussions, wait for a selection or a block menu.
    // Capture runs before the review UI reads the selection's DOM paths.
    const defer = doc.childCount >= 100 && review?.needsPaths === false;
    const owner = view.dom.ownerDocument;
    function onSelection() {
      const selection = owner.getSelection();
      if (selection && !selection.isCollapsed && view.dom.contains(selection.anchorNode)) refresh();
    }
    // Restore the per-paragraph hover buttons after typing settles, even
    // when the reader never opens a menu or selects text.
    const markdown = props.reviewMarkdown;
    const background = markdown && markdown.length >= 12000;
    const job = background ? analyze("review", markdown, controller.signal).then(blocks => { projection = blocks; }) : undefined;
    const timer = defer || large || background ? setTimeout(async () => {
      await job;
      if (!controller.signal.aborted) refresh();
    }, defer ? 2000 : large ? 800 : 0) : undefined;
    if (defer || large || background) {
      preparePaths.current = refresh;
      owner.addEventListener("selectionchange", onSelection, true);
      // Reading the native selection can force layout of the just-revealed
      // article. An unfocused editor with a caret has no range to decorate.
      if (!view.state.selection.empty || view.dom.contains(owner.activeElement)) onSelection();
    } else refresh();
    return () => {
      controller.abort();
      preparePaths.current = undefined;
      owner.removeEventListener("selectionchange", onSelection, true);
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [props.reviewMarkdown, props.snapshotPending, props.renderCode, wikiViews, codeViews, review?.needsPaths]);

  // A plain click on a link edits the text around it and never navigates, editable or not
  // (a non-editable anchor would follow itself); ⌘/Ctrl-click follows it, as the reader's links do.
  function followLinkOnModifierClick(event: MouseEvent<HTMLDivElement>) {
    const link = (event.target as HTMLElement).closest("a");
    if (link && props.localTargets) { event.preventDefault(); return; }
    if (!link || link.closest("[data-kh-wiki-raw]")) return;
    event.preventDefault();
    const href = link.getAttribute("href");
    const target = href ? storedLinkTarget(href, props.links) : null;
    if (target && (event.metaKey || event.ctrlKey)) window.open(target, "_blank", "noopener,noreferrer");
  }

  return <><div ref={containerRef} data-local-editor={props.localTargets ? "" : undefined} onClick={followLinkOnModifierClick} />
    {props.editable && props.onReplaceImage && (
      <ImageActions target={image} onReplace={props.onReplaceImage} onTargetChange={setImage} />
    )}
    {wikiViews.map(({ key, dom, raw }) => {
    const parts = parseWikiLinkParts(raw.slice(2, -2));
    const attributes = parts.target ? { [WIKILINK_TARGET]: parts.target, ...(parts.fragment ? { [WIKILINK_FRAGMENT]: parts.fragment } : {}) } : { [WIKILINK_ANCHOR]: headingSlug(parts.fragment ?? "") };
    return createPortal(<MarkdownAnchor links={props.links} {...attributes}>{parts.alias ?? (parts.target || parts.fragment)}</MarkdownAnchor>, dom, key);
  })}{titleSlot ? createPortal(<DocumentMetaSlot />, titleSlot) : null}{finder ? createPortal(<FindBar controller={finder} />, finder.mount) : null}{codeViews.map(entry => createPortal(isDiagram(entry.language) && !entry.editing ? <>
    <div data-inline-code-preview>{props.renderCode?.(entry.code, entry.language)}</div>
    {/* Under every block it was a line of chrome read past on each scroll, and room the saved page does not
        have. Over the block's lower corner instead, taking none, shown on pointing, on keyboard focus and
        always where nothing can point (reader-measure spec §5). A diagram's only: other blocks are their code. */}
    <button type="button" className="absolute bottom-1.5 right-1.5 rounded-md bg-kh-bg-subtle px-1.5 text-caption text-kh-text-muted opacity-0 transition-opacity hover:text-kh-text focus-visible:opacity-100 group-hover/code:opacity-100 [@media(hover:none)]:opacity-100" onClick={() => entry.setEditing(true)}>Edit code</button>
  </> : (
    // The reader's corner, over the code's top right: the language and Copy (live code block spec, decision 4).
    // A locked document's field only reads. Done is the diagram's way back, so it stands on its own while the corner has
    // not loaded, or cannot.
    props.renderCorner?.(entry.code, entry.language, props.editable ? entry.setLanguage : undefined, isDiagram(entry.language) && doneButton(entry, "px-1.5")) ?? (isDiagram(entry.language) ? doneButton(entry, "absolute right-1.5 top-1.5 h-6 rounded-md bg-kh-bg-subtle px-1.5") : null)
  ), entry.preview, entry.key))}</>;
}
