"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { SearchHitAnchor } from "./search-arrival";
import { scrollToFirstShown, termRanges } from "./search-ranges";
import type { Preview } from "./preview-window";

export type MatchNavigation = {
  matchControls?: RefObject<HTMLDivElement | null>;
  selectedMatch?: RefObject<SearchHitAnchor | undefined>;
};

type Sections = { start: number; end: number };

// On a deliberate step past the visible excerpts, skip unrelated sections
// without mounting the intervening Markdown or highlighting a second document.
function adjacent(preview: Preview, terms: readonly string[], range: Sections, direction: number) {
  const { markdown, offsets } = preview;
  if (!offsets) return;
  const needles = terms.map(t => t.toLowerCase());
  const outside = offsets.length - (range.end - range.start);
  const from = direction > 0 ? range.end : range.start - 1;
  for (let step = 0; step < outside; step++) {
    const i = (from + step * direction + offsets.length) % offsets.length;
    if (!i && needles.some(term => preview.title.toLowerCase().includes(term))) return i;
    const text = markdown.slice(offsets[i], offsets[i + 1]).toLowerCase();
    if (needles.some(term => text.includes(term))) return i;
  }
}

export function PreviewMatches({ preview, terms, pane, range, setRange, matchControls, selectedMatch }: MatchNavigation & {
  preview: Preview;
  terms: readonly string[];
  pane: RefObject<HTMLDivElement | null>;
  range: Sections;
  setRange: (range: Sections) => void;
}) {
  const ranges = useRef<Range[]>([]);
  const current = useRef<Range | undefined>(undefined);
  const first = useRef(true);
  const jump = useRef(0);
  const [status, setStatus] = useState({ index: 0, total: 0 });

  function select(index: number, scroll: boolean) {
    const found = ranges.current;
    const hit = current.current = found[index];
    if (scroll && pane.current) scrollToFirstShown(pane.current, hit ? [hit] : []);
    if (selectedMatch) {
      const text = hit?.startContainer.textContent;
      const offset = hit?.startOffset;
      const occurrence = found.slice(0, index).filter(r => r.startOffset === offset && r.startContainer.textContent === text).length;
      selectedMatch.current = text ? { text, offset, occurrence } : undefined;
    }
    if (matchControls && terms.length) setStatus({ index, total: found.length });
    if (hit && found.length > 1 && typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined") {
      CSS.highlights.set("search-preview-current", new Highlight(hit));
    }
  }

  useEffect(() => {
    const body = pane.current;
    if (!body) return;
    // The heading above the document is drawn again for every section.
    // Count it only in the first one so that a jump reaches the passage.
    const title = range.start > 0 ? body.querySelector("[data-preview-title]") : null;
    const matches = termRanges(body, terms);
    const found = ranges.current = title ? matches.filter(r => !title.contains(r.startContainer)) : matches;
    if (typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined") {
      CSS.highlights.set("search-preview", new Highlight(...found));
    }
    // Appending or prepending paragraphs must not pull a reader back to the
    // first hit. Keep the selected text node through ordinary scrolling.
    const previous = current.current;
    const retained = previous && found.findIndex(r => r.startContainer === previous.startContainer && r.startOffset === previous.startOffset);
    const index = jump.current < 0 ? found.length - 1 : jump.current > 0 ? 0 : retained ?? 0;
    if (first.current) scrollToFirstShown(body, found);
    select(Math.max(0, index), jump.current !== 0);
    first.current = false;
    jump.current = 0;
    return () => {
      if (selectedMatch) selectedMatch.current = undefined;
      if (typeof CSS === "undefined" || !CSS.highlights) return;
      CSS.highlights.delete("search-preview");
      if (found.length > 1) CSS.highlights.delete("search-preview-current");
    };
  }, [pane, terms, range]);

  function step(direction: number) {
    const next = status.index + direction;
    if (next < 0 || next >= status.total) {
      const section = adjacent(preview, terms, range, direction);
      if (section !== undefined) {
        jump.current = direction;
        setRange({ start: section, end: section + 1 });
        return;
      }
    }
    if (status.total) select((next + status.total) % status.total, true);
  }

  const partial = range.start > 0 || range.end < (preview.offsets?.length ?? 1);
  if (!matchControls?.current || !terms.length || (!partial && status.total < 2)) return null;
  const control = "kh-focus-ring rounded-md p-1 hover:bg-kh-bg-hover hover:text-kh-text";
  return createPortal(<>
    <span aria-live="polite">{partial ? "Matches" : `${status.index + 1} of ${status.total}`}</span>
    <button type="button" className={control} aria-label="Previous match" onClick={() => step(-1)}><ChevronUp size={14} /></button>
    <button type="button" className={control} aria-label="Next match" onClick={() => step(1)}><ChevronDown size={14} /></button>
  </>, matchControls.current);
}
