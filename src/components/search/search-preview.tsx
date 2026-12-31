"use client";

import { createPreviewCache } from "./preview-cache";
import { plainSearchSnippet } from "@/lib/search-snippet";
import { HighlightedSearchText } from "./highlighted-search-text";
import { FileText } from "lucide-react";
import { memo, useEffect, useRef, useState, type ComponentType, type MouseEvent } from "react";
import type { MarkdownRenderer as MarkdownRendererType } from "@/components/knowledge/markdown-renderer";
import type { MatchNavigation } from "./preview-matches";
import { PreviewWindow } from "./preview-window";
export { termRanges } from "./search-ranges";
import { Skeleton } from "@/components/ui/skeleton";
import { contentOwnsTitle } from "@/lib/authored-title";
import { whenIdle } from "@/lib/when-idle";

type Summary = {
  documentId: string;
  title: string;
  snippet: string;
  snippetClipped?: { start: boolean; end: boolean };
};
type Renderer = ComponentType<Parameters<typeof MarkdownRendererType>[0]>;

/** Arrow keys held down pass over rows faster than this; only the row that is stopped on is fetched. */
const PREVIEW_DELAY_MS = 120;
// Coalesce rows crossed in one fast mouse movement without the keyboard delay.
const HOVER_DELAY_MS = 24;
// A snippet flattens headings and code. Only paint it if the full layout
// is still pending after a short grace period. Never delay the read itself.
const SNIPPET_DELAY_MS = 100;
/** A link that leaves for another app (mail, phone) rather than another page. */
const OTHER_APP = /^(?!https?:)[a-z][a-z0-9+.-]*:/i;

/**
 * The ⌘K palette's right column: the active result's document, read through the same peek route the side
 * peek uses (so the same read authorization), with the query's terms marked and the first one scrolled to.
 * Both the loading snippet and the read-only preview use marks independent of CSS Custom Highlights.
 *
 * The palette is on every workspace page, the reader's renderer (Markdown, highlighter, diagrams) is not:
 * it is imported when a preview is first mounted, so it stays out of every page's first load.
 */
export function SearchPreview({ documentId, summary, hovered = false, immediate = false, adjacentId, terms, onLeave, ...navigation }: MatchNavigation & {
  documentId: string | null;
  summary?: Summary;
  hovered?: boolean;
  immediate?: boolean;
  adjacentId?: string;
  terms: readonly string[];
  onLeave: () => void;
}) {
  const [cache] = useState(createPreviewCache);
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [Renderer, setRenderer] = useState<Renderer | null>(null);
  // A chunk that cannot load (a page older than the latest deploy) would otherwise leave the pane loading.
  const [rendererFailed, setRendererFailed] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void import("@/components/knowledge/markdown-renderer").then((module) => {
      // Palette state changes often. Reparse Markdown only when the text changes.
      if (live) setRenderer(() => memo(module.MarkdownRenderer));
    }).catch(() => {
      if (live) setRendererFailed(true);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const reset = () => {
      cache.reset();
      setFailed(null);
      setVersion(v => v + 1);
    };
    const saves = typeof BroadcastChannel === "function" ? new BroadcastChannel("kh:document-saved") : null;
    if (saves) saves.onmessage = reset;
    window.addEventListener("kh:workspace-mutation", reset);
    return () => {
      window.removeEventListener("kh:workspace-mutation", reset);
      saves?.close();
      cache.reset();
    };
  }, [cache]);

  const preview = documentId ? cache.get(documentId) : undefined;
  const delay = immediate ? 0 : hovered ? HOVER_DELAY_MS : PREVIEW_DELAY_MS;
  useEffect(() => {
    cache.stopUnless(documentId);
    setFailed(null);
    if (!documentId || preview) return;
    let active = true;
    const start = () => {
      void cache.read(documentId).then(
        () => { if (active) setVersion(v => v + 1); },
        () => { if (active) setFailed(documentId); },
      );
    };
    const timer = delay ? window.setTimeout(start, delay) : undefined;
    if (!delay) start();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cache, documentId, delay, version, preview]);

  useEffect(() => {
    if (!preview || !adjacentId || cache.get(adjacentId)) return;
    return whenIdle(() => { void cache.read(adjacentId).catch(() => {}); });
  }, [cache, preview, adjacentId]);

  // An in-page anchor scrolls the preview. A link opened elsewhere — a new tab, a modified click, another
  // app — leaves everything as it is. Any other link navigates, and the palette closes first rather than
  // staying on top of the page it leads to.
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as Element).closest?.("a[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      event.preventDefault();
      const id = decodeURIComponentSafe(href.slice(1));
      [...(bodyRef.current?.querySelectorAll("[id]") ?? [])].find((element) => element.id === id)?.scrollIntoView?.({ block: "start" });
      return;
    }
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (anchor.getAttribute("target") === "_blank" || OTHER_APP.test(href)) return;
    onLeave();
  };

  return (
    <div
      ref={bodyRef}
      aria-label="Document preview"
      role="region"
      tabIndex={0}
      onClickCapture={onClickCapture}
      className="kh-focus-ring h-full overflow-y-auto px-6 py-5 ring-inset"
    >
      {documentId && (failed === documentId || rendererFailed) ? (
        <p className="text-body text-kh-text-muted">This document cannot be previewed.</p>
      ) : documentId && preview && Renderer ? (
        <>
          {/* A title inside another page (`page-title`); a document's own opening H1 is drawn by the prose instead. */}
          {contentOwnsTitle(preview) ? null : <h2 data-preview-title className="mb-4 text-page-title font-semibold text-kh-text">{preview.title}</h2>}
          <PreviewWindow key={JSON.stringify([documentId, terms])} pane={bodyRef} {...navigation} preview={preview} terms={terms} Renderer={Renderer} />
        </>
      ) : (
        <PreviewPlaceholder documentId={documentId} summary={summary} terms={terms} delay={delay} />
      )}
    </div>
  );
}

