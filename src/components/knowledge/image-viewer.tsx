"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { Dialog } from "@base-ui-components/react/dialog";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { startAt, viewer, type Frame, type ViewerAction } from "./image-gestures";

export type ViewerImage = { src: string; alt: string; title?: string };

/** How far an arrow key moves a zoomed picture, in px. */
const KEY_MOVE = 60;
/** A picture that takes longer than this to arrive shows that it is on its way, as a slow page does. */
const SLOW = 300;

/**
 * Shows pictures one at a time, as large as the window lets them be, with zoom and with steps to the others
 * (docs/superpowers/specs/2027-01-01-image-rows-and-viewer-design.md §6, §7). It knows nothing about documents:
 * the caller gives it addresses this page may load, and draws it for as long as it is wanted.
 */
export function ImageViewer({ images, start, onClose, returnFocus }: {
  images: readonly ViewerImage[];
  start: number;
  /** It has closed: stop drawing it. */
  onClose: () => void;
  /** What takes the focus back, and is scrolled into view, after the picture that was shown last. */
  returnFocus: (index: number) => HTMLElement | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(() => startAt(start));
  /** What became of each picture, once that is known. */
  const [arrived, setArrived] = useState<Record<number, "loaded" | "failed">>({});
  const [slow, setSlow] = useState(-1);
  const popup = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const pointer = useRef("");
  const { index, zoom, x, y, pull, live, full } = state;
  const { src, alt } = images[index];
  const failed = arrived[index] === "failed";

  const act = (action: ViewerAction) => {
    const frame: Frame = {
      stage: { width: stage.current?.clientWidth ?? 0, height: stage.current?.clientHeight ?? 0 },
      picture: { width: picture.current?.offsetWidth ?? 0, height: picture.current?.offsetHeight ?? 0 },
      natural: picture.current?.naturalWidth ?? 0,
      count: images.length,
    };
    setState(state => viewer(state, action, frame));
  };
  /** From the middle of the stage, as the arithmetic counts. */
  const point = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const { left, top, width, height } = stage.current!.getBoundingClientRect();
    return { x: clientX - left - width / 2, y: clientY - top - height / 2 };
  };
  const finger = (event: PointerEvent) => ({ id: event.pointerId, ...point(event) });

  // Opened once it is on the page, so that it enters as every dialog does.
  useEffect(() => setOpen(true), []);
  useEffect(() => {
    if (arrived[index]) return;
    const timer = setTimeout(() => setSlow(index), SLOW);
    return () => clearTimeout(timer);
  }, [arrived, index]);
  useEffect(() => {
    const refit = () => act({ type: "refit" });
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  });

  /** React listens for the wheel and for touches passively, and the page must not zoom or scroll along. */
  const listen = (element: HTMLDivElement) => {
    stage.current = element;
    const turn = (event: WheelEvent) => {
      if (!event.ctrlKey && zoom === 1) return;
      event.preventDefault();
      const line = event.deltaMode ? 16 : 1;
      act({ type: "wheel", at: point(event), x: event.deltaX * line, y: event.deltaY * line, ctrl: event.ctrlKey });
    };
    // A browser would also take a swipe for a fling, and lose the tap on a button after it: that only ends one.
    const move = (event: TouchEvent) => event.preventDefault();
    element.addEventListener("wheel", turn, { passive: false });
    element.addEventListener("touchmove", move, { passive: false });
    return () => {
      element.removeEventListener("wheel", turn);
      element.removeEventListener("touchmove", move);
    };
  };

  function press(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const across = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const down = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!across && !down) return;
    if (zoom > 1 && event.target === stage.current) act({ type: "move", x: -across * KEY_MOVE, y: -down * KEY_MOVE });
    else if (across) act({ type: "step", by: across });
    else return;
    event.preventDefault();
  }

  function back() {
    const element = returnFocus(index);
    // Not before the dialog has let go of the page, which puts the page back where it stood.
    setTimeout(() => element?.scrollIntoView?.({ block: "nearest" }));
    return element;
  }

  const motion = live ? "" : "transition-transform duration-160 ease-out";
  return (
    <Dialog.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses("z-[90]")} />
        <Dialog.Popup ref={popup} initialFocus={popup} finalFocus={back} onKeyDown={press}
          className={dialogPopupClasses("!z-[100] flex h-[94dvh] w-[94vw] flex-col max-sm:h-dvh max-sm:w-screen max-sm:rounded-none max-sm:border-0 max-sm:p-3")}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <Dialog.Title title={alt || undefined} className="min-w-0 truncate text-title font-semibold">{alt || "Image preview"}</Dialog.Title>
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <Button variant="ghost" aria-label="Zoom out" focusableWhenDisabled disabled={zoom <= 1} onClick={() => act({ type: "zoom", by: -1 })}>−</Button>
              <Button variant="ghost" aria-label="Reset zoom" className="min-w-16 tabular-nums" onClick={() => act({ type: "reset" })}>{Math.round(zoom * 100)}%</Button>
              <Button variant="ghost" aria-label="Zoom in" focusableWhenDisabled disabled={full || failed} onClick={() => act({ type: "zoom", by: 1 })}>+</Button>
              <a href={src} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: "ghost" })}>
                <ExternalLink className="size-4 sm:hidden" aria-hidden="true" /><span className="max-sm:sr-only">Open original</span>
              </a>
              <Dialog.Close className={buttonClasses({ variant: "ghost" })}>
                <X className="size-4 sm:hidden" aria-hidden="true" /><span className="max-sm:sr-only">Close</span>
              </Dialog.Close>
            </div>
          </div>
          <Dialog.Description className="sr-only">
            Use zoom controls to inspect the image.{images.length > 1 && " Left and Right show the other images of this article."} Press Escape to close.
          </Dialog.Description>
          <div ref={listen} role="region" aria-label="Image preview" aria-busy={!arrived[index] || undefined} tabIndex={0}
            className={`kh-focus-ring relative min-h-0 flex-1 touch-none select-none overflow-hidden rounded-md bg-kh-bg-subtle ${zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
            // The mouse moves the picture. It neither drags the file out nor takes the arrow keys from the steps.
            onMouseDown={event => event.preventDefault()}
            onPointerDown={event => {
              pointer.current = event.pointerType;
              if (event.button) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              act({ type: "down", finger: finger(event), time: event.timeStamp, mouse: event.pointerType === "mouse" });
            }}
            onPointerMove={event => { if (state.fingers.length) act({ type: "drag", finger: finger(event) }); }}
            onPointerUp={event => act({ type: "up", finger: finger(event), time: event.timeStamp })}
            onPointerCancel={() => act({ type: "cancel" })}
            // Two taps are counted with the other gestures; some browsers report them here as well.
            onDoubleClick={(event: MouseEvent) => { if (pointer.current === "mouse") act({ type: "toggle", at: point(event) }); }}>
            {!arrived[index] && slow === index && <Skeleton className="absolute inset-0" />}
            {[index - 1, index, index + 1].map(i => {
              const image = images[i];
              if (!image) return null;
              const here = i === index;
              return (
                <div key={i} aria-hidden={!here || undefined} className={`absolute inset-0 ${motion}`}
                  style={{ transform: `translateX(calc(${i - index} * (100% + 1rem) + ${pull}px))` }}>
                  {arrived[i] === "failed" ? (
                    <span role="img" aria-label={image.alt ? `Image unavailable: ${image.alt}` : "Image unavailable"}
                      className="flex h-full items-center justify-center gap-2 text-body-sm text-kh-text-muted">
                      <ImageOff className="size-4 shrink-0" aria-hidden="true" /> Image unavailable
                    </span>
                  ) : (here || arrived[i] || arrived[index]) && (
                    // The neighbours wait for the picture on screen; nothing else is loaded.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img ref={here ? picture : undefined} src={image.src} alt={image.alt} title={image.title} draggable={false}
                      onLoad={() => setArrived(known => ({ ...known, [i]: "loaded" }))} onError={() => setArrived(known => ({ ...known, [i]: "failed" }))}
                      className={`absolute inset-0 m-auto max-h-full max-w-full ${motion}`}
                      style={here && zoom > 1 ? { transform: `translate(${x}px, ${y}px) scale(${zoom})` } : undefined} />
                  )}
                </div>
              );
            })}
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex items-center justify-center gap-2">
              <Button variant="ghost" focusableWhenDisabled disabled={index === 0} onClick={() => act({ type: "step", by: -1 })}>
                <ChevronLeft className="size-4" aria-hidden="true" />Previous
              </Button>
              <p aria-live="polite" className="min-w-16 text-center text-caption tabular-nums text-kh-text-muted">
                {index + 1} of {images.length}{alt && <span className="sr-only">: {alt}</span>}
              </p>
              <Button variant="ghost" focusableWhenDisabled disabled={index === images.length - 1} onClick={() => act({ type: "step", by: 1 })}>
                Next<ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
