"use client";

import type { UntitledDocument } from "@/lib/untitled-hint";
import { UntitledHint } from "@/components/knowledge/untitled-hint";
import { NEW_DOCUMENT_ID, newDocumentAction } from "@/components/actions/new-document-action";
import { documentPath, workspacePath } from "@/lib/hub-paths";
import { Dialog } from "@base-ui-components/react/dialog";
import { FileText, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { DocumentTopbarContext } from "@/components/shell/document-topbar-context";
import { ResultListSkeleton } from "@/components/knowledge/knowledge-skeletons";
import { documentShortcutKey, useDocumentShortcuts } from "@/components/knowledge/use-document-shortcuts";
import { useActionRunner } from "@/components/actions/action-menu";
import { isSignInExpired, SignInAgain } from "@/components/workspaces/governance-error";
import { ActionIcon } from "@/components/actions/action-icon";
import {
  ROW_PEEK_SHORTCUT,
  actionGroupLabels,
  actionsFor,
  matchActions,
  type Action,
} from "@/components/actions/action-registry";
import { prioritizePaletteActions } from "@/lib/palette-actions";
import { HighlightedSearchText } from "./highlighted-search-text";
import { usePersistedJson, isStringArray } from "../shell/use-persisted-state";
import { requestPeek } from "@/components/knowledge/peek-request";
import { requestMatch, type SearchHitAnchor } from "./search-arrival";
import { onDemand } from "@/lib/on-demand";
import { useIsWide } from "@/components/knowledge/use-is-wide";
import { parseSearchQuery } from "@/modules/knowledge/domain/search-query";
import { plainSearchSnippet } from "@/lib/search-snippet";
import { documentIdInPath, prioritizePaletteHits, recentDocumentIds, toggleFavoriteDocument } from "@/lib/document-shortcuts";
import { buttonClasses } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip } from "@/components/ui/tooltip";
import { isCompositionKey, matchesShortcut, shortcutLabel } from "@/lib/shortcut-keys";
import { isBuffering } from "@/components/knowledge/typing-ahead";
import { OPEN_SEARCH_EVENT } from "./search-nav-item";
import { dialogBackdropClasses, dialogSurfaceClasses } from "@/components/ui/dialog";

const SearchPreview = onDemand(() => import("./search-preview").then(module => module.SearchPreview));

type QuickHit = {
  documentId: string;
  sourceId: string;
  title: string;
  titleRank?: number;
  sourceName: string;
  folderPath?: string;
  /** The synced file's path, where it has no Hub tree folder. */
  sourcePath?: string | null;
  snippet: string;
  snippetClipped?: { start: boolean; end: boolean };
  pageIcon?: string | null;
  untitled?: UntitledDocument;
};

type QuickResponse = { hits: QuickHit[]; tooLong: boolean; timedOut: boolean };

/**
 * One list, two kinds of row. Arrow keys and Enter move over the merged list
 * rather than over the documents alone, because from the reader's side there
 * is no seam: they typed something and the thing they want is on screen.
 */
type PaletteRow = { kind: "action"; action: Action } | { kind: "hit"; hit: QuickHit };

/** Typing pause that ends a burst. The first character skips it. */
const SEARCH_DEBOUNCE_MS = 70;

type ReturnSearch = { query: string; documentId: string; scrollTop: number };

/**
 * `⌘K`.
 *
 * It was already a palette in everything but content — a dialog, a filtered
 * list, arrow keys, `aria-activedescendant` — and searched documents only.
 * What it gained is the registry's actions, which is the honest scope of this
 * product's palette: mostly a way to get somewhere, plus the few things a
 * reader can actually do. It does not invent commands that do not exist.
 */
