import { Popover } from "@base-ui-components/react/popover";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { imageLayoutStyle, MIN_IMAGE_WIDTH, type ImageLayout } from "@/shared/markdown/image-layout";
import { scroller } from "./mobile-format-bar";

type LayoutProps = {
  element: HTMLImageElement;
  initial: ImageLayout;
  onApply: (layout: ImageLayout, dragFocus?: Element | null) => void;
};

function columnWidth(element: HTMLImageElement) {
  // Marks and links can be inline wrappers. Percentages refer to the
  // content box of the surrounding paragraph, list item or table cell.
  // The cell's paragraph can still have the reading width until the first preview.
  const block = element.closest("td, th") ?? element.closest<HTMLElement>("p, h1, h2, h3, h4, h5, h6, li, blockquote, .ProseMirror");
  if (!block) return 0;
  const style = getComputedStyle(block);
  return block.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}

function bounded(value: number) {
  return Math.max(MIN_IMAGE_WIDTH, Math.min(100, Math.round(value)));
}

// ProseMirror owns the image. Keep transient layout out of the document,
// undo stack and autosave. Restore only the properties we previewed.
function preview(element: HTMLImageElement) {
  const { display, width, marginLeft, marginRight } = element.style;
  return {
    show: (layout: ImageLayout) => {
      element.toggleAttribute("data-kh-image-preview", true);
      Object.assign(element.style, imageLayoutStyle(layout));
    },
    restore: () => {
      element.removeAttribute("data-kh-image-preview");
      Object.assign(element.style, { display, width, marginLeft, marginRight });
    },
  };
}

export function ImageResizeGrips({ element, initial, onApply }: LayoutProps) {
  const cancel = useRef<(() => void) | null>(null);
  const badge = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => () => cancel.current?.(), [element]);

  function begin(event: ReactPointerEvent<HTMLDivElement>, edge: "left" | "right") {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return;
    const column = columnWidth(element);
    if (column <= 0 || !element.isConnected) return;
    event.preventDefault();
    event.stopPropagation();
    const dragFocus = element.ownerDocument.activeElement;
    const handle: HTMLDivElement = event.currentTarget;
    const { pointerId, clientX } = event;
    handle.setPointerCapture(pointerId);
    const start = element.getBoundingClientRect().width;
    const direction = (edge === "left" ? -1 : 1) * (initial.align === "center" ? 2 : 1);
    const draft = preview(element);
    const controller = new AbortController();
    const { signal } = controller;
    const label = badge.current!;
    let width: number | null = null;

    function stop() {
      controller.abort();
      cancel.current = null;
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      draft.restore();
      label.hidden = true;
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      const delta = e.clientX - clientX;
      width = Math.abs(delta) < 2 ? null : bounded(100 * (start + delta * direction) / column);
      if (width === null) {
        draft.restore();
        label.hidden = true;
      } else {
        draft.show({ ...initial, width });
        label.textContent = width + "%";
        label.hidden = false;
      }
    }
    cancel.current = stop;
    handle.addEventListener("pointermove", move, { signal });
    handle.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      stop();
      if (width !== null && width !== initial.width) onApply({ ...initial, width }, dragFocus);
    }, { signal });
    for (const type of ["pointercancel", "lostpointercapture"] as const) {
      handle.addEventListener(type, e => { if (e.pointerId === pointerId) stop(); }, { signal });
    }
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    }, { capture: true, signal });
  }

  // For icons, space the grips far enough apart to leave the center
  // selectable. Keyboard and tap equivalents live in Size and alignment.
  return <div className="absolute inset-y-0 left-1/2 w-full min-w-[60px] -translate-x-1/2">
    {(["left", "right"] as const).map(edge => (
      <div key={edge} aria-hidden="true" data-image-resize={edge} onPointerDown={event => begin(event, edge)}
        className={`pointer-events-auto absolute top-1/2 flex h-11 w-11 -translate-y-1/2 touch-none cursor-ew-resize select-none items-center justify-center ${edge === "left" ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2"}`}>
        <span className="h-8 w-2 rounded-full border border-kh-bg bg-kh-primary shadow-popover" />
      </div>
    ))}
    <span hidden ref={badge} className="absolute left-1/2 top-1 -translate-x-1/2 rounded-md border border-kh-border bg-kh-bg-raised px-2 py-1 text-caption font-medium tabular-nums text-kh-text shadow-popover" />
  </div>;
}

const alignments = [
  { align: "left", label: "Left", Icon: AlignLeft },
  { align: "center", label: "Center", Icon: AlignCenter },
  { align: "right", label: "Right", Icon: AlignRight },
] as const;

