"use client";

import { useSearchParams } from "next/navigation";
import { navigateListRows } from "@/lib/list-row-navigation";
import { isCompositionKey } from "@/lib/shortcut-keys";
import { workspacePath } from "@/lib/hub-paths";
import { onDemand } from "@/lib/on-demand";
import { whenIdle } from "@/lib/when-idle";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CheckCheck, MessageSquareText, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { useInboxUnread } from "@/components/shell/use-inbox-unread";
import { Illustration } from "@/components/knowledge/illustration";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { filterInboxDiscussions, mergeInboxDiscussions, sortInboxDiscussions, type InboxDiscussionView, type InboxKindFilter, type InboxPage, type InboxStatusFilter } from "@/modules/knowledge/domain/inbox-discussion";
import type { ShareCommentNotificationView } from "@/modules/knowledge/domain/share-comment-event";
import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";
import { InboxDiscussionRow } from "./inbox-discussion-row";
import { InboxFilters } from "./inbox-filters";
import { InboxProposals } from "./inbox-proposals";
import { InboxSharedWithYou } from "./inbox-shared-with-you";
import { NotificationListSkeleton } from "./knowledge-skeletons";
import { canDecideProposal } from "./notification-href";
import { reviewRequest, ReviewRequestError } from "./review-request";

/** Only a wide window has a pane to show a discussion in, and the reader comes with it. Without it the list goes on working. */
const InboxDiscussion = onDemand(() => import("./inbox-discussion").then(module => module.InboxDiscussion), {
  waiting: <p role="status" className="px-6 py-4 text-body-sm text-kh-text-muted">Loading…</p>,
  failed: <p role="alert" className="px-6 py-4 text-body-sm">Could not load the discussion. Reload the page to try again.</p>,
});

type Filters = { kind: InboxKindFilter; status: InboxStatusFilter; unread: boolean };
type Cursor = InboxPage["nextCursor"];

/**
 * The box, not the window, decides: a 25rem list column (22rem of rows and its gutters) beside a document
 * pane of 48rem, the width at which its discussions sit beside the article (`--review-rail`) rather than in
 * a drawer over it — and a rem more, for a classic scrollbar the pane's stable gutter keeps (17px on Windows).
 */
const SPLIT_MIN_PX = 75 * 16;
const ABOUT = "Every discussion on your shared documents, in discussions you follow, and where someone mentioned you. Opening one marks it read; resolving it is a separate action.";

const DEFAULT_FILTERS: Filters = { kind: "all", status: "all", unread: false };

/** The URL is the view's state: defaults are omitted so the default view stays a clean address. */
function writeLocation(filters: Filters, item: string | null) {
  const url = new URL(window.location.href);
  const set = (key: string, value: string | null) => {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  };
  set("kind", filters.kind === "all" ? null : filters.kind);
  set("status", filters.status === "all" ? null : filters.status);
  set("unread", filters.unread ? "1" : null);
  set("item", item);
  window.history.replaceState(window.history.state, "", url);
}

function initialView(query: Pick<URLSearchParams, "get">): { item: string | null; filters: Filters } {
  const kind = query.get("kind");
  const status = query.get("status");
  return {
    item: query.get("item"),
    filters: {
      kind: kind === "owner" || kind === "follow" || kind === "mention" ? kind : "all",
      status: status === "open" || status === "resolved" ? status : "all",
      unread: query.get("unread") === "1",
    },
  };
}

function inboxUrl(filters: Filters, options: { cursor?: Cursor; threadId?: string } = {}): string {
  const query = new URLSearchParams();
  if (filters.kind !== "all") query.set("kind", filters.kind);
  if (filters.status !== "all") query.set("status", filters.status);
  if (filters.unread) query.set("unread", "1");
  if (options.threadId) query.set("threadId", options.threadId);
  if (options.cursor) {
    query.set("beforeLatestAt", options.cursor.latestAt);
    query.set("beforeThreadId", options.cursor.threadId);
  }
  const search = query.toString();
  return "/api/review-notifications/inbox" + (search ? `?${search}` : "");
}

