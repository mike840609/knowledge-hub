"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ExpandDiagram } from "./expand-diagram";
import { codeAsWritten } from "./copy-code-button";
import { DIAGRAM_REASONS, diagrams, readTheme, subscribeTheme, type DiagramOutcome } from "./mermaid-queue";

// Keep measurements across reader/editor handoffs and short return visits.
const heights = new Map<string, number>();

/**
 * A `mermaid` code block, and its diagram once that is drawn (reader-mermaid spec).
 *
 * `children` is the code block as the server sent it, and it stays where it is whatever happens:
 * a comment is anchored in its text, so it is never moved or made again. Until a drawing arrives —
 * and for good, when there is none — the disclosure it sits in is open and has no heading, and the
 * block reads as the code block it is. Drawn, the disclosure closes and is called `Source`.
 *
 * The diagram is an `<img>`. The SVG is never put into the page as markup: as an image it runs
 * no script, loads nothing, and its styles reach nothing outside it.
 *
 * `large` is what takes long to lay out (`heavyLayout`): it is given a window of a fixed height. Such a
 * diagram, and any that is wider than the column, can be enlarged.
 */
export function MermaidBlock({ children, hint, large }: { children?: ReactNode; large?: boolean; hint?: { id: string; height: number } }) {
  const figure = useRef<HTMLElement>(null);
  // What the queue was last asked for, and which request that was.
  const asked = useRef<{ theme: string; index: number; text: string } | null>(null);
  const request = useRef(0);
  const [outcome, setOutcome] = useState<DiagramOutcome | null>(null);
  // Whether the picture's frame has something to scroll to, and whether it ever had. Expand is not taken back when the
  // column widens: its dialog may be open, or a hand on it.
  const [scrolls, setScrolls] = useState(false);
  const [wide, setWide] = useState(false);
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "");

  useLayoutEffect(() => {
    const element = figure.current;
    if (!element) return;
    if (outcome && "reason" in outcome) {
      element.style.removeProperty("min-height");
      return;
    }
    const text = codeAsWritten(element.querySelector("pre")?.textContent ?? "");
    if (!outcome) {
      const height = heights.get(text);
      if (height) element.style.minHeight = height + "px";
      return;
    }
    element.style.removeProperty("min-height");
    if (element.querySelector("details")?.open || asked.current?.text !== text) return;
    const height = element.offsetHeight;
    if (height) {
      heights.delete(text);
      heights.set(text, height);
      if (heights.size > 32) heights.delete(heights.keys().next().value!);
      // Only measured, closed figures in workspace notes inform reloads.
      if (hint && element.closest("#kh-workspace-main") && height <= 4096) {
        try {
          const entries = JSON.parse(sessionStorage.getItem("kh.diagram-heights.v2") ?? "[]");
          const kept = Array.isArray(entries) ? entries.filter(row => Array.isArray(row) && row[0] !== hint.id).slice(-31) : [];
          sessionStorage.setItem("kh.diagram-heights.v2", JSON.stringify([...kept, [hint.id, height]]));
        } catch { /* Storage is optional. */ }
      }
    }
  }, [outcome, hint?.id, wide]);

  // Runs when the theme changes, and when the server sends this place a code block again while the block stays
  // mounted (every `router.refresh()` does: `children` is a new element then, and not for the block's own
  // state). It asks for a drawing only when the theme, the source, or the block's place among the page's
  // diagrams is other than what it last asked for: one drawing can hold the page for seconds, and the same
  // three give the same picture. The picture on show stays until its replacement arrives.
  useEffect(() => {
    const element = figure.current;
    if (!element) return;
    // Read from the page, as the copy button reads it: a prop would send the code a second time.
    const text = codeAsWritten(element.querySelector("pre")?.textContent ?? "");
    const index = Array.from(document.querySelectorAll("[data-mermaid]")).indexOf(element);
    const last = asked.current;
    if (last && last.theme === theme && last.index === index && last.text === text) return;
    asked.current = { theme, index, text };
    // Compared when the answer arrives, not cancelled when this effect runs again: a run that asks for nothing
    // must leave the answer still on its way to be shown.
    const mine = ++request.current;
    void diagrams().draw(element, index, text).then((result) => {
      if (mine !== request.current) return;
      // Not an answer about this source: Mermaid may load next time, so the next refresh asks again.
      if ("reason" in result && result.reason === DIAGRAM_REASONS.unloaded) asked.current = null;
      setOutcome(result);
    });
  }, [theme, children]);

  useEffect(() => {
    const element = figure.current;
    return () => {
      // The queue drops whatever this block was waiting for, so a block mounted again must ask again.
      asked.current = null;
      if (element) diagrams().forget(element);
    };
  }, []);

  const drawn = outcome && "drawn" in outcome ? outcome.drawn : null;
  const preview = useRef<HTMLDivElement>(null);
  // Before the first paint with the picture in it, so that Expand comes with it and moves nothing.
  useLayoutEffect(() => {
    const box = preview.current;
    if (!drawn || !box) return;
    const measure = () => {
      const more = box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
      setScrolls(more);
      if (more) setWide(true);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [drawn]);
  useLayoutEffect(() => {
    // A two-dimensional graph can have an empty top-left corner. Keep the
    // start of a single row or column, and center graphs that overflow both.
    const box = preview.current;
    if (!large || !drawn || !box) return;
    const x = box.scrollWidth - box.clientWidth;
    const y = box.scrollHeight - box.clientHeight;
    if (x > 0 && y > 0) {
      box.scrollLeft = x / 2;
      box.scrollTop = y / 2;
    }
  }, [drawn, large]);

  return (
    <figure ref={figure} data-mermaid
      data-diagram-window={large && (!outcome || drawn) ? (drawn ? "drawn" : "pending") : undefined}
      className={outcome ? "flow-root" : "flow-root min-h-60"}
      data-diagram-wide={drawn && wide && !large ? "" : undefined}
      data-diagram-pending={outcome ? undefined : ""}
      style={!outcome && hint ? {
        minHeight: `var(--kh-diagram-${hint.id}, ${hint.height}px)`,
        height: `var(--kh-diagram-${hint.id}, auto)`,
        overflow: "auto",
      } : undefined}>
      {drawn && (
        <div ref={preview} {...(scrolls ? { role: "region", "aria-label": "Diagram", tabIndex: 0 } : {})} className="kh-focus-ring my-4 w-full overflow-x-auto rounded-md">
          {/* eslint-disable-next-line @next/next/no-img-element -- a blob: URL this page made; next/image has nothing to optimise. */}
          <img data-diagram src={drawn.url} width={drawn.width} height={drawn.height} alt={`Diagram (${drawn.type}). Its source follows.`} className="max-w-none" />
        </div>
      )}
      {/* Commit the disclosure and image together. An unchanged open prop
          leaves a manually opened source alone on refresh or theme changes. */}
      <details open={!drawn}>
        <summary className={drawn ? "kh-focus-ring rounded-md text-body-sm font-medium text-kh-text-muted print:hidden" : "hidden"}>Source</summary>
        {children}
      </details>
      {drawn && (large || wide) && <ExpandDiagram drawing={drawn} />}
      {outcome && "reason" in outcome && (
        <p data-diagram-reason className="-mt-2 mb-4 text-caption text-kh-text-muted">
          {outcome.reason}
        </p>
      )}
    </figure>
  );
}
