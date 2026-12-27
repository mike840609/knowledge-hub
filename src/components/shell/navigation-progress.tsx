"use client";

import { startTransition, useEffect, useOptimistic, useState } from "react";
import { NAVIGATION_START_EVENT } from "./navigation-start";

/** A navigation answered sooner than this shows nothing. */
const PATIENCE_MS = 300;

/**
 * Says that the next page is on its way, once it has taken a while: a line along the top of the window, and
 * words for a screen reader (`2026-12-27-ui-review-fixes-design.md` §1).
 *
 * `pending` is an optimistic update in the navigation's own transition, as Next's `useLinkStatus` is: React takes it
 * back when that transition commits, so it ends with the page (or its skeleton) and not with a changed address.
 */
export function NavigationProgress() {
  const [pending, setPending] = useOptimistic(false);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const started = () => startTransition(() => setPending(true));
    window.addEventListener(NAVIGATION_START_EVENT, started);
    return () => window.removeEventListener(NAVIGATION_START_EVENT, started);
  }, [setPending]);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [pending]);
  // Asked together: an effect clears `late` a frame after the page is here.
  const shown = pending && late;
  return (
    <div className="kh-navigation-progress" data-navigation-late={shown ? "" : undefined}>
      {/* Not a `status`: the toasts are the page's one, and are found by that role. */}
      <p aria-live="polite" className="sr-only">{shown ? "Loading page…" : ""}</p>
    </div>
  );
}
