"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { usePersistedJson } from "./use-persisted-state";

/** In px. The most is under half of the narrowest window that shows the sidebar (1024px). */
const LEAST = 240;
const USUAL = 272;
const MOST = 480;
const STEP = 16;

const isWidth = (value: unknown): value is number => typeof value === "number" && value >= LEAST && value <= MOST;
const within = (width: number) => Math.round(Math.min(MOST, Math.max(LEAST, width)));

/**
 * The sidebar's right edge, by which its reader makes it wider for long names or narrower for the page
 * (`2026-12-27-ui-review-fixes-design.md` §3). The width is this browser's; the root layout's script draws
 * it before the first paint, and this keeps it.
 */
export function NavWidthHandle({ navId }: { navId: string }) {
  const [width, setWidth, ready] = usePersistedJson("kh:nav-width", USUAL, isWidth);
  // Where the edge is being dragged to: drawn at once, kept when it is let go of.
  const [dragged, setDragged] = useState<number | null>(null);
  const held = useRef<{ pointer: number; width: number; now: number } | null>(null);
  const drawn = dragged ?? width;
  useLayoutEffect(() => {
    if (ready) document.documentElement.style.setProperty("--kh-nav-width", `${drawn}px`);
  }, [ready, drawn]);
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Sidebar width"
      aria-orientation="vertical"
      aria-controls={navId}
      aria-valuemin={LEAST}
      aria-valuenow={drawn}
      aria-valuemax={MOST}
      title="Drag to resize. Double-click for the usual width."
      data-dragging={dragged === null ? undefined : ""}
      className="kh-nav-width-handle kh-focus-ring"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current = { pointer: event.clientX, width, now: width };
      }}
      onPointerMove={(event) => {
        if (!held.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        held.current.now = within(held.current.width + event.clientX - held.current.pointer);
        setDragged(held.current.now);
      }}
      onLostPointerCapture={() => {
        if (held.current) setWidth(held.current.now);
        held.current = null;
        setDragged(null);
      }}
      onDoubleClick={() => setWidth(USUAL)}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const next = { ArrowLeft: width - STEP, ArrowRight: width + STEP, Home: LEAST, End: MOST, Enter: USUAL }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setWidth(within(next));
      }}
    />
  );
}
