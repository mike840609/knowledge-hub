import { Dialog } from "@base-ui-components/react/dialog";
import { autoUpdate } from "@floating-ui/dom";
import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BottomSheet, SheetMenu, SheetMenuItem } from "@/components/ui/bottom-sheet";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from "@/components/ui/menu";
import { imageAccept, type ImageReplacement } from "@/lib/note-images";
import { imageLayoutValue, parseImageLayout, type ImageLayout } from "@/shared/markdown/image-layout";
import { usesTouch } from "../use-touch";
import { selectedImage } from "./image-insertion";
import { ImageLayoutForm, ImageLayoutPanel, ImageResizeGrips } from "./image-layout-controls";
import { isImageRow } from "./image-row";
import { imageRowActions, type ImageChange } from "./image-row-actions";

export type ImageTarget = {
  element: HTMLImageElement;
  view: EditorView;
  pos: number;
  node: ProseNode;
  /** One of two or three side by side, where its own width and alignment wait. */
  inRow: boolean;
  prepareReplacement: () => ImageReplacement;
  selectionTarget: () => ImageTarget | null;
};

function currentImage(view: EditorView, pos: number, node: ProseNode) {
  return !view.isDestroyed && view.editable && pos <= view.state.doc.content.size && view.state.doc.nodeAt(pos) === node;
}

function changeImage(view: EditorView, pos: number, node: ProseNode, change: { alt: string } | { src: string } | { layout: string } | ImageChange | null) {
  // A stored replacement has waited for what was being composed, as long as it was worth waiting.
  if (!currentImage(view, pos, node) || (view.composing && !(change && "src" in change))) return false;
  const tr = typeof change === "function" ? change(view.state) : view.state.tr;
  if (!tr) return false;
  if (!change) tr.delete(pos, pos + node.nodeSize);
  else if (typeof change !== "function") tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...change }, node.marks);
  if (change && "layout" in change) tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(closeHistory(tr));
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

/** One control for the whole editor. Never put a button inside an image's Markdown link
 * or turn a ProseMirror separator, diagram or code preview into an editable image. */
export function imageActions(onTargetChange: (target: ImageTarget | null) => void) {
  // The images new ones are on their way for. A failed one can be retried after another was chosen.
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
    const element = view.nodeDOM(pos);
    if (!view.editable || node?.type.name !== "image" || !(element instanceof HTMLImageElement)) return null;
    return {
      view, pos, element, node, inRow: isImageRow(view.state.doc.resolve(pos).parent),
      selectionTarget: () => selectedImage(view.state.selection) ? target(view, view.state.selection.from) : null,
      prepareReplacement(): ImageReplacement {
        // Follow changes before this occurrence, even if the same asset appears elsewhere.
        const anchor = { pos, node };
        pending.add(anchor);
        return Object.assign((images: readonly { url: string }[]) =>
          pending.delete(anchor) && images.length === 1 && changeImage(view, anchor.pos, node, { src: images[0].url }), {
          position: () => pending.has(anchor) ? anchor.pos : null,
        });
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
        destroy() { pending.clear(); },
      };
    },
  }));
}

export type ReplaceImage = (file: File, replacement: ImageReplacement) => void;

type ImageHandlers = {
  onReplace: ReplaceImage;
  onTargetChange: (target: ImageTarget | null) => void;
};

type ImageEdit = { target: ImageTarget; kind: "alt" | "layout" };
type ImageAction = { label: string; run: () => void };
const EDIT_TITLE = { alt: "Edit alt text", layout: "Size and alignment" };
const ALT_HELP = "Describe the image for readers who cannot see it. Leave this blank for a decorative image.";

/** A passive refresh (for example a save in a second tab) can clear the
 * hover target. Keep a draft mounted until its author saves or dismisses it. */
export function ImageActions({ target, onTargetChange, onReplace }: ImageHandlers & { target: ImageTarget | null }) {
  const [editing, setEditing] = useState<ImageEdit | null>(null);
  const active = editing?.target ?? target;
  // Closing the menu can put the pointer back over the paragraph. Keep
  // the file input mounted even if that dismisses the hover controls.
  const picker = useRef<HTMLInputElement>(null);
  const replacement = useRef<ImageReplacement | null>(null);
  function pick(image: ImageTarget) {
    replacement.current = image.prepareReplacement();
    if (!picker.current) return;
    picker.current.accept = imageAccept();
    picker.current.click();
  }
  return <>
    <input ref={picker} type="file" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      const chosen = replacement.current;
      replacement.current = null;
      if (file && chosen) onReplace(file, chosen);
    }} />
    {active && createPortal(
      <ImageControls hovered={active} onPick={pick} onTargetChange={onTargetChange} editing={editing?.kind} setEditing={setEditing} />,
      document.body,
    )}
  </>;
}

