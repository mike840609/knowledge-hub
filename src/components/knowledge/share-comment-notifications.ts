"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNotificationReads } from "@/components/shell/notification-reads";
import { reviewRequest } from "./review-thread-list";

/**
 * The owner's unread share-comment notices for one document, by discussion. A failed fetch
 * shows no badge and never blocks the panel; a failed mark-read retries once in the
 * background, then leaves the badge until the next open.
 */
export function useShareCommentUnread(documentId: string) {
  const reads = useNotificationReads();
  const [result, setResult] = useState<{ documentId: string; ids: string[] }>();
  useEffect(() => {
    let live = true;
    void reads.ownerThreads().then(threads => {
      if (live) setResult({ documentId, ids: threads.get(documentId) ?? [] });
    }, () => { if (live) setResult(undefined); });
    return () => { live = false; };
  }, [documentId, reads]);
  const refresh = useCallback(() => { window.dispatchEvent(new Event("kh:notification-changed")); }, []);
  /** One discussion's notices with a thread; all of this document's without one. */
  const markRead = useCallback(async (threadId?: string) => {
    const send = () => reviewRequest("/api/review-notifications/mark-read", threadId ? { documentId, threadId } : { documentId });
    try {
      await send();
    } catch {
      try {
        await send();
      } catch {
        return;
      }
    }
    // The shared refresh swaps out its cache before the next fetch settles.
    // Keep other discussions actionable throughout that interval.
    setResult(current => current?.documentId === documentId
      ? { documentId, ids: threadId ? current.ids.filter(id => id !== threadId) : [] }
      : current);
    refresh();
  }, [documentId, refresh]);
  const unread = result?.documentId === documentId ? result.ids : undefined;
  const unreadThreadIds = useMemo(() => new Set(unread), [unread]);
  return { unreadCount: unread?.length ?? 0, unreadThreadIds, refresh, markRead };
}
