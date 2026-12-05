"use client";

import { useEffect, useState, type RefObject } from "react";
import { HeadingSlugger } from "@/shared/markdown/heading-slug";

/**
 * A heading inside the document, by its slug. Looked up within the article
 * rather than with `getElementById`: an author's heading "Tree Filter" has the
 * id of the explorer's filter box, and the page-wide lookup would return
 * whichever comes first in the DOM — the explorer — and scroll to it.
 */
export function findHeading(slug: string, scope?: ParentNode | null): HTMLElement | null {
  const root: ParentNode = scope ?? document;
  const selector = `[id="${CSS.escape(slug)}"]`;
  if (root === document) {
    const read = document.querySelector<HTMLElement>(`[data-document-pane] article ${selector}`);
    if (read) return read;
    // A shared page (`/s/:token`) has no document pane: its one reviewed article is the document.
    const shared = document.querySelector<HTMLElement>(`.kh-share-page article[data-review-document] ${selector}`);
    if (shared) return shared;
    const edited = document.querySelector<HTMLElement>(`[data-document-pane] .kh-editor ${selector}`);
    if (edited) return edited;
    // The composer's editor does not carry the reader's ids; its headings take the reader's slugs in reading order.
    const slugger = new HeadingSlugger();
    const editing = document.querySelectorAll<HTMLElement>("[data-document-pane] .kh-editor :is(h1, h2, h3, h4, h5, h6)");
    return [...editing].find((heading) => slugger.slug((heading.textContent ?? "").trim()) === slug) ?? null;
  }
  // Scoped to one pane's own root (the pane wrapper or its scroll container):
  // the root already sits inside its pane, so the pane qualifier would match
  // nothing and is dropped — the search stays inside this pane only.
  const read = root.querySelector<HTMLElement>(`article ${selector}`);
  if (read) return read;
  const edited = root.querySelector<HTMLElement>(`.kh-editor ${selector}`);
  if (edited) return edited;
  const slugger = new HeadingSlugger();
  const editing = root.querySelectorAll<HTMLElement>(".kh-editor :is(h1, h2, h3, h4, h5, h6)");
  return [...editing].find((heading) => slugger.slug((heading.textContent ?? "").trim()) === slug) ?? null;
}

/** How far below the top of the pane a heading counts as "the one being read". */
const READING_LINE = 96;

/**
 * Which heading the reader is in, given each heading's distance from the top
 * of the scroll pane in document order.
 *
 * It is the last heading that has reached the reading line, so a long section
 * stays attributed to its own heading until the next one arrives — a set of
 * "currently visible" headings cannot say that, and goes blank in the middle
 * of any section longer than the pane. Before the first heading has reached
 * the line the first entry is active, and at the very bottom the last one is:
 * a short final section never gets far enough up to cross the line, and would
 * otherwise never be highlighted at all.
 */
export function pickActiveIndex(tops: readonly number[], atBottom: boolean, readingLine = READING_LINE): number {
  if (tops.length === 0) return -1;
  if (atBottom) return tops.length - 1;
  let active = 0;
  for (let index = 0; index < tops.length; index += 1) {
    if (tops[index] <= readingLine) active = index;
    else break;
  }
  return active;
}

/**
 * The slug of the heading the reader is in, for the outline to highlight.
 * A workspace pane is a scroll container of its own rather than the window, so
 * this listens to it (passively, once per frame). A shared page scrolls the
 * window instead; it passes `"window"`, and distances are then measured from
 * the top of the viewport.
 */
export function useActiveHeading(slugs: readonly string[], rootRef: RefObject<HTMLElement | null> | "window"): string | null {
  const [active, setActive] = useState<string | null>(slugs[0] ?? null);
  const key = slugs.join("\n");

  useEffect(() => {
    const root = rootRef === "window" ? null : rootRef.current;
    if ((rootRef !== "window" && !root) || slugs.length === 0) {
      setActive(null);
      return;
    }
    const page = document.documentElement;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rootTop = root ? root.getBoundingClientRect().top : 0;
      const tops = slugs.map((slug) => {
        const element = findHeading(slug, root);
        return element ? element.getBoundingClientRect().top - rootTop : Number.POSITIVE_INFINITY;
      });
      const atBottom = root
        ? root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : window.scrollY > 0 && window.scrollY + window.innerHeight >= page.scrollHeight - 2;
      const index = pickActiveIndex(tops, atBottom);
      setActive(index < 0 ? null : slugs[index]);
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    };
    const scroller: HTMLElement | Window = root ?? window;
    measure();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(root ?? page);
    return () => {
      scroller.removeEventListener("scroll", schedule);
      resize.disconnect();
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
    // `key` stands for `slugs`: the array is rebuilt every render.
  }, [key, rootRef]);

  return active;
}
/** Opens closed ancestor disclosures so a jumped-to heading is actually visible. */
export function openAncestorDetails(target: HTMLElement): void {
  let ancestor = target.parentElement;
  while (ancestor) {
    // A toggle heading's own title is shown while it is closed: reaching it opens nothing (toggle heading spec, decision 3).
    const inTitle = ancestor instanceof HTMLDetailsElement && [...ancestor.children].some((child) => child.tagName === "SUMMARY" && child.contains(target));
    if (ancestor instanceof HTMLDetailsElement && !inTitle) ancestor.open = true;
    ancestor = ancestor.parentElement;
  }
}
