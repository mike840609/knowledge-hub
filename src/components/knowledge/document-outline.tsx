"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import type { OutlineEntry } from "@/shared/markdown/outline";
import { findHeading, openAncestorDetails } from "./use-active-heading";

/** One step of indent per outline level. Geometry that depends on data, so it is a style rather than a class. */
function indent(level: number): { paddingLeft: string } {
  return { paddingLeft: `${0.75 + level * 0.625}rem` };
}

function reduceMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Takes the reader to a heading. The link's own `href` is the fallback — it
 * works with scripts off and from "open in new tab" — this only adds the
 * smooth scroll and keeps the address in step without adding a history entry
 * per click, so Back leaves the document instead of walking its headings.
 */
function goToHeading(event: MouseEvent<HTMLAnchorElement>, slug: string, onNavigate?: () => void): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = findHeading(slug);
  if (!target) return;
  openAncestorDetails(target);
  event.preventDefault();
  target.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
  window.history.replaceState(window.history.state, "", `#${encodeURIComponent(slug)}`);
  onNavigate?.();
}

export function OutlineList({
  entries,
  activeSlug,
  onNavigate,
}: {
  entries: readonly OutlineEntry[];
  activeSlug: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ol className="border-l border-kh-border">
      {entries.map((entry) => {
        const active = entry.slug === activeSlug;
        return (
          <li key={entry.slug}>
            <a
              href={`#${encodeURIComponent(entry.slug)}`}
              data-outline-link=""
              aria-current={active ? "location" : undefined}
              onClick={(event) => goToHeading(event, entry.slug, onNavigate)}
              className={`-ml-px block rounded-r-md border-l py-1 pr-2 text-body-sm transition-colors kh-focus-ring ${
                active
                  ? "border-kh-primary font-medium text-kh-selected-text"
                  : "border-transparent text-kh-text-muted hover:text-kh-text"
              }`}
            >
              <span className="line-clamp-2 break-words" style={indent(entry.level)} title={entry.text}>
                {entry.text}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The document's outline. Three placements show the same list — a rail beside
 * the content, a disclosure above it, a tab in the inspector — and the pane's
 * width (a container query in globals.css), not the viewport, decides which of
 * the first two appears, because the sidebars and the inspector take a
 * variable share of the viewport.
 */
export function OutlineRail({ entries, activeSlug }: { entries: readonly OutlineEntry[]; activeSlug: string | null }) {
  const rail = useRef<HTMLElement>(null);
  // A long outline scrolls inside the rail, so the heading being read can sit out of view. Only the rail's own
  // scroll moves: scrollIntoView would also move the page.
  useEffect(() => {
    const box = rail.current;
    const link = box?.querySelector<HTMLElement>("[aria-current]");
    if (!box || !link) return;
    const above = link.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const below = link.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (above < 0) box.scrollTop += above;
    else if (below > 0) box.scrollTop += below;
  }, [activeSlug]);
  if (entries.length === 0) return null;
  return (
    // Stuck clear of the document's breadcrumb, which a wide screen pins to the top of the pane (48px).
    <aside
      ref={rail}
      aria-label="On this page"
      className="kh-outline-scroll sticky top-8 max-h-[calc(100vh-8rem)] supports-[max-height:100dvh]:max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain py-6 pr-4"
    >
      <h2 className="mb-2 text-caption text-kh-text-muted">On this page</h2>
      <OutlineList entries={entries} activeSlug={activeSlug} />
    </aside>
  );
}

export function OutlineDisclosure({ entries, activeSlug, bare = false }: { entries: readonly OutlineEntry[]; activeSlug: string | null; /** Inside the reading column already (under the page's own title), so it brings no column of its own. */ bare?: boolean }) {
  if (entries.length === 0) return null;
  return (
    <div className={`kh-outline-inline ${bare ? "mt-2" : "kh-reading-column"}`}>
      {/* As wide as the text under it, not the column: tables and code may take the column, prose does not (reader-measure spec §1). */}
      <details className="mb-2 max-w-measure rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-2">
        <summary className="cursor-pointer rounded-md text-body-sm font-medium text-kh-text-secondary kh-focus-ring">
          On this page
        </summary>
        <nav aria-label="On this page" className="mt-2">
          <OutlineList entries={entries} activeSlug={activeSlug} />
        </nav>
      </details>
    </div>
  );
}
