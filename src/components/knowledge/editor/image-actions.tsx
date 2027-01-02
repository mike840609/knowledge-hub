import { Dialog } from "@base-ui-components/react/dialog";
import { autoUpdate } from "@floating-ui/dom";
import { MoreHorizontal, ZoomIn } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from "@/components/ui/menu";
import { Tooltip, TooltipGroup } from "@/components/ui/tooltip";
import { IMAGE_TYPES, type ImageInsertion } from "@/lib/note-images";
import { imageLayoutValue, parseImageLayout, type ImageLayout } from "@/shared/markdown/image-layout";
import { selectedImage } from "./image-insertion";
import { ImagePreview } from "../markdown-image";
import { ImageCaptionPanel } from "./image-caption-panel";
import { alignments, ImageLayoutPanel, ImageResizeGrips } from "./image-layout-controls";
import { changeImage, currentImage, type ImageEdit, type ImageTarget } from "./image-target";

export type ReplaceImage = (file: File, replacement: ImageInsertion) => void;

type ImageHandlers = {
  onReplace: ReplaceImage;
  onTargetChange: (target: ImageTarget | null) => void;
};

/** A passive refresh (for example a save in a second tab) can clear the
 * hover target. Keep a draft mounted until its author saves or dismisses it. */
export function ImageActions({ target, onTargetChange, onReplace, editing, setEditing }: ImageHandlers & {
  target: ImageTarget | null;
  editing: ImageEdit | null;
  setEditing: (edit: ImageEdit | null) => void;
}) {
  const active = editing?.target ?? target;
  // Closing the menu can put the pointer back over the paragraph. Keep
  // the file input mounted even if that dismisses the hover controls.
  const picker = useRef<HTMLInputElement>(null);
  const replacement = useRef<ImageInsertion | null>(null);
  useLayoutEffect(() => {
    const input = picker.current;
    function cancel() {
      replacement.current?.lifetime.abort();
      replacement.current = null;
    }
    input?.addEventListener("cancel", cancel);
    return () => {
      input?.removeEventListener("cancel", cancel);
      cancel();
    };
  }, []);
  function pick(image: ImageTarget) {
    replacement.current?.lifetime.abort();
    replacement.current = image.prepareReplacement();
    picker.current?.click();
  }
  return <>
    <input ref={picker} type="file" hidden accept={IMAGE_TYPES.join(",")} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      const pending = replacement.current;
      replacement.current = null;
      if (file && pending) onReplace(file, pending);
      else pending?.lifetime.abort();
    }} />
    {active && createPortal(
      <ImageControls hovered={active} onPick={pick} onTargetChange={onTargetChange} editing={editing?.kind} setEditing={setEditing} />,
      document.body,
    )}
  </>;
}

/** The controls live outside the editor to keep image links and clipboard
 * HTML intact. Clip them to the same area as the photo in a pane or table. */
