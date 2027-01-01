import { Dialog } from "@base-ui-components/react/dialog";
import { autoUpdate } from "@floating-ui/dom";
import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from "@/components/ui/menu";
import { IMAGE_TYPES, type InsertImages } from "@/lib/note-images";
import { selectedImage } from "./image-insertion";

export type ImageTarget = {
  element: HTMLImageElement;
  view: EditorView;
  pos: number;
  node: ProseNode;
  prepareReplacement: () => InsertImages;
  selectionTarget: () => ImageTarget | null;
};

function currentImage(view: EditorView, pos: number, node: ProseNode) {
  return !view.isDestroyed && view.editable && pos <= view.state.doc.content.size && view.state.doc.nodeAt(pos) === node;
}

function changeImage(view: EditorView, pos: number, node: ProseNode, change: { alt: string } | { src: string } | null) {
  if (!currentImage(view, pos, node) || view.composing) return false;
  const tr = view.state.tr;
  if (change) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...change }, node.marks);
  else tr.delete(pos, pos + node.nodeSize);
  view.dispatch(closeHistory(tr));
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

/** One control for the whole editor. Never put a button inside an image's Markdown link
 * or turn a ProseMirror separator, diagram or code preview into an editable image. */
export function imageActions(onTargetChange: (target: ImageTarget | null) => void) {
  let pending: { pos: number; node: ProseNode } | null = null;
  // Text edits update the view on every keystroke. Notify React only when
  // there is an image to show or a previous target to clear.
  let hadTarget = false;
  function show(next: ImageTarget | null) {
    if (!next && !hadTarget) return;
    hadTarget = !!next;
    onTargetChange(next);
  }

  function track(tr: Transaction) {
    if (!pending || !tr.docChanged) return;
    const mapped = tr.mapping.mapResult(pending.pos, 1);
    if (mapped.deleted || tr.doc.nodeAt(mapped.pos) !== pending.node) pending = null;
    else pending.pos = mapped.pos;
  }

  function target(view: EditorView, pos: number): ImageTarget | null {
    const node = view.state.doc.nodeAt(pos);
    const element = view.nodeDOM(pos);
    if (!view.editable || node?.type.name !== "image" || !(element instanceof HTMLImageElement)) return null;
    return {
      view, pos, element, node,
      selectionTarget: () => selectedImage(view.state.selection) ? target(view, view.state.selection.from) : null,
      prepareReplacement(): InsertImages {
        // Follow changes before this occurrence, even if the same asset appears elsewhere.
        const anchor = { pos, node };
        pending = anchor;
        return images => {
          if (pending !== anchor) return false;
          pending = null;
          return images.length === 1 && changeImage(view, anchor.pos, node, { src: images[0].url });
        };
      },
    };
  }

  return $prose(() => new Plugin({
    state: { init: () => null, apply: tr => { track(tr); return null; } },
    props: {
      handleDOMEvents: {
        pointerover(view, event) {
          // A keyboard user can move the pointer without moving focus.
          if (view.dom.ownerDocument.activeElement?.hasAttribute("data-image-actions")) return false;
          const image = event.target;
          if (view.editable && image instanceof HTMLImageElement && image.hasAttribute("data-kh-src")) {
            const pos = view.posAtDOM(image, 0);
            if (pos >= 0 && view.nodeDOM(pos) === image) show(target(view, pos));
          }
          return false;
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
        destroy() { pending = null; },
      };
    },
  }));
}

export type ReplaceImage = (file: File, insert: InsertImages) => void;

type ImageHandlers = {
  onReplace: ReplaceImage;
  onTargetChange: (target: ImageTarget | null) => void;
};

/** A passive refresh (for example a save in a second tab) can clear the
 * hover target. Keep a draft mounted until its author saves or dismisses it. */
export function ImageActions({ target, ...handlers }: ImageHandlers & { target: ImageTarget | null }) {
  const [editing, setEditing] = useState<ImageTarget | null>(null);
  const active = editing ?? target;
  return active && createPortal(
    <ImageControls {...handlers} hovered={active} editing={!!editing} setEditing={setEditing} />,
    document.body,
  );
}

function ImageControls({ hovered, onReplace, onTargetChange, editing, setEditing }: ImageHandlers & {
  hovered: ImageTarget;
  editing: boolean;
  setEditing: (target: ImageTarget | null) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const replacement = useRef<InsertImages | null>(null);
  const [menu, setMenu] = useState<ImageTarget | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const target = menu ?? hovered;
  const { view, element, pos, node } = target;
  const stale = editing && (saveFailed || !currentImage(view, pos, node));

  function finishEdit() {
    // The menu or modal still owns focus during the click. Its trigger can
    // disappear with the image, so return to the editor after it closes.
    requestAnimationFrame(() => {
      if (!view.isDestroyed && view.editable && document.activeElement === document.body) view.focus();
    });
  }

  useLayoutEffect(() => {
    const button = trigger.current!;
    const pane = element.closest(".kh-document-pane");
    const position = () => {
      const box = element.getBoundingClientRect();
      const bounds = pane?.getBoundingClientRect();
      const top = Math.max(box.top, bounds?.top ?? 0, 0);
      const right = Math.min(box.right, bounds?.right ?? innerWidth, innerWidth);
      const edge = Math.min(bounds?.right ?? innerWidth, innerWidth);
      button.hidden = !element.isConnected || !box.width || right <= box.left || top >= Math.min(box.bottom, bounds?.bottom ?? innerHeight, innerHeight);
      const left = box.width < 2 * button.offsetWidth ? Math.min(right - 2, edge - button.offsetWidth) : right - button.offsetWidth - 4;
      button.style.left = Math.max(0, left) + "px";
      button.style.top = (top + 4) + "px";
    };
    const stop = autoUpdate(element, button, position);
    const onTab = (event: KeyboardEvent) => {
      if (button.hidden || event.key !== "Tab" || event.shiftKey || event.isComposing) return;
      const selected = target.selectionTarget();
      if (!selected) return;
      event.preventDefault();
      event.stopPropagation();
      if (selected.element !== element) onTargetChange(selected);
      button.focus();
    };
    const leave = (event: PointerEvent) => {
      if (menu || editing || button.contains(event.target as Node) || document.activeElement === button) return;
      if (event.target instanceof HTMLImageElement && view.dom.contains(event.target) && event.target.hasAttribute("data-kh-src")) return;
      if (!selectedImage(view.state.selection) || view.state.selection.from !== pos) onTargetChange(target.selectionTarget());
    };
    view.dom.addEventListener("keydown", onTab, true);
    document.addEventListener("pointerover", leave);
    return () => {
      stop();
      view.dom.removeEventListener("keydown", onTab, true);
      document.removeEventListener("pointerover", leave);
    };
  }, [view, element, pos, target, menu, editing, onTargetChange]);

  return <div onKeyDown={event => event.stopPropagation()}>
    <MenuRoot open={!!menu} onOpenChange={open => setMenu(open ? target : null)}>
      <MenuTrigger ref={trigger} data-image-actions="" aria-label="Image actions" className={buttonClasses({ variant: "secondary", icon: true, className: "fixed z-20" })}
        onKeyDown={event => {
          if (event.key === "Escape" && !menu) { event.preventDefault(); event.stopPropagation(); view.focus(); }
        }}>
        <MoreHorizontal size={16} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onClick={() => {
          replacement.current = target.prepareReplacement();
          picker.current?.click();
        }}>Replace image</MenuItem>
        <MenuItem onClick={() => { setSaveFailed(false); setEditing(target); }}>Edit alt text</MenuItem>
        <MenuItem onClick={() => { changeImage(view, pos, node, null); finishEdit(); }}>Remove from document</MenuItem>
      </MenuContent>
    </MenuRoot>
    <input ref={picker} type="file" hidden accept={IMAGE_TYPES.join(",")} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      const insert = replacement.current;
      replacement.current = null;
      if (file && insert) onReplace(file, insert);
    }} />
    <Dialog.Root open={editing} onOpenChange={open => { if (!open) setEditing(null); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup className={dialogPopupClasses("w-[min(26rem,92vw)]")}>
          <Dialog.Title className="text-title font-semibold">Edit alt text</Dialog.Title>
          <Dialog.Description className="mt-1 text-body text-kh-text-muted">Describe the image for readers who cannot see it. Leave this blank for a decorative image.</Dialog.Description>
          <form className="mt-4 space-y-4" onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            if (stale) return;
            const alt = String(new FormData(event.currentTarget).get("alt") ?? "");
            if (alt !== node.attrs.alt && !changeImage(view, pos, node, { alt })) {
              setSaveFailed(true);
              return;
            }
            setEditing(null);
            finishEdit();
          }}>
            <Input aria-label="Alt text" name="alt" defaultValue={node.attrs.alt ?? ""} />
            {stale && <p role="alert" className="text-body-sm text-kh-danger">The document changed. Copy your description, then reopen the image to edit it.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={stale}>Save</Button>
            </div>
          </form>
          <DialogCloseButton />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  </div>;
}
