"use client";

import { useEffect, useState, type RefObject } from "react";
import { ListTree } from "lucide-react";
import { countWords } from "@/shared/markdown/word-count";
import type { OutlineEntry } from "@/shared/markdown/outline";
import { OutlineList } from "./document-outline";

export function FocusNavigation({ pane, outline, activeSlug, words, progress }: {
  pane: RefObject<HTMLDivElement | null>;
  outline: OutlineEntry[];
  activeSlug: string | null;
  words?: number;
  progress: boolean;
}) {
  const [percent, setPercent] = useState(0);
  const [selected, setSelected] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const root = pane.current;
    if (!root) return;
    const update = () => setPercent(Math.round(100 * root.scrollTop / Math.max(1, root.scrollHeight - root.clientHeight)));
    const selection = () => {
      const range = window.getSelection();
      setSelected(range && !range.isCollapsed && root.contains(range.anchorNode) ? countWords(range.toString()) : 0);
    };
    const observer = new ResizeObserver(update);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    root.addEventListener("scroll", update);
    document.addEventListener("selectionchange", selection);
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", update);
      document.removeEventListener("selectionchange", selection);
    };
  }, [pane]);
  return <>
    {progress && <progress aria-label="Reading progress" value={percent} max={100} className="pointer-events-none fixed inset-x-0 top-0 z-20 h-0.5 w-full" />}
    {!!outline.length && <nav aria-label="Focus outline" className="fixed right-2 top-1/3 z-20 flex flex-col items-end"
      onMouseEnter={() => setOpen(true)} onMouseLeave={event => { if (!event.currentTarget.contains(document.activeElement)) setOpen(false); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.currentTarget.querySelector("button")?.focus();
          setOpen(false);
        }
      }}>
      <button type="button" aria-label="Jump to heading" aria-expanded={open}
        className="rounded-md bg-kh-bg p-2 text-kh-text-muted shadow-popover hover:bg-kh-bg-hover kh-focus-ring"
        onClick={event => setOpen(event.detail && window.matchMedia("(hover: hover)").matches ? true : !open)}>
        <ListTree className="size-4" />
      </button>
      {open && <div className="max-h-[50vh] w-64 max-w-[85vw] overflow-y-auto rounded-lg border border-kh-border bg-kh-bg p-3 shadow-popover">
        <OutlineList entries={outline} activeSlug={activeSlug} onNavigate={() => setOpen(false)} />
      </div>}
    </nav>}
    {words !== undefined && <output tabIndex={0} aria-live="off" className="fixed bottom-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-kh-bg px-3 py-2 text-caption text-kh-text-muted opacity-0 shadow-popover hover:opacity-100 focus:opacity-100">
      {selected > 0 && selected + " selected · "}{words} words · {Math.ceil(words / 220)} min read
    </output>}
  </>;
}
