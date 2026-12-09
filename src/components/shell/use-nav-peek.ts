"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How long the pointer rests on the rail before it opens. */
export const NAV_PEEK_INTENT_MS = 180;
/** How long the pointer may leave before the peek closes again. */
export const NAV_PEEK_GRACE_MS = 220;

type NavPeekInput = {
  /** A peek may only happen on the collapsed desktop rail, after storage has been read. */
  enabled: boolean;
  /** The rail's element, so a later rule can tell whether the pointer is still on it. */
  railRef: RefObject<HTMLElement | null>;
  /** Runs immediately before the panel opens — where focus is moved off rows about to swap. */
  onBeforeOpen?: () => void;
};

type NavPeek = {
  peeking: boolean;
  handlers: { onPointerEnter: () => void; onPointerLeave: () => void };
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
 */
export function useNavPeek({ enabled, onBeforeOpen }: NavPeekInput): NavPeek {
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

  const onPointerEnter = useCallback(() => {
    if (!enabled || !canHover) return;
    cancelTimer(graceTimer);
    if (peeking) return;
    cancelTimer(intentTimer);
    intentTimer.current = window.setTimeout(() => {
      intentTimer.current = null;
      beforeOpen.current?.();
      setPeeking(true);
    }, NAV_PEEK_INTENT_MS);
  }, [canHover, enabled, peeking]);

  const onPointerLeave = useCallback(() => {
    cancelTimer(intentTimer);
    if (!peeking) return;
    cancelTimer(graceTimer);
    graceTimer.current = window.setTimeout(() => {
      graceTimer.current = null;
      setPeeking(false);
    }, NAV_PEEK_GRACE_MS);
  }, [peeking]);

  return { peeking, handlers: { onPointerEnter, onPointerLeave }, close };
}