/** Keeps the image in the room above a phone's sheet, also as it grows. */
function keepAbove(element: HTMLImageElement, sheet: HTMLElement) {
  const text = element.closest<HTMLElement>(".ProseMirror")!;
  const toolbar = element.closest(".kh-document-pane")?.querySelector(".kh-document-toolbar");
  const room = new ResizeObserver(() => {
    const viewport = window.visualViewport;
    // The last image of a note has nothing under it to scroll by.
    text.style.marginBottom = `${sheet.offsetHeight}px`;
    const ceiling = Math.max(0, toolbar?.getBoundingClientRect().bottom ?? 0) + 8;
    const floor = (viewport ? viewport.offsetTop + viewport.height : innerHeight) - sheet.offsetHeight - 8;
    const { top, bottom } = element.getBoundingClientRect();
    const by = top < ceiling ? top - ceiling : Math.max(0, Math.min(bottom - floor, top - ceiling));
    if (by) scroller(text)?.scrollBy(0, by);
  });
  room.observe(element);
  room.observe(sheet);
  return () => {
    room.disconnect();
    text.style.marginBottom = "";
  };
}

type FormProps = LayoutProps & { onCancel: () => void; stale: boolean };

/** Beside the image on a desktop, where `title` names it, and in the image's sheet on a phone. The image itself is the preview. */
export function ImageLayoutForm({ element, initial, onApply, onCancel, stale, title, sliderRef }: FormProps & {
  title?: ReactNode;
  sliderRef?: Ref<HTMLInputElement>;
}) {
  const [layout, setLayout] = useState(initial);
  const [autoWidth] = useState(() => bounded(element.naturalWidth * 100 / (columnWidth(element) || 1)));
  const form = useRef<HTMLFormElement>(null);
  const inSheet = !title;
  useLayoutEffect(() => inSheet ? keepAbove(element, form.current!.closest<HTMLElement>('[role="dialog"]')!) : undefined, [element, inSheet]);
  useLayoutEffect(() => {
    if (stale || (layout.width === initial.width && layout.align === initial.align)) return;
    const draft = preview(element);
    draft.show(layout);
    return draft.restore;
  }, [element, initial.width, initial.align, layout, stale]);

  return <form ref={form} onSubmit={event => {
    event.preventDefault();
    event.stopPropagation();
    if (!stale) onApply(layout);
  }}>
    <div className="flex items-center justify-between gap-2">
      {title ?? <span className="text-body-sm text-kh-text-muted">Width</span>}
      <span className="text-body-sm tabular-nums text-kh-text-muted">{layout.width === null ? "Auto" : layout.width + "%"}</span>
    </div>
    <Input ref={sliderRef} type="range" aria-label="Image width" min={MIN_IMAGE_WIDTH} max={100} step={1} autoFocus={inSheet}
      value={layout.width ?? autoWidth} aria-valuetext={layout.width === null ? "Auto" : layout.width + "%"}
      onChange={event => setLayout({ ...layout, width: event.currentTarget.valueAsNumber })} />
    <div className="grid grid-cols-5 gap-1">
      {([25, 50, 75, 100, null] as const).map(width => (
        <Button key={width ?? "auto"} type="button" aria-pressed={width === layout.width}
          variant={width === layout.width ? "soft" : "quiet"} className="min-w-0 !px-1"
          onClick={() => setLayout({ ...layout, width })}>
          {width === null ? "Auto" : width + "%"}
        </Button>
      ))}
    </div>
    <div className="mt-2 grid grid-cols-3 gap-1">
      {alignments.map(({ align, label, Icon }) => (
        <Button key={align} type="button" aria-label={"Align " + align} aria-pressed={layout.align === align}
          variant={layout.align === align ? "soft" : "quiet"} className="min-w-0 !gap-1 !px-1"
          onClick={() => setLayout({ ...layout, align })}>
          <Icon size={16} aria-hidden="true" />{label}
        </Button>
      ))}
    </div>
    {stale && <p role="alert" className="mt-2 text-body-sm text-kh-danger">The document changed. Reopen the image to adjust it.</p>}
    <div className="mt-3 flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={stale}>Apply</Button>
    </div>
  </form>;
}

export function ImageLayoutPanel(props: FormProps) {
  const { element, onCancel } = props;
  // Holding the anchor still prevents slider movement from shifting the
  // panel under the pointer as the image grows or changes sides.
  const [anchor] = useState(() => {
    const box = element.getBoundingClientRect();
    return { getBoundingClientRect() {
      // A portrait photo can extend beyond both ends of the viewport.
      // In that case let the panel open over the photo at the bottom.
      const space = Math.max(box.top, innerHeight - box.bottom);
      if (space < 256 || box.top >= innerHeight || box.bottom <= 0) {
        return new DOMRect(box.x, innerHeight, box.width, 0);
      }
      return box;
    } };
  });
  const slider = useRef<HTMLInputElement>(null);

  return <Popover.Root open modal onOpenChange={open => { if (!open) onCancel(); }}>
    <Popover.Portal>
      <Popover.Positioner anchor={anchor} positionMethod="fixed" side="top" sideOffset={8} align="end" collisionPadding={8} className="z-[80]">
        <Popover.Popup initialFocus={slider} finalFocus={false}
          className="max-h-[min(92dvh,var(--available-height))] w-[min(20rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-kh-border bg-kh-bg-raised p-3 text-body text-kh-text shadow-popover outline-none">
          <ImageLayoutForm {...props} sliderRef={slider} title={<Popover.Title className="font-semibold">Size and alignment</Popover.Title>} />
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