function PreviewPlaceholder({ documentId, summary, terms, delay }: {
  documentId: string | null;
  summary?: Summary;
  terms: readonly string[];
  delay: number;
}) {
  // When the pane was empty, leave it visually unchanged until the first
  // result is ready. On a switch, remove the old document immediately.
  const [startedEmpty] = useState(!documentId);
  if (!documentId) return <EmptyPreview />;
  return (
    <PendingPreview
      key={documentId}
      keepEmpty={startedEmpty}
      summary={summary?.documentId === documentId ? summary : undefined}
      terms={terms}
      delay={delay}
    />
  );
}

function EmptyPreview() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-body text-kh-text-muted">
      <FileText size={20} aria-hidden="true" />
      <p>Select a document to preview</p>
    </div>
  );
}

function PendingPreview({ keepEmpty, summary, terms, delay }: {
  keepEmpty: boolean;
  summary?: Summary;
  terms: readonly string[];
  delay: number;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), delay + SNIPPET_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [delay]);

  if (!slow && keepEmpty) return (
    <div aria-busy="true" className="h-full">
      <p role="status" className="sr-only">Loading preview</p>
      <div aria-hidden="true" className="h-full"><EmptyPreview /></div>
    </div>
  );

  return (
    <div aria-busy="true" className="h-full">
      <p role="status" className="sr-only">Loading preview</p>
      {summary && (
        <h2 className="mb-4 text-page-title font-semibold text-kh-text">
          <HighlightedSearchText text={summary.title} terms={terms} />
        </h2>
      )}
      {slow && (summary?.snippet ? (
        <p className="break-words text-body leading-relaxed text-kh-text">
          <HighlightedSearchText text={plainSearchSnippet(summary.snippet, summary.snippetClipped, terms)} terms={terms} />
        </p>
      ) : (
        <div aria-hidden="true" className="space-y-3">
          {!summary && <Skeleton className="h-6 w-2/3" />}
          <Skeleton className="h-4 w-5/6" />
          {!summary && <Skeleton className="h-4 w-full" />}
        </div>
      ))}
    </div>
  );
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