/** The controls live outside the editor to keep image links and clipboard
 * HTML intact. Clip them to the same area as the photo in a pane or table. */
function trackImageControls(image: HTMLImageElement, button: HTMLButtonElement, outline: HTMLDivElement) {
  const pane = image.closest(".kh-document-pane");
  const toolbar = pane?.querySelector(".kh-document-toolbar");
  const table = image.closest(".kh-markdown-table");
  return autoUpdate(image, button, () => {
    const box = image.getBoundingClientRect();
    const bounds = pane?.getBoundingClientRect();
    const region = table?.getBoundingClientRect();
    const start = Math.max(bounds?.left ?? 0, region?.left ?? 0, 0);
    const ceiling = Math.max(bounds?.top ?? 0, toolbar?.getBoundingClientRect().bottom ?? 0, 0);
    const floor = Math.min(bounds?.bottom ?? innerHeight, innerHeight);
    const left = Math.max(box.left, start);
    const right = Math.min(box.right, bounds?.right ?? innerWidth, region?.right ?? innerWidth, innerWidth);
    const top = Math.max(box.top, ceiling);
    const bottom = Math.min(box.bottom, floor);
    button.hidden = outline.hidden = !image.isConnected || right <= left || bottom <= top;
    if (button.hidden) return;
    // Keep grips in the visible portion, even on a tall portrait.
    Object.assign(outline.style, {
      left: left + "px", top: top + "px", width: (right - left) + "px", height: (bottom - top) + "px",
    });
    // Keep the center and the right grip clear of the menu. For a small
    // thumbnail the button can move above or below the image.
    const inset = (bottom - top) / 2 < button.offsetHeight + 26 ? 24 : 4;
    const outside = right - left <= 2 * (button.offsetWidth + inset);
    const above = top - button.offsetHeight;
    const y = outside ? (above >= ceiling ? above : bottom) : top + 4;
    button.style.left = Math.max(start, right - button.offsetWidth - (outside ? 0 : inset)) + "px";
    button.style.top = Math.max(ceiling, Math.min(y, floor - button.offsetHeight)) + "px";
  });
}

