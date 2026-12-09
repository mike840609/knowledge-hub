"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How long the pointer rests on the rail before it opens. */
export const NAV_PEEK_INTENT_MS = 180;
/** How long the pointer may leave before the peek closes again. */
export const NAV_PEEK_GRACE_MS = 220;
/** A menu or dialog is where the reader went, not where they are leaving to. */
const POPUP_SELECTOR = '[role="menu"], [role="dialog"], [role="alertdialog"]';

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

function stopWatching(watcher: RefObject<((event: PointerEvent) => void) | null>) {
  if (!watcher.current) return;
  document.removeEventListener("pointermove", watcher.current);
  watcher.current = null;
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
  // The handlers must see the new value in the same tick that opens the panel: the effect that
  // re-subscribes them runs after paint, and a leave inside that frame would meet the old value
  // and never close.
  const peekingRef = useRef(false);
  const [canHover, setCanHover] = useState(false);
  const intentTimer = useRef<number | null>(null);
  const graceTimer = useRef<number | null>(null);
  const watcher = useRef<((event: PointerEvent) => void) | null>(null);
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
    peekingRef.current = false;
    stopWatching(watcher);
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
    setPeeking(false);
  }, []);

  useEffect(() => {
    if (!enabled || !canHover) close();
  }, [canHover, close, enabled]);

  useEffect(() => () => {
    stopWatching(watcher);
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const onEnter = () => {
      if (!enabled || !canHover) return;
      cancelTimer(graceTimer);
      if (peekingRef.current) return;
      cancelTimer(intentTimer);
      intentTimer.current = window.setTimeout(() => {
        intentTimer.current = null;
        // The rows below may be anchoring a menu the reader just opened; swapping them would leave
        // the popup pointing at a node that no longer exists.
        if (document.querySelector(POPUP_SELECTOR)) return;
        beforeOpen.current?.();
        peekingRef.current = true;
        setPeeking(true);
      }, NAV_PEEK_INTENT_MS);
    };

    const onLeave = (event: PointerEvent) => {
      cancelTimer(intentTimer);
      if (!peekingRef.current) return;
      cancelTimer(graceTimer);
      const { clientX, clientY } = event;
      graceTimer.current = window.setTimeout(() => {
        graceTimer.current = null;
        const under = document.elementFromPoint(clientX, clientY);
        if (under && railRef.current?.contains(under)) return;
        // The reader moved onto a menu this rail opened: hold the panel, and close on the first
        // move that is neither on the rail nor on an open popup. The trigger would otherwise
        // unmount under the menu and take the menu with it.
        if (document.querySelector(POPUP_SELECTOR)) {
          stopWatching(watcher);
          const onMove = (move: PointerEvent) => {
            if (railRef.current?.contains(move.target as Node)) return;
            if (document.querySelector(POPUP_SELECTOR)) return;
            stopWatching(watcher);
            peekingRef.current = false;
            setPeeking(false);
          };
          watcher.current = onMove;
          document.addEventListener("pointermove", onMove);
          return;
        }
        peekingRef.current = false;
        setPeeking(false);
      }, NAV_PEEK_GRACE_MS);
    };

    rail.addEventListener("pointerenter", onEnter);
    rail.addEventListener("pointerleave", onLeave);
    return () => {
      rail.removeEventListener("pointerenter", onEnter);
      rail.removeEventListener("pointerleave", onLeave);
      stopWatching(watcher);
    };
  }, [canHover, enabled, railRef]);

  return { peeking, close };
}
