"use client";
import { useReviewDomVersion } from "./review-dom-version";
import { useEffect, type RefObject } from "react";
import type { ReviewAnchor, ReviewThreadView, OwnerReviewThreadView } from "@/modules/knowledge/domain/document-review";
import { EXPAND_CODE_BLOCK } from "./code-block";
import { createReviewRangeResolver } from "./review-selection";
import { reviewRailInline } from "./review-rail-mode";

/**
 * The discussions whose passages are marked in the text (highlight and margin marker): a resolved one
 * is settled, so it is drawn only where the reader asked for resolved ones (a filter other than Open)
 * or is looking at it. Google Docs fades resolved comments out of the text the same way.
 */
export function drawnReviewThreads<T extends { id: string; status: string }>(threads: T[] | undefined, filter: string, activeThreadId?: string): T[] | undefined {
  return threads?.filter(thread => thread.status === "OPEN" || filter !== "OPEN" || thread.id === activeThreadId);
}

/** Native highlights never rewrite Markdown DOM or expose hidden/outdated quotes.
 * Browsers without the Highlight API retain the accessible quote buttons. */
export function useReviewHighlights(markdown: string, threads?: (ReviewThreadView | OwnerReviewThreadView)[], activeThreadId?: string) {
  const domVersion = useReviewDomVersion();
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-review-document]");
    if (!root || !threads?.length) return;
    const resolve = createReviewRangeResolver(root, markdown);
    const ranges = threads.flatMap(thread => {
      if (("visibility" in thread && thread.visibility === "HIDDEN") || thread.currentAnchor.match === "OUTDATED" || !thread.currentAnchor.anchor) return [];
      const range = resolve(thread.currentAnchor.anchor);
      return range ? [{ threadId: thread.id, range }] : [];
    });
    // A long code block a comment is on opens whole, as a closed disclosure does for its quote.
    for (const { range } of ranges) range.startContainer.parentElement?.closest("[data-code-block]")?.dispatchEvent(new Event(EXPAND_CODE_BLOCK));
    const registry = (globalThis.CSS as typeof CSS & { highlights?: Map<string, unknown> })?.highlights;
    const HighlightClass = (globalThis as typeof globalThis & { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (registry && HighlightClass) {
      registry.set("document-review", new HighlightClass(...ranges.map(item => item.range)));
      registry.set("document-review-active", new HighlightClass(...ranges.filter(item => item.threadId === activeThreadId).map(item => item.range)));
    }
    function focusDiscussion(event: PointerEvent) {
      // Clicking editable text must place the caret, never transfer focus to a comment card.
      if (event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
      if (!window.getSelection()?.isCollapsed) return;
      const candidates = ranges.filter(({range}) => Array.from(range.getClientRects()).some(rect => event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom));
      const target = candidates.find(item => item.threadId === activeThreadId) ?? candidates[0];
      if (!target) return;
      document.dispatchEvent(new CustomEvent("review-focus-thread", { detail: target.threadId }));
      // The drawer mounts its contents in response to the event.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-review-thread]"));
        sections.filter(item => item.dataset.reviewThread === target.threadId).forEach(item => { const details = item.closest("details"); if (details) details.open = true; });
        const section = sections.find(item => item.dataset.reviewThread === target.threadId && item.getClientRects().length > 0);
        if (!section) return;
        const details = section.closest("details"); if (details) details.open = true;
        if (section.closest("[data-review-rail]")) return; // Shared shell owns its focus handoff.
        section.focus({preventScroll:true});
        // The desktop card is placed beside this passage. Scrolling it into view can move
        // the very text the reader just clicked; only the drawer/owner list needs scrolling.
        if (!section.closest("[data-review-rail]") || !reviewRailInline()) section.scrollIntoView({block:"nearest",behavior:"smooth"});
      }));
    }
    root.addEventListener("pointerup", focusDiscussion);
    return () => { root.removeEventListener("pointerup", focusDiscussion); registry?.delete("document-review"); registry?.delete("document-review-active"); };
  }, [markdown, threads, activeThreadId, domVersion]);
}

/** The passage a new comment is being written about, marked while its composer is open: pressing
 * Comment empties the browser's own selection, and nothing else would say what is being remarked on.
 * Unmarked when the composer closes (sent, cancelled, or the panel gone). */
export function useReviewDraftHighlight(readingRef: RefObject<HTMLElement | null>, anchor: ReviewAnchor | null | undefined, markdown: string) {
  const domVersion = useReviewDomVersion();
  useEffect(() => {
    const registry = (globalThis.CSS as typeof CSS & { highlights?: Map<string, unknown> })?.highlights;
    const HighlightClass = (globalThis as typeof globalThis & { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    const root = readingRef.current?.querySelector<HTMLElement>("[data-review-document]");
    const range = root && anchor ? createReviewRangeResolver(root, markdown)(anchor) : null;
    if (registry && HighlightClass && range) registry.set("document-review-draft", new HighlightClass(range));
    else registry?.delete("document-review-draft");
    return () => { registry?.delete("document-review-draft"); };
  }, [readingRef, anchor, markdown, domVersion]);
}
