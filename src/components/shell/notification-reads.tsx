"use client";

import { createContext, startTransition, useContext, useEffect, useState, type ReactNode } from "react";
import { reviewRequest } from "@/components/knowledge/review-thread-list";
import type { ShareCommentNotificationView } from "@/modules/knowledge/domain/share-comment-event";

// Share an in-flight read, then reuse a successful answer briefly across page changes.
// Each entry belongs to one mounted shell. Failures are always retryable.
function recent<T>(load: () => Promise<T>) {
  let active: Promise<T> | undefined;
  let until = 0;
  return () => {
    if (active && Date.now() < until) return active;
    until = Infinity;
    active = load().then(value => {
      until = Date.now() + 10_000;
      return value;
    }, error => {
      active = undefined;
      throw error;
    });
    return active;
  };
}

function createReads() {
  return {
    count: recent(async () => (await reviewRequest<{ count: number }>("/api/review-notifications/unread-count")).count),
    // The document badges need only ids. Do not retain excerpts or share links.
    ownerThreads: recent(async () => {
      const { notifications } = await reviewRequest<{ notifications: ShareCommentNotificationView[] }>("/api/review-notifications/unread");
      const threads = new Map<string, string[]>();
      for (const notice of notifications) {
        if (notice.kind !== "OWNER" && notice.kind !== undefined) continue;
        const ids = threads.get(notice.documentId) ?? [];
        ids.push(notice.threadId);
        threads.set(notice.documentId, ids);
      }
      return threads;
    }),
  };
}

const NotificationReadsContext = createContext<ReturnType<typeof createReads> | null>(null);

export function useNotificationReads() {
  const shared = useContext(NotificationReadsContext);
  const [local, setLocal] = useState(createReads);
  useEffect(() => {
    if (shared) return;
    const reset = () => startTransition(() => setLocal(createReads));
    window.addEventListener("kh:notification-changed", reset);
    window.addEventListener("focus", reset);
    return () => {
      window.removeEventListener("kh:notification-changed", reset);
      window.removeEventListener("focus", reset);
    };
  }, [shared]);
  return shared ?? local;
}

export function NotificationReadsProvider({ children }: { children: ReactNode }) {
  const reads = useNotificationReads();
  return <NotificationReadsContext.Provider value={reads}>{children}</NotificationReadsContext.Provider>;
}