export function QuickSearch({
  userId,
  workspaceId,
  onOpen,
}: {
  workspaceId: string;
  userId?: string;
  /** The navigation drawer's trigger if opening search dismisses that drawer. */
  onOpen?: () => HTMLElement | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { access, confirmed } = useWorkspaceAuthorization();
  const topbar = useContext(DocumentTopbarContext)?.document;
  const { shortcuts, update: updateShortcuts } = useDocumentShortcuts(workspaceId);
  const enabled = confirmed && access.actions.canSearch;
  const [open, setOpen] = useState(false);
  const [searches, setSearches, restored] = usePersistedJson<string[]>(
    "kh:searches:" + userId + ":" + workspaceId, [], isStringArray,
  );
  const field = useRef<HTMLInputElement>(null);
  const [composing, setComposing] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<QuickHit[]>([]);
  // What was opened lately, listed while nothing is typed; found out from the server (see the effect below).
  const [recents, setRecents] = useState<QuickHit[]>([]);
  // Which list of recent documents has been answered (or failed), so that "still being asked for" is known at
  // the render that opens the palette, not one effect later.
  const [recentsSettledFor, setRecentsSettledFor] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<ReactNode>("");
  const opener = useRef<HTMLElement | null>(null);
  const keyboardScroll = useRef(false);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const resultPane = useRef<HTMLDivElement>(null);
  const previewPane = useRef<HTMLDivElement>(null);
  const matchControls = useRef<HTMLDivElement>(null);
  const selectedMatch = useRef<SearchHitAnchor | undefined>(undefined);
  // The workspace shell survives a document navigation. Remember just one
  // selection here. Never replay the old results or cache a document body.
  const returnTo = useRef<ReturnSearch | null>(null);
  const restoring = useRef<ReturnSearch | null>(null);
  useEffect(() => {
    returnTo.current = restoring.current = null;
  }, [workspaceId, userId, enabled]);
  const openPalette = useCallback(() => {
    const active = document.activeElement;
    opener.current = onOpen?.() ?? (active instanceof HTMLElement ? active : null);
    keyboardScroll.current = false;
    lastPointer.current = null;
    setComposing(false);
    restoring.current = returnTo.current;
    returnTo.current = null;
    setQuery(restoring.current?.query ?? "");
    setLoading(!!restoring.current);
    setActiveIndex(0);
    setOpen(true);
  }, [onOpen]);
  const trimmed = query.trim();
  // The preview still shows the last answer while typing. Scanning its DOM for
  // every intermediate query can block input on a long document.
  const [answeredQuery, setAnsweredQuery] = useState("");
  const terms = useMemo(() => parseSearchQuery(answeredQuery).terms, [answeredQuery]);
  const allHref = workspacePath(workspaceId, `/search${trimmed ? `?q=${encodeURIComponent(trimmed)}` : ""}`);

  const runAction = useActionRunner({
    workspaceId,
    onToggleFavorite: (sourceId, documentId) =>
      updateShortcuts((previous) =>
        toggleFavoriteDocument(previous, documentShortcutKey(sourceId, documentId)),
      ),
  });

  // Document actions apply to the document being read, and only while the
  // topbar state belongs to the route actually on screen.
  const reading = topbar?.pathname === pathname ? topbar.target : undefined;
  const favorites = useMemo(() => new Set(open ? shortcuts.favorites : []), [open, shortcuts.favorites]);
  const actions = useMemo(
    () =>
      open ? actionsFor("palette", {
        workspaceId,
        isPersonalOwner: access.isPersonalOwner,
        can: access.actions,
        confirmed,
        target: reading
          ? {
              ...reading,
              favorite: favorites.has(
                documentShortcutKey(reading.sourceId, reading.documentId),
              ),
            }
          : undefined,
      }) : [],
    [open, workspaceId, access.isPersonalOwner, access.actions, confirmed, reading, favorites],
  );

  const matched = useMemo(() => prioritizePaletteActions(matchActions(actions, trimmed), pathname, trimmed), [actions, trimmed, pathname]);
  // Recent documents come first while nothing is typed: the default row is then the document opened before
  // this one, which is the thing most often wanted from an empty palette. With none, it is what it always was.
  // Of what the server has answered, only the documents asked for last: an answer to an earlier question — one that
  // still named the document being read, when this page had not yet said which it was — is not shown once the
  // question has changed, however long the newer answer takes.
  // The document being read is not a place to go. Its ID is taken from the path when the page has not yet said
  // which document it is: until it does, it would be listed, and then be taken out from under whoever is
  // already moving down the list.
  const readingId = reading?.documentId ?? documentIdInPath(pathname);
  // Read shortcuts once when an answer arrives. A favorites refresh while
  // navigating the list must not move the row under the keyboard selection.
  const ranking = useRef({ recent: shortcuts.recent, favorites, readingId });
  useEffect(() => { ranking.current = { recent: shortcuts.recent, favorites, readingId }; }, [shortcuts.recent, favorites, readingId]);
  const recentIds = useMemo(() => recentDocumentIds(shortcuts, readingId), [shortcuts, readingId]);
  const recentIdsKey = recentIds.join(",");
  const recentRows = useMemo<PaletteRow[]>(
    () => (trimmed ? [] : recents.filter((hit) => recentIds.includes(hit.documentId)).map((hit) => ({ kind: "hit" as const, hit }))),
    [trimmed, recents, recentIds],
  );
  // While a search is in flight the hits on screen answer the previous query: shown, so the list does not
  // blank on every keystroke, but not rows, so Enter can never open a document the current query did not find.
  const queryNeedle = trimmed.toLowerCase();
  const commandRank = useCallback((action: Action) => {
    if (action.label.toLowerCase().replace(/…$/, "") === queryNeedle) return 0;
    return action.keywords.some(keyword => keyword.toLowerCase() === queryNeedle) ? 1 : 2;
  }, [queryNeedle]);
  const commandFirst = !trimmed || matched.some(action => commandRank(action) < 2);
  const rows = useMemo<PaletteRow[]>(() => {
    const ordered = commandFirst && trimmed ? [...matched].sort((a, b) => commandRank(a) - commandRank(b)) : matched;
    const results = trimmed && !loading ? hits.map(hit => ({ kind: "hit" as const, hit })) : [];
    const commands = ordered.map(action => ({ kind: "action" as const, action }));
    const create = !commandFirst && !loading && !message && hits.length === 0 ? newDocumentAction(actions, trimmed) : null;
    return [...recentRows, ...(commandFirst ? [...commands, ...results] : [...results, ...commands]), ...(create ? [{ kind: "action" as const, action: create }] : [])];
  }, [recentRows, matched, hits, loading, message, commandFirst, commandRank, trimmed, actions]);
  // Start on the first row until a saved result is confirmed in the fresh response.
  useEffect(() => { setActiveIndex(0); setReached(false); }, [trimmed, open]);
  // The recent documents arrive above the rows that were already there. Someone who has not moved keeps the
  // first row; someone who has keeps the row they are on, which is now further down.
  const shownRecents = useRef(0);
  const queryStarted = useRef(false);
  useEffect(() => {
    const added = recentRows.length - shownRecents.current;
    shownRecents.current = recentRows.length;
    if (added !== 0) setActiveIndex((index) => (index === 0 ? 0 : Math.max(0, index + added)));
  }, [recentRows.length]);
  useLayoutEffect(() => {
    const saved = restoring.current;
    if (!open || !saved || loading || trimmed !== saved.query) return;
    restoring.current = null;
    const index = rows.findIndex(row => row.kind === "hit" && row.hit.documentId === saved.documentId);
    if (index < 0) return;
    keyboardScroll.current = true;
    setActiveIndex(index);
    const pane = resultPane.current;
    if (pane) {
      pane.scrollTop = saved.scrollTop;
      pane.querySelector(`#quick-row-${index}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [loading, rows, trimmed, open]);

  // Alone in the list, the offer to create a document waits to be moved to: Enter after a typo opens the search page.
  const [reached, setReached] = useState(false);
  const unasked = !reached && rows[0]?.kind === "action" && rows[0].action.id === NEW_DOCUMENT_ID;
  const activeRow = unasked || (loading && !commandFirst) ? undefined : rows[activeIndex];

  // Wide windows split the palette: results on the left, the active document previewed on the right. Narrow
  // ones keep the single list, and never fetch a preview nobody can see. Always split while wide, whether or
  // not anything is previewable yet: a palette that resized itself as results came and went would move both
  // its edges on every keystroke.
  const split = useIsWide();
  // Warm at most the next result after the selected preview has settled.
  const nextRow = rows[activeIndex + 1];
  const [preview, setPreview] = useState<{ id: string | null; hovered: boolean }>({ id: null, hovered: false });
  useEffect(() => {
    if (!activeRow && loading) return;
    const id = activeRow?.kind === "hit" ? activeRow.hit.documentId : null;
    setPreview(previous => previous.id === id ? previous : { id, hovered: false });
  }, [activeRow, loading]);

  function hoverHandlers(select: () => void) {
    return {
      onMouseEnter: () => { if (!keyboardScroll.current) select(); },
      onMouseMove: ({ clientX, clientY }: React.MouseEvent) => {
        // WebKit also fires mousemove when a row scrolls under a stationary pointer.
        if (lastPointer.current?.x === clientX && lastPointer.current.y === clientY) return;
        lastPointer.current = { x: clientX, y: clientY };
        if (!keyboardScroll.current) return;
        keyboardScroll.current = false;
        select();
      },
    };
  }

  function hoverResult(hit: QuickHit, index: number) {
    setActiveIndex(index);
    if (split) setPreview({ id: hit.documentId, hovered: true });
  }

  // Page actions use the palette or explicit controls; typing never invokes them.
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, "Meta+K Control+K")) return;
      event.preventDefault();
      openPalette();
    };
    // The rail's Search row asks by event; this is the one palette.
    const onRequest = () => openPalette();
    window.addEventListener("keydown", onShortcut);
    window.addEventListener(OPEN_SEARCH_EVENT, onRequest);
    return () => {
      window.removeEventListener("keydown", onShortcut);
      window.removeEventListener(OPEN_SEARCH_EVENT, onRequest);
    };
  }, [enabled, openPalette]);

  // The documents to list while nothing is typed. They are asked of the server rather than read back from
  // what the browser remembered: that is only a list of IDs, and a document may have been renamed or
  // archived since. The server checks each and answers with what it is called now.
  const typing = trimmed !== "";
  // The list is still changing: documents are about to be put above the rows that are showing. It says so
  // (`aria-busy`), which is for a screen reader and for a test that would otherwise press a key into the gap.
  const recentsPending = enabled && open && !typing && recentIdsKey !== "" && recentsSettledFor !== recentIdsKey;
  useEffect(() => {
    if (!enabled || !open || typing || !recentIdsKey) {
      setRecents([]);
      setRecentsSettledFor(null);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/recent-documents?ids=${encodeURIComponent(recentIdsKey)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Recent documents unavailable");
        const result = await response.json() as { hits: Omit<QuickHit, "snippet">[] };
        setRecents(result.hits.map((hit) => ({ ...hit, snippet: "" })));
      } catch {
        // A list that could not be had is a list that is not there: the palette is what it was without it.
        if (!controller.signal.aborted) setRecents([]);
      } finally {
        if (!controller.signal.aborted) setRecentsSettledFor(recentIdsKey);
      }
    })();
    return () => controller.abort();
  }, [enabled, open, typing, recentIdsKey, workspaceId]);

  useEffect(() => {
    if (composing) return;
    if (!enabled || !open || !trimmed) {
      queryStarted.current = false;
      setAnsweredQuery("");
      setHits([]);
      setLoading(false);
      setMessage("");
      return;
    }
    // The first character fires at once; only keystrokes after it wait, so a typing burst is one request
    // and a single character is not delayed longer than it has to be. Stale requests are aborted below.
    const wait = queryStarted.current ? SEARCH_DEBOUNCE_MS : 0;
    queryStarted.current = true;
    const controller = new AbortController();
    setLoading(true);
    setMessage("");
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/quick-search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          const failure = await response.json().catch(() => null) as { error?: { code: string } } | null;
          if (controller.signal.aborted) return;
          if (!isSignInExpired(failure?.error ?? null)) throw new Error("Search unavailable");
          setHits([]);
          setMessage(<SignInAgain />);
          return;
        }
        const result = await response.json() as QuickResponse;
        if (controller.signal.aborted) return;
        if (!result.timedOut) window.dispatchEvent(new CustomEvent("kh:quick-search-complete", { detail: workspaceId }));
        setAnsweredQuery(trimmed);
        setHits(prioritizePaletteHits(result.hits, ranking.current));
        setMessage(result.tooLong ? "Use at most 200 characters." : result.timedOut ? "Search timed out. Try a shorter query." : "");
      } catch {
        if (!controller.signal.aborted) {
          setHits([]);
          setMessage("Search is unavailable. Try the full search page.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, wait);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, open, trimmed, workspaceId, composing]);

  const remember = useCallback((value: string) => {
    if (!value || !userId || value.length > 200) return;
    setSearches(list => [value, ...list.filter(item => item !== value)].slice(0, 5));
  }, [userId, setSearches]);
  useEffect(() => {
    const search = (event: Event) => remember((event as CustomEvent<string>).detail.trim());
    window.addEventListener("kh:search-used", search);
    return () => window.removeEventListener("kh:search-used", search);
  }, [remember]);

  const openDocument = (hit: QuickHit, destination: "page" | "tab" | "peek" = "page") => {
    const href = documentPath(workspaceId, hit.sourceId, hit.documentId);
    if (destination === "tab") {
      window.open(href, "_blank", "noopener,noreferrer");
      remember(trimmed);
      return;
    }
    returnTo.current = trimmed ? { query: trimmed, documentId: hit.documentId, scrollTop: resultPane.current?.scrollTop ?? 0 } : null;
    setOpen(false);
    remember(trimmed);
    if (destination === "peek") {
      requestPeek({ documentId: hit.documentId, sourceId: hit.sourceId, opener: opener.current ?? undefined });
      return;
    }
    requestMatch(hit.documentId, terms, split && preview.id === hit.documentId ? selectedMatch.current : undefined);
    router.push(href);
  };
  const openAll = () => {
    setOpen(false);
    remember(trimmed);
    router.push(allHref);
  };
  // Closing first: an action that opens the inspector or navigates should not
  // have to do it behind a dialog that is still on top of the page.
  const choose = (row: PaletteRow) => {
    if (row.kind === "hit") {
      openDocument(row.hit);
      return;
    }
    setOpen(false);
    runAction(row.action);
  };

  function moveTo(index: number) {
    // Scrolling can send mouseenter under a stationary pointer. Let the
    // keyboard keep its selection until the pointer actually moves.
    keyboardScroll.current = true;
    setReached(true);
    setActiveIndex(index);
    resultPane.current?.querySelector(`#quick-row-${index}`)?.scrollIntoView?.({ block: "nearest" });
  }

  function enter(event: ReactKeyboardEvent) {
    event.preventDefault();
    if (event.metaKey || event.ctrlKey || event.altKey) {
      if (activeRow?.kind !== "hit" || loading) return;
      if (matchesShortcut(event.nativeEvent, "Meta+Enter Control+Enter")) openDocument(activeRow.hit, "tab");
      if (matchesShortcut(event.nativeEvent, ROW_PEEK_SHORTCUT)) openDocument(activeRow.hit, "peek");
    } else if (activeRow) choose(activeRow);
    else openAll();
  }

  if (!enabled) return null;

  // A document, whether it was searched for or remembered: what it is called, and where it is (and, for a
  // search, the line that matched).
  const location = (hit: QuickHit) => [hit.sourceName, hit.folderPath ?? hit.sourcePath].filter(Boolean).join(" › ");
  const documentRow = (hit: QuickHit, index: number) => (
    <button type="button" onClick={() => choose({ kind: "hit", hit })} {...hoverHandlers(() => hoverResult(hit, index))} className={`w-full rounded-md px-3 py-2 text-left kh-focus-ring ${index === activeIndex ? "bg-kh-bg-selected" : "hover:bg-kh-bg-hover"}`}>
      <span className="flex min-w-0 items-center gap-2">
        {hit.pageIcon ? <span className="shrink-0 text-body leading-none" aria-hidden="true">{hit.pageIcon}</span> : <FileText size={14} className="shrink-0 text-kh-text-muted" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-body font-medium ${index === activeIndex ? "text-kh-selected-text" : "text-kh-text"}`}><HighlightedSearchText text={hit.title} terms={terms} /><UntitledHint title={hit.title} untitled={hit.untitled} /></span>
          {/* Split, the matched passage has lines of its own; in the narrow list it stays one line, beside the source. */}
          {split ? (
            <>
              <span className="block truncate text-caption text-kh-text-muted">{location(hit)}</span>
              {hit.snippet ? <span className="mt-0.5 line-clamp-2 text-body-sm text-kh-text-muted"><HighlightedSearchText text={plainSearchSnippet(hit.snippet, hit.snippetClipped, terms)} terms={terms} /></span> : null}
            </>
          ) : (
            <span className="block truncate text-caption text-kh-text-muted">{location(hit)}{hit.snippet ? <> · <HighlightedSearchText text={plainSearchSnippet(hit.snippet, hit.snippetClipped, terms)} terms={terms} /></> : null}</span>
          )}
        </span>
      </span>
    </button>
  );

  let rowIndex = -1;
  const groupsShown = new Set<string>();

  return (
    <>
      {/* Where the rail is on screen its Search row is the way in; a narrow window keeps this icon. */}
      <Tooltip label="Search and actions" keys="/">
        <button
          type="button"
          onClick={openPalette}
          aria-label="Quick search"
          aria-keyshortcuts="Meta+K Control+K"
          className={buttonClasses({ variant: "ghost", icon: true, className: "lg:hidden" })}
        >
          <Search className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
      <Dialog.Root open={open} onOpenChange={(next) => {
        setOpen(next);
        if (!next) requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className={dialogBackdropClasses("z-50")} />
          <Dialog.Popup finalFocus={() => !isBuffering()} className={`${dialogSurfaceClasses} top-[min(14vh,120px)] z-[60] flex max-h-[75vh] flex-col overflow-hidden ${split ? "h-[75vh] w-[min(1080px,calc(100vw-48px))]" : "w-[min(640px,calc(100vw-24px))]"}`}>
            <Dialog.Title className="sr-only">Search and actions</Dialog.Title>
            <div className="flex items-center gap-3 border-b border-kh-border px-4">
              <Search className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
              <input
                ref={field}
                autoFocus
                type="search"
                value={query}
                maxLength={200}
                onFocus={event => { if (restoring.current) event.currentTarget.select(); }}
                // Back to the first row in the same update as the text: left to the effect below, an Enter
                // pressed before it ran chose by the old index — past the end of a shorter list, which is
                // "see all results" instead of the row on show.
                onChange={(event) => {
                  restoring.current = null;
                  const next = event.target.value;
                  if (next.trim() !== trimmed) setLoading(Boolean(next.trim()));
                  setQuery(next);
                  setActiveIndex(0);
                }}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onKeyDown={(event) => {
                  if (composing || isCompositionKey(event.nativeEvent)) return;
                  if (event.key === "ArrowDown" && unasked) {
                    event.preventDefault();
                    moveTo(0);
                  } else if (event.key === "ArrowDown" && activeRow) {
                    event.preventDefault();
                    moveTo(Math.min(activeIndex + 1, rows.length - 1));
                  } else if (event.key === "ArrowUp" && activeRow) {
                    event.preventDefault();
                    moveTo(Math.max(activeIndex - 1, 0));
                  } else if (event.key === "Tab" && !event.shiftKey && !loading && activeRow?.kind === "hit") {
                    const pane = previewPane.current?.querySelector<HTMLElement>('[aria-label="Document preview"]');
                    if (pane) {
                      event.preventDefault();
                      pane.focus({ preventScroll: true });
                    }
                  } else if (event.key === "Enter") enter(event);
                }}
                role="combobox"
                aria-label="Search documents and actions"
                aria-autocomplete="list"
                aria-expanded={rows.length > 0}
                aria-controls="quick-search-results"
                aria-activedescendant={activeRow ? `quick-row-${activeIndex}` : undefined}
                placeholder="Search documents, or run an action…"
                className="kh-field h-12 min-w-0 flex-1 bg-transparent text-body text-kh-text outline-none placeholder:text-kh-text-muted [&::-webkit-search-cancel-button]:hidden"
              />
              <Dialog.Close aria-label="Close search" className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex min-h-0 flex-1">
            <div ref={resultPane} className={`min-h-0 overflow-y-auto p-2 ${split ? "w-[400px] shrink-0 border-r border-kh-border" : "flex-1"}`}>
              {!typing && restored && searches.length > 0 && (
                <div role="group" aria-label="Recent searches" className="mb-2 flex flex-wrap gap-1 px-2">
                  {searches.map(value => <div key={value} className="flex max-w-full items-center rounded-md bg-kh-bg-subtle text-caption">
                    <button className="kh-focus-ring max-w-[10rem] truncate px-2 py-1" type="button" onClick={() => {
                      setQuery(value);
                      setActiveIndex(0);
                      setLoading(true);
                      field.current?.focus();
                    }}>{value}</button>
                    <button type="button" className="kh-focus-ring p-1" aria-label={"Remove search: " + value} onClick={() => {
                      setSearches(items => items.filter(item => item !== value));
                      field.current?.focus();
                    }}><X size={14} /></button>
                  </div>)}
                </div>
              )}
              <ul id="quick-search-results" role="listbox" aria-label="Actions and documents" aria-busy={recentsPending} className="space-y-0.5">
                {recentRows.map((row, position) => {
                  if (row.kind !== "hit") return null;
                  rowIndex += 1;
                  const index = rowIndex;
                  return (
                    <Fragment key={`recent-${row.hit.documentId}`}>
                      {position === 0 ? (
                        <li role="presentation" className="px-3 pb-1 pt-2 text-caption font-semibold text-kh-text-muted">Recent</li>
                      ) : null}
                      <li id={`quick-row-${index}`} role="option" aria-selected={index === activeIndex}>
                        {documentRow(row.hit, index)}
                      </li>
                    </Fragment>
                  );
                })}
                {rows.slice(recentRows.length).map((row) => {
                  rowIndex += 1;
                  const index = rowIndex;
                  const selected = activeRow === row;
                  if (row.kind === "hit") {
                    return (
                      <li key={row.hit.documentId} id={`quick-row-${index}`} role="option" aria-selected={selected}>
                        {documentRow(row.hit, index)}
                      </li>
                    );
                  }
                  const { action } = row;
                  const first = !groupsShown.has(action.group);
                  groupsShown.add(action.group);
                  return (
                    <Fragment key={action.id}>
                      {first ? (
                        <li role="presentation" className="px-3 pb-1 pt-2 text-caption font-semibold text-kh-text-muted">
                          {actionGroupLabels[action.group]}
                        </li>
                      ) : null}
                      <li id={`quick-row-${index}`} role="option" aria-selected={selected}>
                        <button
                          type="button"
                          onClick={() => choose(row)}
                          {...hoverHandlers(() => { if (!loading || commandFirst) { setReached(true); setActiveIndex(index); } })}
                          className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left kh-focus-ring ${selected ? "bg-kh-bg-selected" : "hover:bg-kh-bg-hover"}`}
                        >
                          <ActionIcon name={action.icon} />
                          <span className={`min-w-0 flex-1 truncate text-body ${selected ? "text-kh-selected-text" : "text-kh-text"}`}>
                            {action.label}
                          </span>
                          {action.shortcut ? <Kbd className="shrink-0">{shortcutLabel(action.shortcut)}</Kbd> : null}
                        </button>
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
              {loading && hits.length === 0 ? <ResultListSkeleton /> : null}
              {loading && hits.length > 0 ? (
                <>
                  <p role="status" className="sr-only">Searching</p>
                  {/* The previous query's answer, until this one's arrives: inert, so neither pointer nor Tab reaches it. */}
                  <ul inert aria-hidden="true" data-stale-results className="space-y-0.5 opacity-50">
                    {hits.map((hit) => (
                      // The same lines and width as a live row (its icon's space kept), so the list keeps its
                      // height while the next answer is awaited.
                      <li key={hit.documentId} className="flex gap-2 rounded-md px-3 py-2">
                        <span className="w-[14px] shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body font-medium text-kh-text">{hit.title}</span>
                          <span className="block truncate text-caption text-kh-text-muted">{location(hit)}</span>
                          {split && hit.snippet ? <span data-stale-snippet className="mt-0.5 line-clamp-2 text-body-sm text-kh-text-muted">{plainSearchSnippet(hit.snippet, hit.snippetClipped, terms)}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {!loading && message ? <p role="status" className="px-3 py-3 text-body text-kh-text-muted">{message}</p> : null}
              {!loading && !message && trimmed && rows.length === 0 ? <p role="status" className="px-3 py-3 text-body text-kh-text-muted">Nothing matches that.</p> : null}
              {/* Said even when actions matched: otherwise a query that hits an
                  action but no document looks like a search that never ran. */}
              {!loading && !message && trimmed && hits.length === 0 && rows.length > 0 ? <p role="status" className="px-3 py-2 text-body-sm text-kh-text-muted">No matching documents.</p> : null}
            </div>
            {split ? (
              <div ref={previewPane} className="min-w-0 flex-1" onKeyDown={event => {
                if (event.target !== previewPane.current?.firstElementChild || composing || isCompositionKey(event.nativeEvent)) return;
                if (event.key === "Tab" && event.shiftKey) {
                  event.preventDefault();
                  field.current?.focus();
                } else if (event.key === "Enter" && activeRow?.kind === "hit" && !loading) enter(event);
              }}>
                <SearchPreview
                  matchControls={matchControls}
                  selectedMatch={selectedMatch}
                  documentId={preview.id}
                  summary={(trimmed ? hits : recents).find(hit => hit.documentId === preview.id)}
                  hovered={preview.hovered}
                  immediate={!!trimmed && activeIndex === 0 && !preview.hovered}
                  adjacentId={!loading && trimmed && activeRow?.kind === "hit" && activeRow.hit.documentId === preview.id &&
                    nextRow?.kind === "hit" ? nextRow.hit.documentId : undefined}
                  terms={terms}
                  onLeave={() => setOpen(false)}
                />
              </div>
            ) : null}
            </div>
            {/* Only with a query: without one this is the "Open full search"
                row again. ↵ is shown only when Enter would really do this,
                which is when there is no row for it to choose instead. */}
            {trimmed ? (
              <button type="button" onClick={openAll} className="flex shrink-0 items-center justify-between gap-3 border-t border-kh-border px-5 py-3 text-left text-body-sm text-kh-text-muted hover:bg-kh-bg-hover hover:text-kh-text kh-focus-ring">
                <span className="min-w-0 truncate">Search all documents for “{trimmed}”</span>
                {activeRow ? null : <span aria-hidden="true">↵</span>}
              </button>
            ) : null}
            {/* Reserve room for the match buttons and keep the hints centered as the preview changes. */}
            <div className="hidden shrink-0 items-center gap-3 border-t border-kh-border px-4 py-2 text-caption text-kh-text-muted sm:flex lg:grid lg:min-h-10 lg:grid-cols-[1fr_auto_1fr] lg:py-1">
              <span className="flex items-center gap-1.5">
                <Kbd>↑</Kbd><Kbd>↓</Kbd><span className="mr-2">navigate</span>
                <Kbd>↵</Kbd><span className="mr-2">open</span>
                <Kbd>esc</Kbd><span>close</span>
              </span>
              {split && activeRow?.kind === "hit" ? (
                <span className="flex items-center gap-1.5">
                  <Kbd>Tab</Kbd><span className="mr-2">preview</span>
                  <Kbd>⌥ ↵</Kbd><span className="mr-2">side peek</span>
                  <Kbd>⌘ ↵</Kbd><span>new tab</span>
                </span>
              ) : null}
              <div ref={matchControls} className={loading ? "hidden" : "col-start-3 flex items-center justify-end gap-1"} />
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