function trackImageControls(image: HTMLImageElement, bar: HTMLDivElement, outline: HTMLDivElement) {
  const pane = image.closest(".kh-document-pane");
  const toolbar = pane?.querySelector(".kh-document-toolbar");
  const table = image.closest(".kh-markdown-table");
  return autoUpdate(image, bar, () => {
    const box = image.getBoundingClientRect();
    const bounds = pane?.getBoundingClientRect();
    const region = table?.getBoundingClientRect();
    const start = Math.max(bounds?.left ?? 0, region?.left ?? 0, 0);
    const ceiling = Math.max(bounds?.top ?? 0, toolbar?.getBoundingClientRect().bottom ?? 0, 0);
    const floor = Math.min(bounds?.bottom ?? innerHeight, innerHeight);
    const left = Math.max(box.left, start);
    const limit = Math.min(bounds?.right ?? innerWidth, region?.right ?? innerWidth, innerWidth);
    const right = Math.min(box.right, limit);
    const top = Math.max(box.top, ceiling);
    const bottom = Math.min(box.bottom, floor);
    bar.hidden = outline.hidden = !image.isConnected || right <= left || bottom <= top;
    if (bar.hidden) return;
    // Keep grips in the visible portion, even on a tall portrait.
    Object.assign(outline.style, {
      left: left + "px", top: top + "px", width: (right - left) + "px", height: (bottom - top) + "px",
    });
    // Outside for thumbnails, flush to the image so hovering onto the bar
    // never crosses an unclaimed strip. Keep both grips and the center free.
    const clearance = (bottom - top) / 2 - bar.offsetHeight - 22;
    const outside = clearance < 0 || right - left < bar.offsetWidth + 8;
    const above = top - bar.offsetHeight;
    const y = outside ? (above >= ceiling ? above : bottom) : top + Math.min(4, clearance);
    bar.style.left = Math.max(start, Math.min(limit, right - (outside ? 0 : 4)) - bar.offsetWidth) + "px";
    bar.style.top = Math.max(ceiling, Math.min(y, floor - bar.offsetHeight)) + "px";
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
  const toolbar = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<ImageTarget | null>(null);
  const [saveFailed, setSaveFailed] = useState<ImageTarget | null>(null);
  const target = menu ?? hovered;
  const { view, element, pos, node } = target;
  const src = element.getAttribute("src");
  const stale = !!editing && (saveFailed === target || !currentImage(view, pos, node));
  const initial: ImageLayout = parseImageLayout(node.attrs.layout) ?? { width: null, align: "left" };

  function finishEdit(dragFocus?: Element | null) {
    // Closing a popup restores the trigger if it survived the edit. Give
    // focus back to the editor unless the user already moved elsewhere.
    const bar = toolbar.current;
    requestAnimationFrame(() => {
      if (view.isDestroyed || !view.editable) return;
      const current = document.activeElement;
      if (current === document.body || bar?.contains(current) || current === dragFocus) view.focus();
    });
  }

  function closeEdit() {
    setEditing(null);
    finishEdit();
  }

  function applyLayout(layout: ImageLayout, dragFocus?: Element | null) {
    const changed = layout.width !== initial.width || layout.align !== initial.align;
    if (changed && !changeImage(view, pos, node, { layout: imageLayoutValue(layout) })) {
      setSaveFailed(target);
      return;
    }
    setEditing(null);
    finishEdit(dragFocus);
  }

  useLayoutEffect(() => {
    const button = trigger.current!;
    const outline = frame.current!;
    const bar = toolbar.current!;
    const stop = trackImageControls(element, bar, outline);
    const onTab = (event: KeyboardEvent) => {
      if (bar.hidden || editing || event.key !== "Tab" || event.shiftKey || event.isComposing) return;
      const selected = target.selectionTarget();
      if (!selected) return;
      event.preventDefault();
      event.stopPropagation();
      if (selected.element !== element) onTargetChange(selected);
      button.focus();
    };
    const leave = (event: PointerEvent) => {
      if (menu || editing || bar.contains(event.target as Node) || outline.contains(event.target as Node) || bar.contains(document.activeElement)) return;
      if (event.target instanceof Element && view.dom.contains(event.target) && event.target.closest("[data-kh-figure], img[data-kh-src]")) return;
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
    <div ref={frame} className="pointer-events-none fixed z-20 rounded-md">
      {!menu && !editing && src && <>
        <div className="absolute inset-0 rounded-md outline outline-1 outline-kh-primary" />
        <ImageResizeGrips element={element} initial={initial} onApply={applyLayout} />
      </>}
    </div>
    <div ref={toolbar} data-image-toolbar="" role="toolbar" aria-label="Image tools"
      className={`fixed z-20 flex items-center gap-1 rounded-lg border border-kh-border bg-kh-bg-raised p-1 shadow-popover [@media(pointer:coarse)]:py-0.5${editing ? " invisible" : ""}`}
      onKeyDown={event => {
        if (menu || editing || !toolbar.current?.contains(event.target as Node)) return;
        if (event.key === "Escape") { event.preventDefault(); view.focus(); return; }
        const buttons = Array.from(toolbar.current.querySelectorAll("button"));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        const last = buttons.length - 1;
        const next = event.key === "Home" ? 0 : event.key === "End" ? last
          : event.key === "ArrowLeft" ? (index > 0 ? index - 1 : last)
          : event.key === "ArrowRight" ? (index < last ? index + 1 : 0) : null;
        if (next !== null) { event.preventDefault(); buttons[next].focus(); }
      }}>
      {src && <TooltipGroup bubbleEscape>
        {alignments.map(({ align, Icon }) => (
          <Tooltip key={align} label={"Align " + align} side="top">
            <Button type="button" icon tabIndex={-1} variant={initial.align === align ? "soft" : "ghost"}
              aria-label={"Align " + align} aria-pressed={initial.align === align} onClick={() => applyLayout({ ...initial, align })}>
              <Icon size={16} aria-hidden="true" />
            </Button>
          </Tooltip>
        ))}
        <span className="h-4 border-l border-kh-border" aria-hidden="true" />
        <Tooltip label="Enlarge image" side="top">
          <Button type="button" icon tabIndex={-1} variant="ghost" aria-label="Enlarge image"
            onClick={() => setEditing({ target, kind: "preview" })}>
            <ZoomIn size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      </TooltipGroup>}
      <MenuRoot open={!!menu} onOpenChange={open => setMenu(open ? target : null)}>
        <MenuTrigger ref={trigger} data-image-actions="" aria-label="Image actions" className={buttonClasses({ variant: "ghost", icon: true })}>
          <MoreHorizontal size={16} aria-hidden="true" />
        </MenuTrigger>
        <MenuContent align="end">
          {src && <MenuItem onClick={() => setEditing({ target, kind: "layout" })}>Size and alignment</MenuItem>}
          <MenuItem onClick={() => setEditing({ target, kind: "caption" })}>{node.attrs.caption ? "Edit caption" : "Add caption"}</MenuItem>
          <MenuItem onClick={() => onPick(target)}>Replace image</MenuItem>
          <MenuItem onClick={() => setEditing({ target, kind: "alt" })}>Edit alt text</MenuItem>
          <MenuItem onClick={() => { changeImage(view, pos, node, null); finishEdit(); }}>Remove from document</MenuItem>
        </MenuContent>
      </MenuRoot>
    </div>
    {editing === "preview" && src && <ImagePreview src={src} alt={node.attrs.alt} naturalWidth={element.naturalWidth} onClose={closeEdit} />}
    {editing === "caption" && <ImageCaptionPanel element={element} initial={node.attrs.caption} stale={stale}
      onCancel={closeEdit} onSave={caption => {
        if (caption !== node.attrs.caption && !changeImage(view, pos, node, { caption })) return setSaveFailed(target);
        closeEdit();
      }} />}
    {editing === "layout" && <ImageLayoutPanel element={element} initial={initial} stale={stale}
      onApply={applyLayout} onCancel={closeEdit} />}
    <Dialog.Root open={editing === "alt"} onOpenChange={open => { if (!open) setEditing(null); }}>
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
              setSaveFailed(target);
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
