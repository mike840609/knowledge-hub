"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How long the pointer rests on the rail before it opens. */
export const NAV_PEEK_INTENT_MS = 180;
/** How long the pointer may leave before the peek closes again. */
export const NAV_PEEK_GRACE_MS = 220;

type NavPeekInput = {
  /** A peek may only happen on the collapsed desktop rail, after storage has been read. */
  enabled: boolean;
  /** The rail's element. The peek listens to it directly — see the note on synthetic events below. */
  railRef: RefObject<HTMLElement | null>;
  /** Runs immediately before the panel opens — where focus is moved off rows about to swap. */
  onBeforeOpen?: () => void;
};

type NavPeek = {
  peeking: boolean;
  /** Stable identity, safe in effect dependencies. */
  close: () => void;
};

function cancelTimer(timer: RefObject<number | null>) {
  if (timer.current === null) return;
  window.clearTimeout(timer.current);
  timer.current = null;
}

/**
 * The hover peek's clock. The DOM's own enter/leave edges are the state machine: a pin, a route
 * change or Escape never fires a new entry while the pointer rests on the rail, so one boolean and
 * two timers cover every case.
 *
 * The listeners are native, not React's. Opening the panel replaces the compact rows with wide
 * ones, and React's synthetic enter/leave reads that swap as the pointer leaving the rail — a
 * leave that never repeats for the real departure, so the panel could only ever close by mistake.
 * A native `pointerenter`/`pointerleave` on the rail fires when, and only when, the pointer crosses
 * its edge.
 */
export function useNavPeek({ enabled, railRef, onBeforeOpen }: NavPeekInput): NavPeek {
  const [peeking, setPeeking] = useState(false);
  const [canHover, setCanHover] = useState(false);
  const intentTimer = useRef<number | null>(null);
  const graceTimer = useRef<number | null>(null);
  const beforeOpen = useRef(onBeforeOpen);

  useEffect(() => {
    beforeOpen.current = onBeforeOpen;
  }, [onBeforeOpen]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanHover(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const close = useCallback(() => {
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
    setPeeking(false);
  }, []);

  useEffect(() => {
    if (!enabled || !canHover) close();
  }, [canHover, close, enabled]);

  useEffect(() => () => {
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const onEnter = () => {
      if (!enabled || !canHover) return;
      cancelTimer(graceTimer);
      if (peeking) return;
      cancelTimer(intentTimer);
      intentTimer.current = window.setTimeout(() => {
        intentTimer.current = null;
        beforeOpen.current?.();
        setPeeking(true);
      }, NAV_PEEK_INTENT_MS);
    };

    const onLeave = (event: PointerEvent) => {
      cancelTimer(intentTimer);
      if (!peeking) return;
      cancelTimer(graceTimer);
      const { clientX, clientY } = event;
      graceTimer.current = window.setTimeout(() => {
        graceTimer.current = null;
        // A menu portaled outside the rail is where the reader went, not where they are leaving to;
        // the grace simply does not fire while the pointer still rests on what it opened.
        const under = document.elementFromPoint(clientX, clientY);
        if (under && railRef.current?.contains(under)) return;
        setPeeking(false);
      }, NAV_PEEK_GRACE_MS);
    };

    rail.addEventListener("pointerenter", onEnter);
    rail.addEventListener("pointerleave", onLeave);
    return () => {
      rail.removeEventListener("pointerenter", onEnter);
      rail.removeEventListener("pointerleave", onLeave);
    };
  }, [canHover, enabled, peeking, railRef]);

  return { peeking, close };
}
