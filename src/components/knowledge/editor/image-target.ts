import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import type { ImageInsertion, InsertImages } from "@/lib/note-images";
import { selectedImage } from "./image-insertion";

export type ImageTarget = {
  element: HTMLImageElement;
  view: EditorView;
  pos: number;
  node: ProseNode;
  prepareReplacement: () => ImageInsertion;
  selectionTarget: () => ImageTarget | null;
};

export type ImageEdit = { target: ImageTarget; kind: "alt" | "layout" | "caption" | "preview" };

export function currentImage(view: EditorView, pos: number, node: ProseNode) {
  return !view.isDestroyed && view.editable && pos <= view.state.doc.content.size && view.state.doc.nodeAt(pos) === node;
}

export function changeImage(view: EditorView, pos: number, node: ProseNode, change: { alt: string } | { src: string } | { layout: string } | { caption: string } | null) {
  if (!currentImage(view, pos, node) || view.composing) return false;
  const tr = view.state.tr;
  if (change) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...change }, node.marks);
  else tr.delete(pos, pos + node.nodeSize);
  if (change && ("layout" in change || "caption" in change)) tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(closeHistory(tr));
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

/** Confirm the actual editor node, whether it is a single img or a captioned figure. */
export function imagePosition(view: EditorView, el: EventTarget | null) {
  if (!view.editable || !(el instanceof HTMLElement)) return null;
  const root = el.closest("[data-kh-figure]") ?? el;
  if (!root.matches("[data-kh-figure], img[data-kh-src]") || !view.dom.contains(root)) return null;
  const pos = view.posAtDOM(root, 0);
  return pos >= 0 && view.nodeDOM(pos) === root && view.state.doc.nodeAt(pos)?.type.name === "image" ? pos : null;
}

/** One control for the whole editor. Never put a button inside an image's Markdown link
 * or turn a ProseMirror separator, diagram or code preview into an editable image. */
export function imageActions(onTargetChange: (target: ImageTarget | null) => void, onEdit?: (edit: ImageEdit) => void) {
  const pending = new Set<{ pos: number; node: ProseNode }>();
  // Text edits update the view on every keystroke. Notify React only when
  // there is an image to show or a previous target to clear.
  let hadTarget = false;
  function show(next: ImageTarget | null) {
    if (!next && !hadTarget) return;
    hadTarget = !!next;
    onTargetChange(next);
  }

  function track(tr: Transaction) {
    if (!tr.docChanged) return;
    for (const anchor of pending) {
      const mapped = tr.mapping.mapResult(anchor.pos, 1);
      if (mapped.deleted || tr.doc.nodeAt(mapped.pos) !== anchor.node) pending.delete(anchor);
      else anchor.pos = mapped.pos;
    }
  }

  function target(view: EditorView, pos: number): ImageTarget | null {
    const node = view.state.doc.nodeAt(pos);
    const dom = view.nodeDOM(pos);
    const element = dom instanceof HTMLImageElement ? dom : dom instanceof HTMLElement && dom.querySelector("img[data-kh-src]");
    if (!view.editable || node?.type.name !== "image" || !(element instanceof HTMLImageElement)) return null;
    return {
      view, pos, element, node,
      selectionTarget: () => selectedImage(view.state.selection) ? target(view, view.state.selection.from) : null,
      prepareReplacement() {
        // Each failed replacement remains retryable until this occurrence
        // changes or its upload is dismissed, independently of later picks.
        const anchor = { pos, node };
        const lifetime = new AbortController();
        pending.add(anchor);
        lifetime.signal.addEventListener("abort", () => pending.delete(anchor), { once: true });
        const insert: InsertImages = images => pending.delete(anchor) && images.length === 1 &&
          changeImage(view, anchor.pos, node, { src: images[0].url });
        insert.valid = () => pending.has(anchor) && currentImage(view, anchor.pos, node);
        return { insert, lifetime };
      },
    };
  }

  function atElement(view: EditorView, el: EventTarget | null) {
    const pos = imagePosition(view, el);
    return pos === null ? null : target(view, pos);
  }

  function edit(view: EditorView, event: MouseEvent, kind: "preview" | "caption") {
    if (!onEdit || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
    const image = atElement(view, event.target);
    if (!image || (kind === "preview" && !image.element.getAttribute("src"))) return false;
    event.preventDefault();
    onEdit({ target: image, kind });
    return true;
  }

  return $prose(() => new Plugin({
    state: { init: () => null, apply: tr => { track(tr); return null; } },
    props: {
      handleDOMEvents: {
        pointerover(view, event) {
          // A keyboard user can move the pointer without moving focus.
          if (view.dom.ownerDocument.activeElement?.closest("[data-image-toolbar]")) return false;
          const image = atElement(view, event.target);
          if (image) show(image);
          return false;
        },
        dblclick(view, event) {
          return event.target instanceof HTMLImageElement && edit(view, event, "preview");
        },
        click(view, event) {
          return event.target instanceof HTMLElement && event.target.hasAttribute("data-kh-caption-text") && edit(view, event, "caption");
        },
      },
    },
    view() {
      return {
        update(view, previous) {
          const { selection, doc } = view.state;
          if (doc === previous.doc && selection.eq(previous.selection)) return;
          show(selectedImage(selection) ? target(view, selection.from) : null);
        },
        destroy() { pending.clear(); },
      };
    },
  }));
}
