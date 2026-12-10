"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How long the pointer rests on the rail before it opens. */
export const NAV_PEEK_INTENT_MS = 180;
/** How long the pointer may leave before the peek closes again. */
export const NAV_PEEK_GRACE_MS = 220;
/** A menu or dialog is where the reader went, not where they are leaving to. */
const POPUP_SELECTOR = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/**
 * Whether a popup is drawn right now. The block editor mounts its menus when it starts, hidden and with
 * `role="menu"`, so on every document page a bare `querySelector` would find one and hold the peek shut. A popup
 * that is not drawn is not where the reader went.
 */
export function popupIsOpen(root: ParentNode = document): boolean {
  // `checkVisibility` sees a hidden ancestor and `display: none`; jsdom has none, so the attribute stands in.
  return Array.from(root.querySelectorAll(POPUP_SELECTOR)).some((popup) => popup.checkVisibility?.() ?? !popup.closest("[hidden]"));
}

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
 * The hover peek's clock. A peek is what "the pointer has come to rest on the rail" means, so the
 * trigger is movement inside the rail rather than one `pointerenter`: the pointer can already be
 * over the rail when the panel collapses, or before React has hydrated, and an enter that never
 * happens would leave the peek unreachable until the pointer left and came back.
 *
 * `armed` makes it an approach, not a state: an explicit close (Escape, a pin, a route change) holds
 * it shut until the pointer leaves the rail and comes back, and a pass-through that exits inside the
 * intent window never opens it at all.
 *
 * The listeners are native, not React's. Opening the panel replaces the compact rows with wide
 * ones, and React's synthetic enter/leave reads that swap as the pointer leaving the rail — a
 * leave that never repeats for the real departure, so the panel could only ever close by mistake.
 */
export function useNavPeek({ enabled, railRef, onBeforeOpen }: NavPeekInput): NavPeek {
  const [peeking, setPeeking] = useState(false);
  // The handlers must see the new value in the same tick that opens the panel: the effect that
  // re-subscribes them runs after paint, and a leave inside that frame would meet the old value.
  const peekingRef = useRef(false);
  const armedRef = useRef(true);
  const intentTimer = useRef<number | null>(null);
  const graceTimer = useRef<number | null>(null);
  const watcher = useRef<((event: PointerEvent) => void) | null>(null);
  const beforeOpen = useRef(onBeforeOpen);

  useEffect(() => {
    beforeOpen.current = onBeforeOpen;
  }, [onBeforeOpen]);

  // Going away for a reason the rail did not cause (pinned, narrowed, unmounted) drops the panel but
  // keeps the rail armed: the pointer is still resting where it was.
  const reset = useCallback(() => {
    peekingRef.current = false;
    stopWatching(watcher);
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
    setPeeking(false);
  }, []);

  // An explicit close holds the panel shut until the pointer leaves the rail and comes back.
  const close = useCallback(() => {
    armedRef.current = false;
    reset();
  }, [reset]);

  useEffect(() => {
    if (!enabled) reset();
  }, [enabled, reset]);

  useEffect(() => () => {
    stopWatching(watcher);
    cancelTimer(intentTimer);
    cancelTimer(graceTimer);
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const onMove = (event: PointerEvent) => {
      // A tap puts the pointer on the rail too; only a mouse or a pen can rest and ask.
      if (event.pointerType === "touch") return;
      if (!enabled) return;
      cancelTimer(graceTimer);
      if (peekingRef.current) return;
      if (!armedRef.current || intentTimer.current !== null) return;
      intentTimer.current = window.setTimeout(() => {
        intentTimer.current = null;
        // The rows below may be anchoring a menu the reader just opened; swapping them would leave
        // the popup pointing at a node that no longer exists.
        if (popupIsOpen()) return;
        beforeOpen.current?.();
        peekingRef.current = true;
        setPeeking(true);
      }, NAV_PEEK_INTENT_MS);
    };

    const onLeave = (event: PointerEvent) => {
      cancelTimer(intentTimer);
      armedRef.current = true;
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
        if (popupIsOpen()) {
          stopWatching(watcher);
          const onMove2 = (move: PointerEvent) => {
            if (railRef.current?.contains(move.target as Node)) return;
            if (popupIsOpen()) return;
            stopWatching(watcher);
            peekingRef.current = false;
            setPeeking(false);
          };
          watcher.current = onMove2;
          document.addEventListener("pointermove", onMove2);
          return;
        }
        peekingRef.current = false;
        setPeeking(false);
      }, NAV_PEEK_GRACE_MS);
    };

    rail.addEventListener("pointermove", onMove);
    rail.addEventListener("pointerleave", onLeave);
    return () => {
      rail.removeEventListener("pointermove", onMove);
      rail.removeEventListener("pointerleave", onLeave);
      stopWatching(watcher);
    };
  }, [enabled, railRef]);

  return { peeking, close };
}
