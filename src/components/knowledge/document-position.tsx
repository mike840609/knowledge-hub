"use client";

import { useLayoutEffect, useRef } from "react";
import { arrivalRanges, hasMatch, MATCH_REQUEST, takeMatch } from "../search/search-arrival";
import { scrollToFirstShown, termRanges } from "../search/search-ranges";

export function readPosition(key: string) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch { return 0; }
}
export function savePosition(key: string, value: number) {
  try {
    if (value > 0) localStorage.setItem(key, String(Math.round(value)));
    else localStorage.removeItem(key);
  } catch { /* Private browsing can disable storage. */ }
}

// Restore a complete stand-in before paint, then reapply the saved position to
// the editor only if the reader hasn't moved in the meantime.
export function DocumentPosition({ documentId, userId, ready = true, partial = false }: { documentId: string; userId: string; ready?: boolean; partial?: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  // Null after the first restoration. Resuming after a Markdown switch already
  // has a position in the live article, even if it happens to be the very top.
  const startingOffset = useRef<number | null>(0);
  useLayoutEffect(() => {
    const pane = marker.current?.closest<HTMLElement>(".kh-document-pane");
    if (!pane) return;
    if (!ready && !partial && !window.location.hash && !hasMatch(documentId)) {
      const top = readPosition("kh:reading:" + userId + ":" + documentId);
      // A fresh stand-in starts at zero. Measuring it now forces layout of
      // every paragraph even when there is no saved offset to apply.
      if (!top) {
        startingOffset.current = 0;
        return;
      }
      if (!pane.scrollTop) pane.scrollTop = top;
    }
    startingOffset.current = pane.scrollTop;
  }, [userId, documentId]);

  useLayoutEffect(() => {
    const pane = marker.current?.closest<HTMLElement>(".kh-document-pane");
    if (!pane || !ready) return;
    const key = "kh:reading:" + userId + ":" + documentId;
    const initialTop = readPosition(key);
    let top = initialTop;
    let timer: number | undefined;
    let clear: number | undefined;
    let frame: number;
    const highlight = "search-arrival";
    const persist = () => { if (timer !== undefined) savePosition(key, top); };
    const record = () => {
      top = pane.scrollTop;
      window.clearTimeout(timer);
      timer = window.setTimeout(persist, 250);
    };
    const arrive = (initial: boolean) => {
      const request = takeMatch(documentId);
      if (request) {
        const article = pane.querySelector("[data-review-document]");
        const ranges = article ? termRanges(article, request.terms) : [];
        scrollToFirstShown(pane, arrivalRanges(ranges, request.hit));
        if (typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined") {
          window.clearTimeout(clear);
          CSS.highlights.set(highlight, new Highlight(...ranges));
          clear = window.setTimeout(() => CSS.highlights.delete(highlight), 3500);
        }
      } else if (initial && !window.location.hash) {
        // scrollTop can change before the browser delivers its first scroll event.
        if (pane.scrollTop !== startingOffset.current) record();
        else pane.scrollTop = initialTop;
      }
      startingOffset.current = null;
    };
    const match = () => {
      if (!hasMatch(documentId)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => arrive(false));
    };
    frame = requestAnimationFrame(() => arrive(true));
    pane.addEventListener("scroll", record);
    window.addEventListener("pagehide", persist);
    window.addEventListener(MATCH_REQUEST, match);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.clearTimeout(clear);
      if (clear !== undefined) CSS.highlights.delete(highlight);
      persist();
      pane.removeEventListener("scroll", record);
      window.removeEventListener("pagehide", persist);
      window.removeEventListener(MATCH_REQUEST, match);
    };
  }, [userId, documentId, ready]);
  return <span ref={marker} hidden />;
}
