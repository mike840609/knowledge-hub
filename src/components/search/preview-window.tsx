"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type RefObject } from "react";
import type { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { termRanges, scrollToFirstShown } from "./search-ranges";
import type { PreviewSections } from "./preview-sections";

export type Preview = { markdown: string; title: string } & Partial<PreviewSections>;

export function firstSection({ markdown, title, offsets }: Preview, terms: readonly string[]) {
  if (!offsets || offsets.length <= 1 || !terms.length) return 0;
  const needles = terms.map(t => t.toLowerCase());
  const matches = (text: string) => needles.some(term => text.includes(term));
  if (matches(title.toLowerCase())) return 0;
  const index = offsets.findIndex((start, i) => matches(markdown.slice(start, offsets[i + 1]).toLowerCase()));
  return Math.max(0, index);
}

// A new result or query remounts this window. Never carry an earlier result's
// scroll offset into it. The normal reader still owns rendering and link safety.
export function PreviewWindow({ preview, terms, pane, Renderer }: {
  preview: Preview;
  terms: readonly string[];
  pane: RefObject<HTMLDivElement | null>;
  Renderer: ComponentType<Parameters<typeof MarkdownRenderer>[0]>;
}) {
  const { markdown, offsets = [0] } = preview;
  const [range, setRange] = useState(() => {
    const start = firstSection(preview, terms);
    return { start, end: start + 1 };
  });
  const top = useRef<HTMLButtonElement>(null);
  const bottom = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  const previousHeight = useRef(0);
  const { start, end } = range;
  const earlier = useCallback(() => {
    previousHeight.current = pane.current?.scrollHeight ?? 0;
    setRange({ start: start - 1, end });
  }, [pane, start, end]);
  const later = useCallback(() => setRange({ start, end: end + 1 }), [start, end]);

  useLayoutEffect(() => {
    const body = pane.current;
    if (previousHeight.current && body) {
      body.scrollTop += body.scrollHeight - previousHeight.current;
      previousHeight.current = 0;
    }
  }, [pane, start]);

  useEffect(() => {
    const body = pane.current;
    if (!body) return;
    const ranges = termRanges(body, terms);
    if (first.current) {
      scrollToFirstShown(body, ranges);
      first.current = false;
    }
    if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
    CSS.highlights.set("search-preview", new Highlight(...ranges));
    return () => { CSS.highlights.delete("search-preview"); };
  }, [pane, terms, range]);

  useEffect(() => {
    const body = pane.current;
    if (!body || typeof IntersectionObserver === "undefined") return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!active) return;
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        if (target === top.current) earlier();
        else if (target === bottom.current) later();
        break;
      }
    }, { root: body, rootMargin: "120px" });
    if (top.current) observer.observe(top.current);
    if (bottom.current) observer.observe(bottom.current);
    return () => { active = false; observer.disconnect(); };
  }, [pane, earlier, later]);

  return <div style={{ overflowAnchor: "none" }}>
    {start > 0 && <button ref={top} type="button" className="kh-focus-ring text-caption text-kh-text-muted" onClick={earlier}>Load earlier paragraphs</button>}
    {offsets.slice(start, end).map((offset, index) => {
      const header = preview.tableHeaders?.[offset];
      const body = markdown.slice(offset, offsets[start + index + 1]);
      const section = header ? markdown.slice(...header) + body : body;
      return <div key={offset} data-continued-table={header ? "" : undefined}>
        <Renderer markdown={section} unresolvedAsText quickPreview />
      </div>;
    })}
    {end < offsets.length && <button ref={bottom} type="button" className="kh-focus-ring text-caption text-kh-text-muted" onClick={later}>Load more paragraphs</button>}
  </div>;
}
