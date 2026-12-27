"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";

/**
 * One toast region, in a corner, over the page.
 *
 * Feedback used to be `role="status"` text rendered inside whichever panel
 * performed the mutation, which pushed the rest of that panel down as it
 * appeared — the reader's next click landed somewhere else. A fixed region
 * costs no layout, and being outside the panel it also survives the
 * `router.refresh()` that follows every mutation here.
 *
 * The announcement was never the problem: `role="status"` carries an implicit
 * `aria-live="polite"`. The region keeps both, and stays mounted whether or
 * not a toast is showing, because a live region inserted at the same moment
 * as its content is not reliably announced.
 */

/** A transient conflict: the Undo did not run, so keep its action retryable. */
export class RetryableUndoError extends Error {}

/** The toast's one action. Undo unless it says otherwise, as updating the links to a renamed page does. */
export type ToastUndo = {
  /** Run the reverse operation. Rejecting is reported rather than swallowed. Words it resolves to are shown instead of "Undone.". */
  run: () => Promise<void | string>;
  label?: string;
  /** The button while `run` is under way, instead of "Undoing…". */
  busyLabel?: string;
  failureMessage?: string;
};

export type ToastRequest = {
  message: string;
  tone?: "default" | "danger";
  undo?: ToastUndo;
  link?: { href: string; label: string };
  /**
   * For a toast whose own action navigates: archiving the document that is open sends the reader
   * to the list, and the Undo has to still be there when they arrive. It survives the navigations
   * that follow within `SURVIVES_NAVIGATION_MS` — plural, because one push can be several: the
   * router changes the address to the route it was sent to, and that route redirects.
   */
  survivesNavigation?: boolean;
};

/** Long enough for a push and a redirect and the refresh that follows, short enough that a later, unrelated navigation still clears the toast. */
const SURVIVES_NAVIGATION_MS = 3_000;

type ActiveToast = ToastRequest & { id: number; state: "idle" | "undoing" | "leaving" };

const ToastContext = createContext<((request: ToastRequest) => void) | null>(null);

export function useToast(): (request: ToastRequest) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error("Toasts require the Toast provider from the app shell.");
  return show;
}

/**
 * An undo is worth reading before it goes; a bare confirmation is not. Both
 * are held while the pointer or the keyboard is on the toast, so nothing is
 * taken away from someone who is reaching for it.
 */
const DISMISS_MS = { plain: 4_000, undoable: 9_000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const nextId = useRef(0);
  const held = useRef(false);
  const survivor = useRef<{ id: number; until: number } | null>(null);
  const pathname = usePathname();

  const show = useCallback((request: ToastRequest) => {
    // One at a time: a queue would mean a reader's undo waiting behind
    // something they have already read.
    const id = (nextId.current += 1);
    survivor.current = request.survivesNavigation ? { id, until: Date.now() + SURVIVES_NAVIGATION_MS } : null;
    setToast({ ...request, id, state: "idle" });
  }, []);

  // The exit animation owns the unmount: every close path marks the toast leaving, and its
  // `animationend` removes it. A direct removal would be the one overlay in the app that vanishes.
  const dismiss = useCallback(() => {
    setToast((current) => (current && current.state !== "leaving" ? { ...current, state: "leaving" } : current));
  }, []);

  // A toast describes what just happened here. Somewhere else, it is litter —
  // unless its own action is what sent the reader there.
  useEffect(() => {
    const keep = survivor.current;
    const survives = keep !== null && Date.now() < keep.until;
    if (!survives) survivor.current = null;
    setToast((current) => {
      if (survives && current !== null && current.id === keep.id) return current;
      return current ? { ...current, state: "leaving" } : null;
    });
  }, [pathname]);

  useEffect(() => {
    if (!toast || toast.state !== "idle") return;
    const duration = toast.undo || toast.link ? DISMISS_MS.undoable : DISMISS_MS.plain;
    let timer = window.setTimeout(function expire() {
      if (held.current) {
        timer = window.setTimeout(expire, 1_000);
        return;
      }
      setToast((current) => (current?.id === toast.id ? { ...current, state: "leaving" } : current));
    }, duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const runUndo = async () => {
    if (!toast?.undo || toast.state === "undoing") return;
    const { undo } = toast;
    setToast({ ...toast, state: "undoing" });
    try {
      const done = await undo.run();
      setToast({ message: done || "Undone.", id: (nextId.current += 1), state: "idle" });
    } catch (error) {
      if (error instanceof RetryableUndoError) {
        setToast((current) => current?.id === toast.id
          ? { ...current, message: "Another tree change is in progress. Try Undo again.", tone: "danger", state: "idle" }
          : current);
      } else {
        setToast({
          message: undo.failureMessage ?? "Could not undo that. Nothing else changed.",
          link: toast.link,
          tone: "danger",
          id: (nextId.current += 1),
          state: "idle",
        });
      }
    }
  };

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        onMouseEnter={() => { held.current = true; }}
        onMouseLeave={() => { held.current = false; }}
        onFocusCapture={() => { held.current = true; }}
        onBlurCapture={() => { held.current = false; }}
        className="pointer-events-none fixed bottom-4 right-4 z-[70] flex max-w-panel flex-col items-end"
      >
        {toast ? (
          <div
            key={toast.id}
            data-leaving={toast.state === "leaving" ? "" : undefined}
            onAnimationEnd={(event) => {
              // The toast's own exit, not an animation inside it bubbling up.
              if (event.target !== event.currentTarget || event.animationName !== "kh-toast-leave") return;
              setToast((current) => (current?.id === toast.id ? null : current));
            }}
            className={`kh-toast pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border bg-kh-bg px-4 py-3 shadow-modal ${
              toast.tone === "danger" ? "border-kh-danger-border" : "border-kh-border"
            }`}
          >
            <p className={`min-w-0 break-words text-body ${toast.tone === "danger" ? "text-kh-danger" : "text-kh-text"}`}>
              {toast.message}
            </p>
            {toast.link ? (
              <a href={toast.link.href} className={buttonClasses({ variant: "link", size: "sm" })}>
                {toast.link.label}
              </a>
            ) : null}
            {toast.undo ? (
              <button
                type="button"
                onClick={() => void runUndo()}
                disabled={toast.state === "undoing"}
                className={buttonClasses({ variant: "secondary", size: "sm" })}
              >
                {toast.state === "undoing" ? (toast.undo.busyLabel ?? "Undoing…") : (toast.undo.label ?? "Undo")}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={dismiss}
              className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}
