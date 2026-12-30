"use client";

import { createContext, startTransition, useContext, useEffect, useState, type ReactNode } from "react";
import { reviewRequest } from "@/components/knowledge/review-request";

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
    // One id for each unread comment, so a discussion with two is there twice.
    ownerThreads: recent(async () => {
      const { threads } = await reviewRequest<{ threads: Array<{ documentId: string; threadId: string }> }>("/api/review-notifications/unread-threads");
      const byDocument = new Map<string, string[]>();
      for (const { documentId, threadId } of threads) {
        const ids = byDocument.get(documentId) ?? [];
        ids.push(threadId);
        byDocument.set(documentId, ids);
      }
      return byDocument;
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
