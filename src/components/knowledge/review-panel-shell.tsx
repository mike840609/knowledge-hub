"use client";
import { createContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "@/components/ui/drawer";
import { revealReviewCard } from "./review-rail-mode";

/**
 * The edits under way in a panel, by comment. Its rail and its drawer each draw the discussions anew, so what is being
 * written is the panel's; it lasts no longer than the page does (inline review spec, 2026-10-21 amendment).
 */
export const ReviewEdits = createContext<Map<string, string> | null>(null);

/** `inline`: the discussions are a rail beside the article (`review-rail-mode.ts`); otherwise they open as a drawer. */
export function ReviewPanelShell({ children, open, inline: wide, onOpenChange, returnFocus }: { children: ReactNode; open: boolean; inline: boolean; onOpenChange: (open: boolean) => void; returnFocus: () => void }) {
  const pendingThread = useRef<string | null>(null);
  const pendingPassage = useRef<(() => void) | null>(null);
  useEffect(() => {
    const show = (event: Event) => {
      pendingThread.current = (event as CustomEvent<string>).detail;
      pendingPassage.current = null;
      onOpenChange(true);
      if (wide) {
        const id = pendingThread.current;
        // Both native text highlights and margin buttons enter through this event.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const section = Array.from(document.querySelectorAll<HTMLElement>("[data-review-thread]"))
            .find(element => element.dataset.reviewThread === id && element.getClientRects().length > 0);
          section?.focus({ preventScroll: true });
          // Placed level with its passage, a card near the top of the window sits under the rail's
          // pinned toolbar; scroll only as far as it takes to show it whole.
          if (section) revealReviewCard(section, "nearest");
          pendingThread.current = null;
        }));
      }
    };
    const hide = (event: Event) => {
      if (!open || wide) return;
      // Locate the passage after the modal has released focus and scroll locking.
      pendingPassage.current = (event as CustomEvent<() => void>).detail;
      event.preventDefault();
      onOpenChange(false);
    };
    document.addEventListener("review-focus-thread", show);
    document.addEventListener("review-focus-passage", hide);
    return () => {
      document.removeEventListener("review-focus-thread", show);
      document.removeEventListener("review-focus-passage", hide);
    };
  }, [open, wide, onOpenChange]);
  function afterTransition(isOpen: boolean) {
    if (isOpen && pendingThread.current) {
      const section = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] [data-review-thread]'))
        .find(element => element.dataset.reviewThread === pendingThread.current);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: "nearest" });
      pendingThread.current = null;
    } else if (!isOpen && pendingPassage.current) {
      const locate = pendingPassage.current;
      pendingPassage.current = null;
      locate();
    } else if (!isOpen && !wide) {
      returnFocus();
    }
  }
  // The rail's own copy waits, unseen, while the drawer is open. It starts afresh after that, from the
  // unsent words the drawer kept, and not with what it held before.
  const drawer = open && !wide;
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => drawer ? () => setVisit(count => count + 1) : undefined, [drawer]);
  const [edits] = useState(() => new Map<string, string>());
  return <ReviewEdits.Provider value={edits}>
    <div key={visit} className={wide ? "h-full [&>div]:h-full" : "hidden"}>{children}</div>
    <Drawer open={drawer} onOpenChange={onOpenChange} onOpenChangeComplete={afterTransition} finalFocus={false} title="Comments" label="Close comments">{children}</Drawer>
  </ReviewEdits.Provider>;
}
