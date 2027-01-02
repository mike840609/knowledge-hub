"use client";

import { useLayoutEffect, type RefObject } from "react";

export const titleFieldClasses = "mt-2 block w-full min-h-[1lh] [field-sizing:content] resize-none overflow-hidden break-words border-0 bg-transparent p-0 text-page-title sm:text-document-title font-bold tracking-tight text-kh-text outline-none placeholder:text-kh-text-muted";

/** A title is one stored line, but may need several visual lines. Older browsers lack field-sizing. */
export function useWrappingTitle(ref: RefObject<HTMLTextAreaElement | null>, value: string, shown = true) {
  useLayoutEffect(() => {
    const field = ref.current;
    if (!shown || !field || globalThis.CSS?.supports?.("field-sizing", "content")) return;

    const resize = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    };
    resize();
    // Opening the sidebar or Details can change the available width without a window resize.
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", resize);
      return () => window.removeEventListener("resize", resize);
    }
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === field.clientWidth) return;
      width = field.clientWidth;
      resize();
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [ref, value, shown]);
}
