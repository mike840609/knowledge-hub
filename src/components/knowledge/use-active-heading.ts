"use client";

import { useEffect, useState, type RefObject } from "react";
import { HeadingSlugger } from "@/shared/markdown/heading-slug";
import { UPLOAD_SLOT } from "./not-text";

// The pane's scroll root is already inside [data-document-pane]. Shared pages
// have no pane, so only their reviewed article participates in window lookups.
const paneScopes = ["article", ".kh-editor"];
const pageScopes = ["[data-document-pane] article", ".kh-share-page article[data-review-document]", "[data-document-pane] .kh-editor"];

// A newly mounted editor may not have its heading ids yet. Fall back to
// the same labels as the editor's headingText, including image alt text
// and the written form of a wikilink rather than its display label. The card
// of an image on its way is no part of a heading.
function* editorHeadings(root: ParentNode) {
  const editor = root === document ? "[data-document-pane] .kh-editor" : ".kh-editor";
  const slugger = new HeadingSlugger();
  for (const heading of root.querySelectorAll<HTMLElement>(`${editor} :is(h1, h2, h3, h4, h5, h6)`)) {
    let label = heading;
    if (heading.querySelector(`img, [data-kh-wiki-raw], .${UPLOAD_SLOT}`)) {
      label = heading.cloneNode(true) as HTMLElement;
      for (const card of label.querySelectorAll("." + UPLOAD_SLOT)) card.remove();
      for (const image of label.querySelectorAll("img")) image.replaceWith(image.alt);
      for (const wiki of label.querySelectorAll("[data-kh-wiki-raw]")) wiki.replaceWith(wiki.getAttribute("data-kh-wiki-raw")!);
    }
    yield [slugger.slug(label.textContent.trim()), heading] as const;
  }
}

/**
 * A heading inside the document, by its slug. Looked up within the article
 * rather than with `getElementById`: an author's heading "Tree Filter" has the
 * id of the explorer's filter box, and the page-wide lookup would return
 * whichever comes first in the DOM — the explorer — and scroll to it.
 */
export function findHeading(slug: string, scope?: ParentNode | null): HTMLElement | null {
  const root: ParentNode = scope ?? document;
  const selector = `[id="${CSS.escape(slug)}"]`;
  for (const container of root === document ? pageScopes : paneScopes) {
    const match = root.querySelector<HTMLElement>(`${container} ${selector}`);
    if (match) return match;
  }
  for (const [name, heading] of editorHeadings(root)) {
    if (name === slug) return heading;
  }
  return null;
}

// Resolve an entire outline in a bounded number of queries. As in findHeading,
// the first match wins even if multiple elements carry the same id.
function resolveHeadings(root: ParentNode, slugs: readonly string[]) {
  const bySlug = new Map<string, HTMLElement>();
  for (const container of root === document ? pageScopes : paneScopes) {
    for (const element of root.querySelectorAll<HTMLElement>(`${container} [id]`)) {
      if (!bySlug.has(element.id)) bySlug.set(element.id, element);
    }
    if (slugs.every((slug) => bySlug.has(slug))) return slugs.map((slug) => bySlug.get(slug));
  }
  for (const [name, heading] of editorHeadings(root)) {
    if (!bySlug.has(name)) bySlug.set(name, heading);
  }
  return slugs.map((slug) => bySlug.get(slug));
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
  return activeIndex(tops.length, atBottom, (index) => tops[index] <= readingLine);
}

function activeIndex(count: number, atBottom: boolean, reached: (index: number) => boolean): number {
  if (count === 0) return -1;
  if (atBottom) return count - 1;
  let active = 0;
  for (let index = 0; index < count; index += 1) {
    if (reached(index)) active = index;
    else break;
  }
  return active;
}

/**
 * The slug of the heading the reader is in, for the outline to highlight.
 * A workspace pane is a scroll container of its own rather than the window, so
 * this listens to it (passively, once per frame). A shared page scrolls the
 * window instead; it passes `"window"`, and distances are then measured from
 * the top of the viewport. Read in the Hub, it scrolls the shell's pane.
 */
export function useActiveHeading(slugs: readonly string[], rootRef: RefObject<HTMLElement | null> | "window"): string | null {
  const [active, setActive] = useState<string | null>(slugs[0] ?? null);
  const key = slugs.join("\n");

  useEffect(() => {
    const root = rootRef === "window" ? document.getElementById("kh-workspace-main") : rootRef.current;
    if ((rootRef !== "window" && !root) || slugs.length === 0) {
      setActive(null);
      return;
    }
    const page = document.documentElement;
    let headings: (HTMLElement | undefined)[] | null = null;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rootTop = root ? root.getBoundingClientRect().top : 0;
      // Read positions live through the first unreached heading. Images,
      // reflow and disclosures can move cached nodes between scrolls.
      const nodes = headings ??= resolveHeadings(root ?? document, slugs);
      const atBottom = root
        ? root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : window.scrollY > 0 && window.scrollY + window.innerHeight >= page.scrollHeight - 2;
      const index = activeIndex(nodes.length, atBottom, (i) => {
        const node = nodes[i];
        return !!node && node.getBoundingClientRect().top - rootTop <= READING_LINE;
      });
      setActive(index < 0 ? null : slugs[index]);
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    };
    const scroller: HTMLElement | Window = root ?? window;
    // Coalesce the initial read with the observer notifications. Avoid
    // synchronously laying out the entire reader while it is handing off
    // to the editor. Small outlines retain immediate initial selection.
    if (slugs.length < 40) measure();
    else schedule();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(root ?? page);
    // Reader/editor swaps and same-slug replacements keep the effect key.
    // Ignore styling changes (including the outline's own active link).
    const changes = new MutationObserver(records => {
      // Portal controls and syntax highlighting add many text nodes and
      // spans without moving or replacing headings. Don't rescan the
      // document (or force layout) for every such update.
      const selector = "h1,h2,h3,h4,h5,h6";
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (record.type === "characterData" && !target?.closest(selector)) continue;
        if (record.type === "childList" && !target?.closest(selector)) {
          const structural = (node: Node) => node instanceof Element &&
            (node.matches(selector + ",article,.kh-editor,[id]") || !!node.querySelector(selector + ",[id]"));
          if (![...record.addedNodes, ...record.removedNodes].some(structural)) continue;
        }
        headings = null;
        schedule();
        break;
      }
    });
    changes.observe(root ?? page, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ["id", "data-review-document", "data-document-pane"],
    });
    return () => {
      changes.disconnect();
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
