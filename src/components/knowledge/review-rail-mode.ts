"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { REVIEW_ITEM_PARAGRAPH, REVIEW_PATH } from "@/shared/markdown/remark-review-paths";

const DOCUMENT = ".kh-review-document";

/**
 * Whether discussions are a rail beside the article here, or a drawer over it.
 *
 * The stylesheet decides, and this asks it: `--review-rail` is `inline` where there is room. On a
 * shared page that is a matter of the window; in the workspace it is a matter of the document
 * pane, whose width depends on what else is open beside it — which is why no media query in a
 * script can answer for both.
 */
export function reviewRailInline(): boolean {
  const reviewed = document.querySelector<HTMLElement>(DOCUMENT);
  return !!reviewed && getComputedStyle(reviewed).getPropertyValue("--review-rail").trim() === "inline";
}

/** Calls back when the answer may have changed: the window was resized, or the pane was. */
export function watchReviewRail(onChange: () => void): () => void {
  const pane = document.querySelector<HTMLElement>(DOCUMENT)?.closest<HTMLElement>(".kh-document-pane");
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onChange);
  if (pane) observer?.observe(pane);
  window.addEventListener("resize", onChange);
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", onChange);
  };
}

/** As long as `.kh-reading-column`'s margin takes to slide (120ms in globals.css), and a frame over. */
const SETTLE_MS = 200;
const BLOCK = `[${REVIEW_PATH}],li[${REVIEW_ITEM_PARAGRAPH}]`;

/**
 * Opening or closing the rail moves the article under the reader: where the outline gives the rail
 * its place it is drawn above the article instead, the column narrows or widens and its text wraps
 * again; in the workspace pane the column's sliding margin keeps the browser's own scroll anchoring
 * from making up for any of it. Called just before the change: `place` (the paragraph a button
 * beside it was pressed for), else what is selected, else the first block in sight, is held where
 * it is on screen until the column has stopped moving. At the very top of the page with nothing
 * selected nothing is held, so the outline drawn above the article is seen.
 * ponytail: a scroll by the reader in those 200ms is undone; hold on a transitionend if that bites.
 */
export function holdReadingPlace(reading: HTMLElement | null, place?: Element | null): void {
  const article = reading?.querySelector<HTMLElement>("[data-review-document]");
  const scroller = article?.closest<HTMLElement>(".kh-document-pane, #kh-workspace-main") ?? document.scrollingElement;
  if (!article || !scroller || !reviewRailInline()) return;
  const selection = window.getSelection();
  const range = selection?.rangeCount && !selection.isCollapsed && article.contains(selection.getRangeAt(0).commonAncestorContainer) ? selection.getRangeAt(0).cloneRange() : null;
  if (!place && !range && scroller.scrollTop < 1) return;
  const sightTop = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  const anchor = place ?? range ?? Array.from(article.querySelectorAll<HTMLElement>(BLOCK)).find(block => block.getBoundingClientRect().bottom > sightTop);
  if (!anchor) return;
  const before = anchor.getBoundingClientRect().top;
  const start = performance.now();
  const hold = () => {
    const moved = anchor.getBoundingClientRect().top - before;
    if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
    if (performance.now() - start < SETTLE_MS) requestAnimationFrame(hold);
  };
  requestAnimationFrame(hold);
}

/**
 * Whether the discussions are shown, and as what: a rail beside the article, or a drawer over it. `change` sets it
 * through what holds the reader's place (`holdReadingPlace`); `opens` says, once, whether they open with the document.
 *
 * The two are kept apart, because a rail never turns into a drawer by itself: where its room goes (a side peek, Details,
 * a narrower window) it steps aside, and it is back with the room. A drawer is only ever asked for; one that gets the
 * room is a rail from then on (2026-12-27-ui-review-fixes-design.md §8).
 *
 * `holdAt` names the paragraph to hold should the rail open in this frame: a paragraph's button
 * opens it through paths (`changeOpen`, the Drawer's `onOpenChange`) that take no argument for it.
 */
export function useReviewRailOpen(readingRef: RefObject<HTMLElement | null>, opens?: () => boolean) {
  const [state, setState] = useState({ inline: false, rail: false, drawer: false });
  const arrival = useRef(opens);
  // Before the first paint, on a page just hydrated as on one just navigated to: what opens with the document moves nothing.
  useLayoutEffect(() => {
    const inline = reviewRailInline();
    // The root layout's pre-paint script may have made the rail's room already. From here the attributes are React's,
    // which rendered neither and would leave them standing.
    const reviewed = readingRef.current?.closest(DOCUMENT);
    reviewed?.removeAttribute("data-review-open");
    reviewed?.removeAttribute("data-review-inline");
    setState({ inline, rail: arrival.current?.() ?? false, drawer: false });
    return watchReviewRail(() => {
      const now = reviewRailInline();
      setState((last) => now === last.inline ? last : { inline: now, rail: last.rail || last.drawer, drawer: false });
    });
  }, [readingRef]);
  const open = state.inline ? state.rail : state.drawer;
  const current = useRef(open);
  current.current = open;
  const place = useRef<Element | null>(null);
  const change = useCallback((next: boolean) => {
    if (next !== current.current) holdReadingPlace(readingRef.current, place.current);
    place.current = null;
    current.current = next;
    setState((last) => last.inline ? { ...last, rail: next } : { ...last, drawer: next });
  }, [readingRef]);
  const holdAt = useCallback((element: Element) => {
    place.current = element;
    requestAnimationFrame(() => { place.current = null; });
  }, []);
  return { open, inline: state.inline, change, holdAt };
}

/**
 * Brings a rail card into sight below the rail's pinned toolbar. Scrolled as any element is, the
 * card's quote and author line ended under the toolbar (name, filter, Next open, Comment on
 * selected text), which is pinned over the top of the rail. `block` as `scrollIntoView` takes it;
 * a card too tall to fit below the toolbar is shown from its top.
 */
export function revealReviewCard(card: HTMLElement, block: "center" | "nearest", behavior: ScrollBehavior = "auto") {
  // A card glides to its new place (120ms): measure where it ends, not where it is mid-glide.
  card.getAnimations?.().forEach(animation => animation.finish());
  const toolbar = card.closest(".kh-review-panel")?.querySelector<HTMLElement>(".kh-review-toolbar");
  const style = toolbar ? getComputedStyle(toolbar) : null;
  // 12px: the rail's gap between cards.
  const clearance = toolbar && style?.position === "sticky" ? (parseFloat(style.top) || 0) + toolbar.offsetHeight + 12 : 0;
  card.style.scrollMarginTop = `${clearance}px`;
  card.scrollIntoView({ block: card.offsetHeight <= window.innerHeight - clearance ? block : "start", behavior });
}
