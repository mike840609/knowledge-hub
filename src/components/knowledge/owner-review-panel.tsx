"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCheck, MessageSquarePlus, RefreshCw, X } from "lucide-react";
import { awaitingOwner, type OwnerReviewThreadView, type ReviewArrival } from "@/modules/knowledge/domain/document-review";
import { readerDocumentPath } from "./editor/editor-location";
import { ownerDiscussionUrl } from "@/lib/hub-paths";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { readStored, removeStored, writeStored } from "@/components/shell/use-persisted-state";
import { asKnownNow, dismissedKey, learnAwaiting, opensOnArrival, parseDismissed } from "./review-auto-open";
import { useShareCommentUnread } from "./share-comment-notifications";
import { reviewEntryOffered, useReviewEntry } from "./review-entry";
import { drawnReviewThreads, useReviewDraftHighlight, useReviewHighlights } from "./review-highlights";
import { CommentShortcutTip, ReviewComposer, ReviewSelectionBubble, useReviewSelection } from "./review-composer";
import { COMMENT_SHORTCUT, useCommentShortcut } from "./review-shortcut";
import { ReviewPanelShell } from "./review-panel-shell";
import { ReviewBlockComment } from "./review-block-comment";
import { ReviewPassageMarkers } from "./review-passage-markers";
import { reviewRailInline, useReviewRailOpen } from "./review-rail-mode";
import { InlineReviewContext, type CaptureReviewAnchor, type PreparedReviewComment } from "./inline-review-context";
import { COMMENT_HINT, createReviewRangeResolver, focusReviewAnchor, revealReviewAnchor, selectionAnchorInBlock } from "./review-selection";
import { reviewRequest } from "./review-request";
import { ReviewFilterMenu, ReviewNextButtons, ReviewThreadList, reviewDraftKey, reviewShows, type ReviewFilter, type ReviewShow } from "./review-thread-list";

/** The owner is never mentioned on their own document (`normalizeMentions`), so Mentions me is not offered. */
const OWNER_SHOWS: readonly ReviewShow[] = ["ANYONE", "MINE"];

/**
 * The owner's discussions, beside the article they are about (`children`).
 *
 * As on a shared page: reading first, a mark on each passage that has a discussion, and — once
 * opened — a card level with its passage. Where the document pane has room the cards are a rail in
 * the outline's place; where it has not, a drawer (docs/superpowers/specs/2026-10-12-owner-comments-rail-design.md).
 * The owner replies, resolves and hides, and starts a discussion as a reader of a link does: by
 * selecting a passage (docs/superpowers/specs/2026-10-13-review-anchors-and-owner-threads-design.md).
 */
