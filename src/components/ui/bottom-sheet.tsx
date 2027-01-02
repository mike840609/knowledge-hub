"use client";

import { Dialog } from "@base-ui-components/react/dialog";
import { X } from "lucide-react";
import { useCallback, useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { buttonClasses } from "./button";
import { dialogBackdropClasses } from "./dialog";

/** A swipe down closes the sheet after this many px, or a quarter of its height where that is less. */
const AWAY = 80;

/**
 * What a phone opens for one thing on the page: up from the bottom, where the thumb is (design language §15). The caller
 * decides when, by the product's one test for a touch screen; elsewhere the same actions stay in their menu.
 *
 * While it closes it shows what it showed last, so a caller can drop the content at once.
 */
export function BottomSheet({ open, onOpenChange, title, description, dimmed = true, finalFocus, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** False while the thing the sheet changes is on the page above it. */
  dimmed?: boolean;
  finalFocus?: Dialog.Popup.Props["finalFocus"];
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement | null>(null);
  const last = useRef({ title, description, dimmed, children });
  if (open) last.current = { title, description, dimmed, children };
  const shown = last.current;
  const change = useRef(onOpenChange);
  change.current = onOpenChange;

  const stand = useCallback((element: HTMLDivElement) => {
    sheet.current = element;
    const stop = new AbortController();
    const { signal } = stop;
    // A fixed element stands on the layout viewport, which the on-screen keyboard covers.
    const viewport = window.visualViewport;
    const place = () => {
      if (!viewport) return;
      element.style.setProperty("--kh-sheet-floor", `${viewport.offsetTop + viewport.height}px`);
      element.style.setProperty("--kh-sheet-room", `${viewport.height}px`);
    };
    place();
    viewport?.addEventListener("resize", place, { signal });
    viewport?.addEventListener("scroll", place, { signal });

    let from: { x: number; y: number } | null = null;
    let down = 0;
    const release = () => {
      from = null;
      down = 0;
      element.style.transform = element.style.transition = "";
    };
    element.addEventListener("touchstart", event => {
      const on = event.target as Element;
      const scrolled = on.closest(".overflow-y-auto")?.scrollTop;
      if (down) release();
      from = event.touches.length === 1 && !scrolled && !on.closest("input, textarea, select")
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { signal, passive: true });
    element.addEventListener("touchmove", event => {
      if (!from) return;
      const { clientX, clientY } = event.touches[0];
      // The first movement says what it is. One that is not down scrolls the rows, or is nothing.
      if (!down && clientY - from.y <= Math.abs(clientX - from.x)) { from = null; return; }
      event.preventDefault();
      down = Math.max(1, clientY - from.y);
      element.style.transition = "none";
      element.style.transform = `translateY(${down}px)`;
    }, { signal, passive: false });
    element.addEventListener("touchend", () => {
      const away = down >= Math.min(AWAY, element.offsetHeight / 4);
      // From where the finger left it, back up or on and out.
      release();
      if (away) change.current(false);
    }, { signal });
    element.addEventListener("touchcancel", release, { signal });
    return () => stop.abort();
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={shown.dimmed ? dialogBackdropClasses() : "fixed inset-0 z-40"} />
        <Dialog.Popup ref={stand} finalFocus={finalFocus}
          initialFocus={() => sheet.current?.querySelector<HTMLElement>('[role="menuitem"]') ?? true}
          className={"kh-bottom-sheet fixed inset-x-0 z-50 mx-auto flex max-w-panel flex-col rounded-t-xl border-t border-kh-border bg-kh-bg-raised shadow-modal outline-none " +
            "transition-transform duration-160 ease-out data-[starting-style]:translate-y-full data-[ending-style]:pointer-events-none data-[ending-style]:translate-y-full"}>
          <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-kh-border-strong" />
          <div className="flex min-h-10 shrink-0 items-center px-4">
            <Dialog.Title className="w-[calc(100%-2.5rem)] truncate text-title font-semibold text-kh-text">{shown.title}</Dialog.Title>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {shown.description && <Dialog.Description className="px-4 pb-1 text-body text-kh-text-muted">{shown.description}</Dialog.Description>}
            {shown.children}
          </div>
          {/* Last, so that the first focus is never the way out (`DialogCloseButton`). */}
          <Dialog.Close aria-label="Close dialog" className={buttonClasses({ variant: "ghost", icon: true, className: "absolute right-2 top-3" })}>
            <X className="size-4" aria-hidden="true" />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A menu's rows in a sheet: 44px high, and walked with the arrow keys as they are in the menu. */
export function SheetMenu(props: ComponentProps<"div">) {
  const walk = (event: KeyboardEvent<HTMLElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (at + 1) % rows.length, ArrowUp: at > 0 ? at - 1 : rows.length - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    rows[to]?.focus();
  };
  return <div role="menu" className="px-1" onKeyDown={walk} {...props} />;
}

export function SheetMenuItem(props: ComponentProps<"button">) {
  return <button type="button" role="menuitem"
    className="kh-focus-ring flex min-h-11 w-full items-center rounded-md px-3 text-left text-body text-kh-text active:bg-kh-bg-hover-strong" {...props} />;
}