async function lookupDiscussion(threadId: string, filters: Filters): Promise<InboxDiscussionView | null> {
  const result = await reviewRequest<InboxPage>(inboxUrl(filters, { threadId }));
  return withDates(result.discussions).find(discussion => discussion.threadId === threadId) ?? null;
}

/** JSON carries the page's dates as ISO strings; the index sorts and merges on `Date`s. */
const asDate = (value: Date) => value instanceof Date ? value : new Date(value as unknown as string);
const withDates = (items: readonly InboxDiscussionView[]): InboxDiscussionView[] =>
  items.map(item => ({ ...item, latestAt: asDate(item.latestAt), latest: { ...item.latest, createdAt: asDate(item.latest.createdAt) } }));

function useSplit() {
  const ref = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(false);
  // Before the first paint, so a wide window never shows the single column first.
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    setSplit(box.getBoundingClientRect().width >= SPLIT_MIN_PX);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setSplit(entry.contentRect.width >= SPLIT_MIN_PX));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return { ref, split };
}

const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

export function InboxActivityView({ workspaceId }: { workspaceId: string }) {
  // Render the bookmarked filters on the server too. React does not repair mismatched
  // className and aria-pressed attributes when hydrating a different client selection.
  const query = useSearchParams();
  const [initial] = useState(() => initialView(query));
  const [kind, setKind] = useState<InboxKindFilter>(initial.filters.kind);
  const [status, setStatus] = useState<InboxStatusFilter>(initial.filters.status);
  const [unread, setUnread] = useState(initial.filters.unread);
  const [discussions, setDiscussions] = useState<InboxDiscussionView[]>([]);
  const [shared, setShared] = useState<ShareCommentNotificationView[]>([]);
  const [proposals, setProposals] = useState<ShareCommentNotificationView[]>([]);
  const [next, setNext] = useState<Cursor>(null);
  // Read once, from the URL; the URL follows the view from here on, never the other way round.
  const [selectedId, setSelectedId] = useState<string | null>(initial.item);
  // A selected discussion that is not on the loaded page, fetched for its own pane.
  const [selectedFallback, setSelectedFallback] = useState<InboxDiscussionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A failed first page does not describe the new filter. Keep this separate
  // from errors on a row, which leave the loaded list usable.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const { ref, split } = useSplit();
  // A discussion the address names waits for the pane while it is looked up. Any other is opened later, by a click.
  const named = selectedId !== null;
  useEffect(() => !split ? undefined : named ? InboxDiscussion.preload() : whenIdle(InboxDiscussion.preload), [split, named]);
  // The rail badge is the only number; the page asks it only to disable `Mark all read`.
  const badge = useInboxUnread();

  const filters: Filters = { kind, status, unread };
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const discussionsRef = useRef(discussions);
  discussionsRef.current = discussions;
  const selectedFallbackRef = useRef(selectedFallback);
  selectedFallbackRef.current = selectedFallback;
  // A deep link is looked up; once a row on the page is selected this is false again.
  const fromLookup = useRef(initial.item !== null);
  const marking = useRef(new Set<string>());
  const busyCount = useRef(0);
  // Bumped by a filter change or Refresh: an older page that started under the previous view is not merged.
  const generation = useRef(0);
  // A refused proposal decision re-reads the list beside its message; the reload must not erase it.
  const preserveError = useRef(false);

  const beginBusy = () => { busyCount.current += 1; setBusy(true); };
  const endBusy = () => { busyCount.current = Math.max(0, busyCount.current - 1); if (busyCount.current === 0) setBusy(false); };

  // One row is always sanctioned to stay: the selected one, which the reader is still looking at.
  // Every other row must match the active filter after a selection or a write, so a row that no
  // longer matches leaves without waiting for a Refresh.
  const applyFilter = useCallback((rows: InboxDiscussionView[], keepId: string | null) => {
    const filtered = filterInboxDiscussions(rows, filtersRef.current);
    const kept = keepId ? rows.find(row => row.threadId === keepId) : undefined;
    return sortInboxDiscussions(kept && !filtered.some(row => row.threadId === kept.threadId) ? [...filtered, kept] : filtered);
  }, []);

  const clearSelection = useCallback(() => {
    selectedIdRef.current = null;
    fromLookup.current = false;
    setSelectedId(null);
    setSelectedFallback(null);
    writeLocation(filtersRef.current, null);
  }, []);

  const reconcile = useCallback(async (items: InboxDiscussionView[], current: Filters, live: () => boolean) => {
    const id = selectedIdRef.current;
    if (!id) { setSelectedFallback(null); return; }
    if (items.some(discussion => discussion.threadId === id)) {
      fromLookup.current = false;
      setSelectedFallback(null);
      return;
    }
    // A page selection the filters exclude is dropped; a deep link is asked again under them.
    if (!fromLookup.current) { clearSelection(); return; }
    try {
      const found = await lookupDiscussion(id, current);
      if (!live()) return;
      if (found) setSelectedFallback(found);
      else clearSelection();
    } catch (cause) {
      if (!live()) return;
      setError(failure(cause, "Could not load the selected discussion."));
      clearSelection();
    }
  }, [clearSelection]);

  // The first page follows the filters; a filter change resets the cursor by starting here again.
  useEffect(() => {
    let live = true;
    const current: Filters = { kind, status, unread };
    setLoading(true);
    setLoadError(null);
    if (!preserveError.current) setError(null);
    preserveError.current = false;
    void (async () => {
      try {
        const result = await reviewRequest<InboxPage>(inboxUrl(current));
        if (!live) return;
        const first = withDates(result.discussions);
        setDiscussions(first);
        setShared(result.shared);
        setProposals((result.proposals ?? []).filter(item => item.readAt === null || canDecideProposal(item)));
        setNext(result.nextCursor);
        await reconcile(first, current, () => live);
      } catch (cause) {
        if (live) setLoadError(cause instanceof ReviewRequestError && cause.status === 503
          ? "Discussions are temporarily unavailable."
          : failure(cause, "Could not load discussions."));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [kind, status, unread, reload, reconcile]);

  const applyFilters = (change: Partial<Filters>) => {
    const current = filtersRef.current;
    const nextFilters: Filters = { ...current, ...change };
    if (nextFilters.kind !== current.kind || nextFilters.status !== current.status || nextFilters.unread !== current.unread) {
      generation.current += 1;
    }
    filtersRef.current = nextFilters;
    setKind(nextFilters.kind);
    setStatus(nextFilters.status);
    setUnread(nextFilters.unread);
    // Keep the selection in the URL until the first page says whether it still belongs.
    writeLocation(nextFilters, selectedIdRef.current);
  };

  const refresh = () => { generation.current += 1; setReload(value => value + 1); };

  const markThread = useCallback(async (discussion: InboxDiscussionView) => {
    if (discussion.unreadCount === 0 || marking.current.has(discussion.threadId)) return;
    marking.current.add(discussion.threadId);
    beginBusy();
    setError(null);
    try {
      await reviewRequest("/api/review-notifications/inbox", { action: "mark-thread-read", threadId: discussion.threadId });
      // The mark may settle the row out of the active filter; only the selected row stays.
      setDiscussions(previous => applyFilter(
        previous.map(item => item.threadId === discussion.threadId ? { ...item, unreadCount: 0 } : item),
        selectedIdRef.current,
      ));
      setSelectedFallback(previous => previous && previous.threadId === discussion.threadId ? { ...previous, unreadCount: 0 } : previous);
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      // A failed mark leaves the row unread, and choosing it again asks again.
      setError(failure(cause, "Could not mark the discussion as read."));
    } finally {
      marking.current.delete(discussion.threadId);
      endBusy();
    }
  }, [applyFilter]);

  const select = (discussion: InboxDiscussionView) => {
    selectedIdRef.current = discussion.threadId;
    fromLookup.current = false;
    setSelectedId(discussion.threadId);
    setSelectedFallback(null);
    // The previous selection stops being the exception: a row it no longer matches leaves now.
    setDiscussions(previous => applyFilter(previous, discussion.threadId));
    writeLocation(filtersRef.current, discussion.threadId);
    if (discussion.unreadCount > 0) void markThread(discussion);
  };

  // A write in the pane settles the row it is about: the one discussion is read unfiltered, replaced
  // in place (and in the fallback) and the list re-sorted, so the selected row stays even when the
  // write makes it stop matching the active filter; a sibling row the write settles out of the filter
  // leaves. The owner's and a mention's view of one thread merge to one row.
  // An owner thread the server no longer returns has been hidden or retracted with its last visible
  // comment: the row goes, and with it the pane if that row was open. A followed or mentioned thread
  // may instead have lost its link, so its row stays and the pane's placeholder answers.
  const refreshOne = useCallback(async (threadId: string) => {
    try {
      const result = await reviewRequest<InboxPage>(inboxUrl(DEFAULT_FILTERS, { threadId }));
      const found = withDates(result.discussions).find(discussion => discussion.threadId === threadId);
      if (found) {
        setDiscussions(previous => applyFilter(
          previous.map(item => item.threadId === threadId ? found : item),
          selectedIdRef.current,
        ));
        setSelectedFallback(previous => previous && previous.threadId === threadId ? found : previous);
        window.dispatchEvent(new Event("kh:notification-changed"));
        return;
      }
      const known = discussionsRef.current.find(item => item.threadId === threadId)
        ?? (selectedFallbackRef.current?.threadId === threadId ? selectedFallbackRef.current : undefined);
      if (!known || known.kind !== "OWNER") return;
      setDiscussions(previous => previous.filter(item => item.threadId !== threadId));
      if (selectedIdRef.current === threadId) clearSelection();
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch {
      // The write succeeded; a failed read of its row leaves the row as it was.
    }
  }, [applyFilter, clearSelection]);

  const loadOlder = async () => {
    if (!next || moreLoading) return;
    const started = generation.current;
    setMoreLoading(true);
    setError(null);
    try {
      const result = await reviewRequest<InboxPage>(inboxUrl(filtersRef.current, { cursor: next }));
      // The view moved on while this page was in flight: it belongs to a list that no longer exists.
      if (generation.current !== started) return;
      // A thread can reach the first page through a mention and the older page through its owner:
      // merge by thread (the owner's view wins) before sorting the whole list again.
      setDiscussions(previous => sortInboxDiscussions(mergeInboxDiscussions([...previous, ...withDates(result.discussions)])));
      setNext(result.nextCursor);
    } catch (cause) {
      if (generation.current === started) setError(failure(cause, "Could not load older discussions."));
    } finally {
      setMoreLoading(false);
    }
  };

  const markAll = async () => {
    if (busy || badge === 0) return;
    beginBusy();
    setError(null);
    try {
      await reviewRequest("/api/review-notifications/inbox", { action: "mark-all-read" });
      // Under Unread every row the mark settles stops matching the filter; the selected row stays as
      // the reader's place.
      setDiscussions(previous => applyFilter(
        previous.map(item => ({ ...item, unreadCount: 0 })),
        selectedIdRef.current,
      ));
      setSelectedFallback(previous => previous ? { ...previous, unreadCount: 0 } : previous);
      setShared([]);
      // A pending owner request stays actionable after it is read; every other notice is history.
      setProposals(previous => previous.filter(canDecideProposal));
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      setError(failure(cause, "Could not mark discussions as read."));
    } finally {
      endBusy();
    }
  };

  const markShared = async (entry: ShareCommentNotificationView) => {
    if (busy) return;
    beginBusy();
    setError(null);
    try {
      await reviewRequest("/api/review-notifications/inbox", { action: "mark-read", eventId: entry.id });
      setShared(previous => previous.filter(item => item.id !== entry.id));
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      setError(failure(cause, "Could not mark the share as read."));
    } finally {
      endBusy();
    }
  };

  // The owner decides a proposal from its notice. The entry keeps the decision in place until the
  // next read, so the reader sees the result; a refusal re-reads the list beside the server's message.
  const decide = async (entry: ShareCommentNotificationView, decision: "approve" | "decline") => {
    if (busy) return;
    beginBusy();
    setError(null);
    try {
      await governanceRequest(`/api/share-links/${entry.shareLinkId}/proposals/${entry.proposalId}/${decision}`, "POST");
      setProposals(previous => previous.map(item => item.id === entry.id
        ? { ...item, proposalStatus: decision === "approve" ? "APPROVED" : "DECLINED", readAt: item.readAt ?? new Date() }
        : item));
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      setError(governanceFailure(cause).message);
      preserveError.current = true;
      refresh();
    } finally {
      endBusy();
    }
  };

  const markProposal = async (entry: ShareCommentNotificationView) => {
    if (busy) return;
    beginBusy();
    setError(null);
    try {
      await reviewRequest("/api/review-notifications/inbox", { action: "mark-read", eventId: entry.id });
      // A pending owner request stays until it is decided; a notice is history once read.
      setProposals(previous => previous.flatMap(item => item.id !== entry.id
        ? [item]
        : canDecideProposal(item) ? [{ ...item, readAt: new Date() }] : []));
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      setError(failure(cause, "Could not mark the proposal as read."));
    } finally {
      endBusy();
    }
  };

  // A plain list moves only focus. In a split pane the same keys open a
  // discussion, starting from the focused link even if Tab reached it first.
  const step = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!split) return navigateListRows(event);
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || isCompositionKey(event.nativeEvent)) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const focused = (event.target as HTMLElement).closest<HTMLElement>("[data-inbox-entry]");
    if (!focused && event.target !== event.currentTarget) return;
    const id = focused?.dataset.inboxEntry ?? selectedId;
    const at = discussions.findIndex(discussion => discussion.threadId === id);
    const last = discussions.length - 1;
    const index = event.key === "End" ? last : event.key === "Home" || at < 0 ? 0
      : event.key === "ArrowDown" ? Math.min(last, at + 1) : Math.max(0, at - 1);
    const target = discussions[index];
    if (!target) return;
    event.preventDefault();
    if (target.threadId !== selectedId) select(target);
    event.currentTarget.querySelectorAll<HTMLElement>("[data-inbox-entry]")[index]?.focus();
  };

  const selectedDiscussion = discussions.find(discussion => discussion.threadId === selectedId)
    ?? (selectedFallback && selectedFallback.threadId === selectedId ? selectedFallback : undefined);
  // In the split layout, opening a discussion marks it read, whether a row was chosen or a deep link opened
  // it in the pane; the narrow list has no pane and marks nothing. `markThread` guards the id, so the select
  // path and this effect never post twice for one thread.
  useEffect(() => {
    if (split && selectedDiscussion && selectedDiscussion.unreadCount > 0) void markThread(selectedDiscussion);
  }, [split, selectedDiscussion, markThread]);
  const selected = split ? selectedDiscussion : undefined;
  const defaultView = kind === "all" && status === "all" && !unread;
  const filtered = kind !== "all" || status !== "all" || unread;
  const unreadOnly = unread && kind === "all" && status === "all";
  const empty = unreadOnly
    ? { title: "No unread discussions.", detail: "Clear the Unread filter to see everything." }
    : filtered
      ? { title: "No discussions match these filters.", detail: null }
      : { title: "No discussions yet.", detail: "Comments on your shared documents, replies in discussions you follow, and mentions will appear here." };

  const header = <PageHeader location="My Space" locationHref={workspacePath(workspaceId, "/home")} title="Inbox" actions={
    <div className="flex items-center gap-1 sm:gap-2">
      <Button variant="ghost" icon aria-label="Refresh discussions" onClick={refresh} disabled={loading || busy}><RefreshCw size={16} /></Button>
      <Button variant="ghost" className="max-sm:px-1.5" onClick={() => void markAll()} disabled={busy || badge === 0}><CheckCheck className="hidden sm:block" size={16} aria-hidden="true" />Mark all read</Button>
    </div>
  } />;
  const errorLine = error && <p role="alert" className="text-body-sm text-kh-danger">{error}</p>;
  // An empty-state action disappears on use. Return keyboard focus to
  // the filter whose results are about to replace it.
  const focusKind = (value: InboxKindFilter) => {
    ref.current?.querySelector<HTMLButtonElement>(`[data-inbox-kind="${value}"]`)?.focus();
  };
  const message = loadError ? (
    <div className="kh-reading-column space-y-3 py-6">
      <p role="alert" className="text-body text-kh-danger">{loadError}</p>
      <Button variant="secondary" onClick={() => { focusKind(kind); refresh(); }}>Retry</Button>
    </div>
  ) : !loading && !discussions.length ? (
    <EmptyState
      icon={MessageSquareText}
      illustration={filtered ? undefined : <Illustration kind="discussions" />}
      title={empty.title}
      description={empty.detail}
      action={filtered && !unreadOnly ? <Button variant="secondary" onClick={() => { focusKind("all"); applyFilters(DEFAULT_FILTERS); }}>Clear filters</Button> : undefined}
    />
  ) : null;
  // When there is nothing to select, use the empty pane for the one way forward.
  const inPane = split && !selected && Boolean(message);
  const list = <>
    <InboxFilters kind={kind} status={status} unread={unread} sticky={split}
      onKindChange={value => applyFilters({ kind: value })}
      onStatusChange={value => applyFilters({ status: value })}
      onUnreadChange={value => applyFilters({ unread: value })} />
    {!loadError && <InboxProposals proposals={proposals} busy={busy} onDecide={(entry, decision) => void decide(entry, decision)} onMarkRead={entry => void markProposal(entry)} />}
    {!loadError && defaultView && <InboxSharedWithYou workspaceId={workspaceId} shared={shared} busy={busy} onMarkRead={entry => void markShared(entry)} />}
    {loading ? <NotificationListSkeleton /> : message ? (inPane ? null : message) : <ul aria-label="Inbox discussions" className="divide-y divide-kh-border" onKeyDown={step}>
      {discussions.map(discussion => <InboxDiscussionRow
        key={discussion.threadId}
        discussion={discussion}
        selected={selected?.threadId === discussion.threadId}
        split={split}
        busy={busy}
        onSelect={select}
        onMarkRead={item => void markThread(item)}
      />)}
    </ul>}
    {next && !loading && !loadError && <div className="flex justify-center">
      <Button variant="secondary" disabled={moreLoading} onClick={() => void loadOlder()}>{moreLoading ? "Loading…" : "Load older discussions"}</Button>
    </div>}
  </>;

  // The wrapper is measured; it is the same box in both layouts.
  return <div ref={ref} className="w-full">{!split ? <div className="kh-page space-y-5 pb-6">
    {header}
    {errorLine}
    {list}
  </div>
  // Both columns are the window's height and scroll on their own; each opens on a 48px line, as the rail,
  // the explorer and a document do, so the Inbox's header and the document's title share one top edge.
  : <div className="grid h-dvh w-full grid-cols-[25rem_minmax(0,1fr)]">
    <div className="flex min-h-0 flex-col border-r border-kh-border">
      <div className="space-y-2 px-6">{header}{errorLine}</div>
      <div className="kh-scroll-hover min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-6">{list}</div>
    </div>
    <div className="min-h-0 min-w-0">
      {selected ? <InboxDiscussion key={selected.threadId} entry={selected} onChanged={refreshOne} />
        : inPane ? <div className="flex h-full flex-col overflow-y-auto px-6"><div className="my-auto">{message}</div></div>
        : loading ? <p role="status" className="px-6 py-4 text-body-sm text-kh-text-muted">Loading…</p>
        : <div className="flex h-full flex-col items-center justify-center px-6 text-center text-kh-text-muted">
          <MessageSquareText size={20} className="mb-2" aria-hidden="true" />
          <p className="text-body font-medium">Select a discussion</p>
          <p className="mt-1 max-w-measure text-body-sm">{ABOUT}</p>
        </div>}
    </div>
  </div>}</div>;
}