function ImageControls({ hovered, onPick, onTargetChange, editing, setEditing }: {
  hovered: ImageTarget;
  onPick: (target: ImageTarget) => void;
  onTargetChange: ImageHandlers["onTargetChange"];
  editing?: ImageEdit["kind"];
  setEditing: (edit: ImageEdit | null) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<ImageTarget | null>(null);
  const [actions, setActions] = useState<ImageAction[]>([]);
  /** The actions and their edits come up from the bottom. Decided as the menu opens. */
  const [inSheet, setInSheet] = useState(false);
  const applied = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const target = menu ?? hovered;
  const { view, element, pos, node } = target;
  const stale = !!editing && (saveFailed || !currentImage(view, pos, node));
  const initial: ImageLayout = parseImageLayout(node.attrs.layout) ?? { width: null, align: "left" };

  function finishEdit(dragFocus?: Element | null) {
    // The sheet takes the focus with it until it has gone.
    applied.current = true;
    if (inSheet) return;
    // Closing a popup restores the trigger if it survived the edit. Give
    // focus back to the editor unless the user already moved elsewhere.
    const button = trigger.current;
    requestAnimationFrame(() => {
      if (view.isDestroyed || !view.editable) return;
      const current = document.activeElement;
      // The menu can still hold it while it fades out.
      if (current === document.body || current === button || current === dragFocus || current?.closest('[role="menu"]')) view.focus();
    });
  }

  function applyLayout(layout: ImageLayout, dragFocus?: Element | null) {
    const changed = layout.width !== initial.width || layout.align !== initial.align;
    if (changed && !changeImage(view, pos, node, { layout: imageLayoutValue(layout) })) {
      setSaveFailed(true);
      return;
    }
    setEditing(null);
    finishEdit(dragFocus);
  }

  /** What can be done with this picture. Read once, as the menu opens, so that it does not change while it closes. */
  function offer(): ImageAction[] {
    const edit = (kind: ImageEdit["kind"]) => () => { setSaveFailed(false); setEditing({ target, kind }); };
    const change = (to: Parameters<typeof changeImage>[3]) => () => { changeImage(view, pos, node, to); finishEdit(); };
    return [
      ...(element.getAttribute("src") && !target.inRow ? [{ label: EDIT_TITLE.layout, run: edit("layout") }] : []),
      ...(currentImage(view, pos, node) ? imageRowActions(view, pos) : []).map(({ label, change: to }) => ({ label, run: change(to) })),
      { label: "Replace image", run: () => onPick(target) },
      { label: EDIT_TITLE.alt, run: edit("alt") },
      { label: "Remove from document", run: change(null) },
    ];
  }

  useLayoutEffect(() => {
    const button = trigger.current!;
    const outline = frame.current!;
    const stop = trackImageControls(element, button, outline);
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
      if (menu || editing || button.contains(event.target as Node) || outline.contains(event.target as Node) || document.activeElement === button) return;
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

  const altForm = (
    <form className="space-y-4" onSubmit={event => {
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
      <Input aria-label="Alt text" name="alt" autoFocus={inSheet} defaultValue={node.attrs.alt ?? ""} />
      {stale && <p role="alert" className="text-body-sm text-kh-danger">The document changed. Copy your description, then reopen the image to edit it.</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={stale}>Save</Button>
      </div>
    </form>
  );

  return <div onKeyDown={event => event.stopPropagation()}>
    <div ref={frame} className="pointer-events-none fixed z-20 rounded-md">
      {!menu && !editing && element.getAttribute("src") && <>
        <div className="absolute inset-0 rounded-md outline outline-1 outline-kh-primary" />
        {!target.inRow && <ImageResizeGrips element={element} initial={initial} onApply={applyLayout} />}
      </>}
    </div>
    <MenuRoot open={!!menu && !inSheet} onOpenChange={open => {
      if (open) {
        setActions(offer());
        setInSheet(usesTouch());
        applied.current = false;
      }
      setMenu(open ? target : null);
    }}>
      <MenuTrigger ref={trigger} data-image-actions="" aria-label="Image actions"
        className={buttonClasses({ variant: "secondary", icon: true, className: editing === "layout" ? "invisible fixed z-20" : "fixed z-20" })}
        onKeyDown={event => {
          if (event.key === "Escape" && !menu) { event.preventDefault(); event.stopPropagation(); view.focus(); }
        }}>
        <MoreHorizontal size={16} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end">
        {actions.map(({ label, run }) => <MenuItem key={label} onClick={run}>{label}</MenuItem>)}
      </MenuContent>
    </MenuRoot>
    <BottomSheet open={inSheet && !!(menu || editing)} onOpenChange={open => { if (!open) { setMenu(null); setEditing(null); } }}
      title={editing ? EDIT_TITLE[editing] : "Image actions"} description={editing === "alt" ? ALT_HELP : undefined} dimmed={editing !== "layout"}
      finalFocus={() => applied.current ? view.dom : trigger.current}>
      {editing ? <div className="px-4 pt-2">
        {editing === "alt" ? altForm : <ImageLayoutForm element={element} initial={initial} stale={stale} onApply={applyLayout} onCancel={() => setEditing(null)} />}
      </div> : <SheetMenu aria-label="Image actions">
        {actions.map(({ label, run }) => <SheetMenuItem key={label} onClick={() => { setMenu(null); run(); }}>{label}</SheetMenuItem>)}
      </SheetMenu>}
    </BottomSheet>
    {editing === "layout" && !inSheet && <ImageLayoutPanel element={element} initial={initial} stale={stale}
      onApply={applyLayout} onCancel={() => { setEditing(null); finishEdit(); }} />}
    <Dialog.Root open={editing === "alt" && !inSheet} onOpenChange={open => { if (!open) setEditing(null); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup className={dialogPopupClasses("w-[min(26rem,92vw)]")}>
          <Dialog.Title className="text-title font-semibold">{EDIT_TITLE.alt}</Dialog.Title>
          <Dialog.Description className="mt-1 text-body text-kh-text-muted">{ALT_HELP}</Dialog.Description>
          <div className="mt-4">{altForm}</div>
          <DialogCloseButton />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  </div>;
}
