"use client";

import { useLayoutEffect, useRef } from "react";
import { MATCH_REQUEST, takeMatch } from "../search/search-arrival";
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

// Mount alongside the final article. The layout and the loading stand-in can both be shorter
// than the destination and would clamp the saved offset before the editor was ready.
export function DocumentPosition({ documentId, userId }: { documentId: string; userId: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const pane = marker.current?.closest<HTMLElement>(".kh-document-pane");
    if (!pane) return;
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
      const terms = takeMatch(documentId);
      if (terms) {
        const article = pane.querySelector("[data-review-document]");
        const ranges = article ? termRanges(article, terms) : [];
        scrollToFirstShown(pane, ranges);
        if (typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined") {
          window.clearTimeout(clear);
          CSS.highlights.set(highlight, new Highlight(...ranges));
          clear = window.setTimeout(() => CSS.highlights.delete(highlight), 3500);
        }
      } else if (initial && !window.location.hash) pane.scrollTop = initialTop;
    };
    const match = () => {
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
  }, [userId, documentId]);
  return <span ref={marker} hidden />;
}