export function OwnerReviewPanel({ documentId, markdown, revisionId, readOnly = false, contentPending = false, sourceView = false, prepareComment, commentAvailable = false, thread, onChanged, documentPath, arrival, children }: { /** What the page read of the discussions before they load, so their rail is there from its first frame; absent, it opens once they have loaded. */ arrival?: ReviewArrival; /** The document's own page, where it is not this page (the Inbox): what a copied link to a discussion opens. */ documentPath?: string; /** A discussion to open on arrival in place of `?thread=`, with its passage scrolled into view. The Inbox passes it, and marks the entry read itself. */ thread?: string; /** Called after a successful write and this panel's own reload with the discussion that changed, so a host list can settle that row. */ onChanged?: (threadId: string) => void; prepareComment?: (capture: CaptureReviewAnchor) => PreparedReviewComment; commentAvailable?: boolean; /** The Markdown source view has no rendered passages to anchor a discussion to. */ sourceView?: boolean; documentId: string; revisionId: string; markdown: string; readOnly?: boolean; contentPending?: boolean; children: ReactNode }) {
  const [result, setResult] = useState<{ threads: OwnerReviewThreadView[]; writesEnabled: boolean; revisionId: string; callerUserId: string }>();
  const [error, setError] = useState<string>();
  const [activeThreadId, setActiveThreadId] = useState<string>();
  // The list starts on what is still open: settled discussions would otherwise crowd the ones
  // that want an answer away from their passages. With nothing open it says every comment is
  // resolved and offers them (Show resolved), so an empty list never reads as no discussion at all.
  const [filter, setFilter] = useState<ReviewFilter>("OPEN");
  const [show, setShow] = useState<ReviewShow>("ANYONE");
  // The way in is the document header's (`review-entry.tsx`), not a row of this panel's.
  const shared = useReviewEntry();
  const publish = shared?.publish;
  const entryRef = shared?.buttonRef;
  const readingRef = useRef<HTMLDivElement>(null);
  // Every way the rail opens and closes holds the reader's place.
  const { open, inline, change: setOpen, holdAt } = useReviewRailOpen(readingRef, () => !!arrival && opensOnArrival(asKnownNow(arrival), parseDismissed(readStored("local", dismissedKey(documentId)))));
  const revisionChanged = !!result && result.revisionId !== revisionId;
  const located = revisionChanged || contentPending ? undefined : result?.threads;
  // A resolved passage is not marked under Open, unless it is the one being looked at (2026-11-26).
  const drawn = useMemo(() => drawnReviewThreads(located, filter, activeThreadId), [located, filter, activeThreadId]);
  useReviewHighlights(markdown, drawn, activeThreadId);
  const selection = useReviewSelection(readingRef, markdown, prepareComment ? documentId : `${documentId}:${revisionId}`, !!prepareComment);
  const [prepared, setPrepared] = useState<PreparedReviewComment>();
  const [commentRevision, setCommentRevision] = useState<string>();
  const [savingDocument, setSavingDocument] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const toast = useToast();
  const requestVersion = useRef(0);
  const returnPassage = useRef<(() => void) | null>(null);
  // The drawer's CTA closes the drawer to free the text; focus follows it back to the article, not the entry button.
  const focusArticleAfterClose = useRef(false);
  const canRequest = !!prepareComment && !!result?.writesEnabled && !readOnly && !revisionChanged && commentAvailable;
  const canRequestSelection = canRequest && selection.ready && !selection.chosen;
  const savePrepared = useCallback(async (comment: PreparedReviewComment, version: number) => {
    setSavingDocument(true); setSaveError(undefined);
    try {
      const revision = await comment.save();
      if (requestVersion.current === version) setCommentRevision(revision);
    } catch (failure) {
      if (requestVersion.current === version) setSaveError(failure instanceof Error ? failure.message : "Could not save the document. Your comment is kept here.");
    } finally {
      if (requestVersion.current === version) setSavingDocument(false);
    }
  }, []);
  useEffect(() => () => { requestVersion.current++; }, [documentId]);
  useReviewDraftHighlight(readingRef, prepared ? selection.chosen : null, prepared?.markdown ?? markdown);
  const canComment = !!result?.writesEnabled && !readOnly && !revisionChanged && !contentPending;
  const base = `/api/documents/${documentId}/review-threads`;
  const { unreadCount, unreadThreadIds, markRead } = useShareCommentUnread(documentId);
  // Updating is a read *again*: the first read renders nothing extra while the document is still settling in.
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);
  const load = useCallback(async () => { if (loaded.current) setRefreshing(true); try { setResult(await reviewRequest(base)); loaded.current = true; setError(undefined); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load comments."); } finally { setRefreshing(false); } }, [base]);
  useEffect(() => { if (contentPending && !prepareComment) selection.clear(); }, [contentPending, prepareComment, selection.clear]);
  // The source view has no rendered passages for a card to sit beside; its opening stays remembered
  // for the return to the rendered editor.
  const shownOpen = !sourceView && open;
  // Looking at a discussion marks its notices read; opening the panel marks nothing (spec 2026-10-22).
  // The Inbox marks the entry it opened on; any other discussion looked at here is marked as on the reader.
  useEffect(() => { if (shownOpen && activeThreadId && activeThreadId !== thread && unreadThreadIds.has(activeThreadId)) void markRead(activeThreadId); }, [thread, shownOpen, activeThreadId, unreadThreadIds, markRead]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setActiveThreadId(undefined); }, [documentId, revisionId]);
  useEffect(() => { if (revisionChanged && !contentPending) void load(); }, [revisionChanged, contentPending, load]);
  // Open on arrival, once, where a discussion awaits the owner that they have not closed the rail
  // on (`review-auto-open.ts`) — and only as a rail: a drawer would cover what they came to read.
  // It sets the state and nothing else, so it takes neither the focus nor the scroll position.
  // The page's own read decides it before the first paint (`arrival`); where there is none, the loaded discussions do.
  const waiting = useRef(arrival ? asKnownNow(arrival).awaiting : []);
  const arrived = useRef(false);
  useEffect(() => {
    if (!result) return;
    waiting.current = awaitingOwner(result.threads, result.callerUserId);
    if (arrived.current) return;
    arrived.current = true;
    // A `?thread=` deep link (e.g. from the home discussions list) selects its
    // discussion and opens the rail; an unknown id is ignored, never an error.
    const deep = thread ?? new URLSearchParams(window.location.search).get("thread");
    const found = deep ? result.threads.find(item => item.id === deep) : undefined;
    // A deep link to a settled discussion must not land on a list that hides it.
    if (found?.status === "RESOLVED") setFilter("ALL");
    if (found) setShow(current => reviewShows(found, current) ? current : "ANYONE");
    const asRail = reviewRailInline();
    // From the Inbox only as a rail: a drawer would cover the list the reader is working through.
    if (found) { setActiveThreadId(found.id); if (asRail ? !arrival?.asked : !thread) setOpen(true); }
    const anchor = thread && result.revisionId === revisionId && found?.currentAnchor.match !== "OUTDATED" ? found?.currentAnchor.anchor : undefined;
    // After the rail has opened and the column has narrowed to make room for it; without focus, which
    // stays in the Inbox's list.
    if (anchor) requestAnimationFrame(() => requestAnimationFrame(() => {
      const root = readingRef.current?.querySelector<HTMLElement>("[data-review-document]");
      if (root) revealReviewAnchor(root, markdown, anchor, "auto");
    }));
    if (!arrival && asRail && opensOnArrival({ awaiting: waiting.current, asked: false }, parseDismissed(readStored("local", dismissedKey(documentId))))) setOpen(true);
  }, [result, arrival, documentId, thread, markdown, revisionId]);
  // Back and Forward bring the page's answer again, so what the discussions said since is remembered with it. As they load, and
  // not as the page answers anew: that answer is the newer of the two.
  useEffect(() => { if (arrival && result) learnAwaiting(arrival, awaitingOwner(result.threads, result.callerUserId)); }, [result]);
  useEffect(() => {
    const activate = (event: Event) => setActiveThreadId((event as CustomEvent<string>).detail);
    document.addEventListener("review-focus-thread", activate);
    return () => document.removeEventListener("review-focus-thread", activate);
  }, []);
  // A comment being started moves between the rail and the drawer with its panel. Its words go with the passage they
  // are about: posted or given up, they are not there for the next one, nor on the next visit.
  const draftKey = result?.callerUserId ? reviewDraftKey("new", documentId, result.callerUserId) : undefined;
  useEffect(() => { if (draftKey && !selection.chosen) removeStored("session", draftKey); }, [selection.chosen, draftKey]);
  // The owner's own opening and closing. Closing is remembered as the discussions it was closed on,
  // so the rail stays shut on those and opens again for one that arrives later.
  const changeOpen = useCallback((next: boolean) => {
    setOpen(next);
    if (next) removeStored("local", dismissedKey(documentId));
    else writeStored("local", dismissedKey(documentId), JSON.stringify(waiting.current));
    if (!next) {
      requestVersion.current++;
      selection.clear(); setPrepared(undefined); setCommentRevision(undefined); setSaveError(undefined); setSavingDocument(false);
      setActiveThreadId(undefined);
      if (reviewRailInline()) {
        if (returnPassage.current) { const restore = returnPassage.current; returnPassage.current = null; requestAnimationFrame(restore); }
        else entryRef?.current?.focus({ preventScroll: true });
      }
    }
  }, [documentId, entryRef, selection.clear]);
  const count = result?.threads.length ?? 0;
  const toggle = useCallback(() => changeOpen(!open), [changeOpen, open]);
  const awaiting = result?.threads.filter(thread => thread.status === "OPEN").length ?? 0;
  const canStartDiscussion = !!result?.writesEnabled && !readOnly;
  const canStartComment = !!prepareComment && !readOnly;
  useEffect(() => {
    // The header keeps the button and its badges in place while the source hides the panel.
    publish?.(reviewEntryOffered({ canStartComment, canStartDiscussion, count, open, unread: unreadCount })
      ? { count, awaiting, unread: unreadCount, open, toggle }
      : null);
  }, [publish, canStartComment, canStartDiscussion, count, awaiting, unreadCount, open, toggle]);
  useEffect(() => () => publish?.(null), [publish]);
  const requestComment = useCallback((capture: CaptureReviewAnchor) => {
    if (!canRequest || !prepareComment) return;
    try {
      const comment = prepareComment(capture);
      const version = ++requestVersion.current;
      setPrepared(comment); setCommentRevision(undefined); setSaveError(undefined);
      selection.choose(comment.anchor); changeOpen(true);
      void savePrepared(comment, version);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not select this passage."); }
  }, [canRequest, prepareComment, selection.choose, changeOpen, savePrepared]);
  const canRequestBlock = canRequest && !selection.chosen;
  const needsPaths = count > 0 || open || !!selection.chosen;
  const reviewContext = useMemo(() => prepareComment ? { needsPaths, available: canRequestSelection, blockAvailable: canRequestBlock, request: requestComment } : null, [prepareComment, needsPaths, canRequestSelection, canRequestBlock, requestComment]);
  const cancelComment = () => {
    const anchor = selection.chosen;
    const snapshot = prepared?.markdown ?? markdown;
    const restore = () => {
      const root = readingRef.current?.querySelector<HTMLElement>("[data-review-document]");
      if (root && anchor) {
        if (createReviewRangeResolver(root, snapshot)(anchor)) focusReviewAnchor(root, snapshot, anchor);
        else root.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true });
      }
    };
    requestVersion.current++;
    selection.clear(); setPrepared(undefined); setCommentRevision(undefined); setSaveError(undefined); setSavingDocument(false);
    if (!inline) { returnPassage.current = restore; changeOpen(false); }
    else requestAnimationFrame(restore);
  };
  // ⌘⌥M / Ctrl+Alt+M comments on the selection, as the bubble's Comment does. In the editor the
  // editor's own toolbar takes the key (`selection-toolbar.ts`), as it takes its Comment button.
  const commentOnSelection = useCallback(() => { selection.capture(); changeOpen(true); }, [selection.capture, changeOpen]);
  useCommentShortcut(readingRef, canComment && !prepareComment, commentOnSelection);
  // A discussion's link reopens it on the document's page (`?thread=`), for the owner; anyone else it is passed to gets what the page gives them.
  const linkTo = useCallback((threadId: string) => {
    const page = new URL(documentPath ?? readerDocumentPath(readingRef.current), window.location.origin);
    return ownerDiscussionUrl(page, threadId);
  }, [documentPath]);
  // The owner mentions through one of the document's live links, which the `@` list loads when it first opens.
  const mentionScope = readOnly ? undefined : { documentId };
  const composer = selection.chosen && <ReviewComposer key={draftKey} anchor={selection.chosen} draftKey={draftKey} onCancel={cancelComment} cancelOnEscape={!!prepared} mentionScope={mentionScope}
    pending={savingDocument} saveError={saveError}
    onRetrySave={prepared ? () => { void savePrepared(prepared, ++requestVersion.current); } : undefined}
    onSubmit={async (body, idempotencyKey, mentions, mentionLinkId) => {
      const revision = prepared ? commentRevision : revisionId;
      if (!revision || savingDocument || saveError) throw new Error("Wait for the document to finish saving before commenting.");
      const created = await reviewRequest<{ id: string }>(base, { expectedRevisionId: revision, anchor: selection.chosen, body, idempotencyKey, ...(mentions.length ? { mentions, mentionLinkId } : {}) });
      selection.clear(); setPrepared(undefined); setCommentRevision(undefined);
      setFilter(current => current === "RESOLVED" ? "OPEN" : current); setActiveThreadId(created.id); await load(); onChanged?.(created.id);
    }} />;
  // Beside its passage where the discussions are a rail; at the top of the drawer, which covers the passage, where they are not.
  const draft = composer && inline && (!revisionChanged || !!prepared) ? { anchor: selection.chosen!, composer } : undefined;
  const refresh = <Tooltip label="Refresh comments"><Button type="button" variant="ghost" icon aria-label="Refresh comments" disabled={refreshing} onClick={() => void load()}><RefreshCw className={`size-4 ${refreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /></Button></Tooltip>;
  return <InlineReviewContext.Provider value={reviewContext}>
    {!shownOpen && error && <p role="alert" className="pb-3 text-body-sm">{error}</p>}
    {/* `data-review-awaiting` is for the root layout's pre-paint script, which opens the rail before React is here; "asked" is no id, so none was closed. */}
    <div className="kh-review-document" suppressHydrationWarning data-review-awaiting={arrival ? arrival.asked ? "asked" : arrival.awaiting.join(" ") : undefined} data-review-marked={arrival?.marked ? "" : undefined} data-review-ready={result || error ? "" : undefined} data-review-open={shownOpen ? "" : undefined} data-review-inline={inline ? "" : undefined}>
      <div ref={readingRef} className="kh-review-reading">
        {children}
        {/* The editor owns the selection toolbar, including its optional Comment action. */}
        {canComment && !prepareComment && <ReviewSelectionBubble place={selection.place} ready={selection.ready} hint={selection.hint} onComment={commentOnSelection} />}
        {canComment && <ReviewBlockComment readingRef={readingRef} markdown={markdown} chosen={selection.chosen} onChoose={(anchor, element) => {
          holdAt(element);
          // What is selected inside this paragraph is the comment's passage; without a selection
          // there the button still comments on the paragraph, up to the server's quote limit.
          // The whole paragraph lights up only when the comment is about the whole paragraph.
          const resolve = (current: string) => {
            const root = readingRef.current?.querySelector<HTMLElement>("[data-review-document]");
            return (root && selectionAnchorInBlock(root, current, anchor, window.getSelection())) ?? anchor;
          };
          if (prepareComment) {
            let useBlock = true;
            requestComment(current => {
              const resolved = resolve(current);
              useBlock = resolved === anchor;
              return resolved;
            });
            return useBlock;
          }
          const resolved = resolve(markdown);
          selection.choose(resolved);
          changeOpen(true);
          return resolved === anchor;
        }} />}
        <ReviewPassageMarkers readingRef={readingRef} markdown={markdown} threads={drawn} />
      </div>
      <aside id="owner-document-discussions" className="kh-review-panel" aria-label="Document comments" onKeyDown={event => { if (!event.defaultPrevented && event.key === "Escape" && reviewRailInline()) { if (selection.chosen) cancelComment(); else changeOpen(false); } }}>
        <ReviewPanelShell open={shownOpen} inline={inline} onOpenChange={changeOpen} returnFocus={() => {
          if (focusArticleAfterClose.current) {
            focusArticleAfterClose.current = false;
            readingRef.current?.querySelector<HTMLElement>("[data-review-document]")?.focus({ preventScroll: true });
            return;
          }
          if (returnPassage.current) { const restore = returnPassage.current; returnPassage.current = null; restore(); } else entryRef?.current?.focus({ preventScroll: true });
        }}><div>
          <div className="kh-review-toolbar">
            {/* One row: what this is and which of it is listed, then what acts on it. As a drawer the
                drawer names itself and closes itself, so the name and the cross are the rail's alone.
                A cross, not a panel glyph: Details, just above, is the panel glyph. */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1"><h2 className="kh-review-rail-only text-body font-medium">Comments</h2>{count > 0 && <ReviewFilterMenu value={filter} onChange={setFilter} show={show} shows={OWNER_SHOWS} onShowChange={setShow} />}</div>
              <div className="flex shrink-0 items-center gap-1">{unreadCount > 0 && <Tooltip label="Mark all read"><Button type="button" variant="ghost" icon aria-label="Mark all read" onClick={() => void markRead()}><CheckCheck className="size-4" aria-hidden="true" /></Button></Tooltip>}{refresh}<span className="kh-review-rail-only"><Tooltip label="Close comments"><Button type="button" variant="ghost" icon aria-label="Close comments" onClick={() => changeOpen(false)}><X className="size-4" aria-hidden="true" /></Button></Tooltip></span></div>
            </div>
            {result && result.threads.length > 0 && <ReviewNextButtons threads={result.threads} activeThreadId={activeThreadId} onActivate={setActiveThreadId} filter={filter} onFilterChange={setFilter} unreadThreadIds={unreadThreadIds} show={show} onShowChange={setShow} />}
            {error && <p role="alert" className="mt-3 text-body-sm">{error}</p>}
            {refreshing && result && <p role="status" className="mt-3 text-caption text-kh-text-muted">Updating…</p>}
            {selection.refusal && <p role="status" className="mt-3 text-body-sm">{selection.refusal}</p>}
            {revisionChanged && !prepared && <p role="status" className="mt-3 text-body-sm">Document changed. Refresh this page before selecting or locating a passage.</p>}
            {canComment && !selection.chosen && (count > 0 || selection.ready || !inline) && <div className="mt-3"><CommentShortcutTip inline={inline}><Button type="button" variant="soft" aria-keyshortcuts={inline ? COMMENT_SHORTCUT : undefined} onPointerDown={event => event.preventDefault()} onClick={() => { if (!inline) { focusArticleAfterClose.current = true; changeOpen(false); return; } if (prepareComment) requestComment(() => selection.capture()); else selection.capture(); }} ><MessageSquarePlus className="size-4" aria-hidden="true" />{inline ? "Comment on selected text" : "Close comments and select text"}</Button></CommentShortcutTip>{inline && !selection.ready && <p className="mt-1 text-caption text-kh-text-muted">{COMMENT_HINT}</p>}</div>}
          </div>
          {composer && !draft && <div className="mt-3">{composer}</div>}
          {result && <div className="mt-3"><ReviewThreadList draftUserId={result.callerUserId} linkTo={linkTo} draft={draft} filter={filter} onFilterChange={setFilter} show={show} onShowChange={setShow} railMarkdown={prepared?.markdown ?? (revisionChanged || contentPending ? undefined : markdown)} activeThreadId={activeThreadId} onActivate={setActiveThreadId} unreadThreadIds={unreadThreadIds}
            focusAnchor={revisionChanged || contentPending ? undefined : anchor => { const root = document.querySelector<HTMLElement>("[data-review-document]"); if (root) focusReviewAnchor(root, markdown, anchor); }}
            threads={result.threads} writesEnabled={result.writesEnabled && !readOnly} canResolve={!readOnly}
            emptyHint={canStartDiscussion ? "Select text or use a block’s comment action to start a discussion." : undefined}
            mentionScope={mentionScope} reply={async (threadId, body, idempotencyKey, mentions, mentionLinkId) => { await reviewRequest(`${base}/${threadId}/replies`, { body, idempotencyKey, ...(mentions.length ? { mentions, mentionLinkId } : {}) }); if (unreadThreadIds.has(threadId)) void markRead(threadId); await load(); onChanged?.(threadId); }}
            author={{
              edit: async (threadId, commentId, body) => { await reviewRequest(`${base}/${threadId}/comments/${commentId}/body`, { body }); await load(); onChanged?.(threadId); },
              remove: async (threadId, commentId) => { await reviewRequest(`${base}/${threadId}/comments/${commentId}/deletion`, {}); await load(); onChanged?.(threadId); },
            }}
            moderate={async (threadId, action, value, commentId) => { const path = commentId ? `${base}/${threadId}/comments/${commentId}/visibility` : `${base}/${threadId}/${action}`; await reviewRequest(path, action === "resolution" ? { status: value } : { visibility: value }); await load(); onChanged?.(threadId);
              // The list starts on Open, so a resolved card is gone at once: say so, and offer it back.
              if (action === "resolution" && value === "RESOLVED") toast({ message: "Comment resolved.", undo: {
                run: async () => { await reviewRequest(path, { status: "OPEN" }); await load(); setActiveThreadId(threadId); onChanged?.(threadId); return "Comment reopened."; },
                failureMessage: "Could not reopen the comment. Find it under Resolved.",
              } }); }} /></div>}
        </div></ReviewPanelShell>
      </aside>
    </div>
  </InlineReviewContext.Provider>;
}
