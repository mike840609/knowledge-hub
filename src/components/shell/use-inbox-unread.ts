"use client";

import { startTransition, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useNotificationReads } from "./notification-reads";

/** Recheck on navigation, focus and notification changes. Keep the last count on failure. */
export function useInboxUnread(): number {
  const pathname = usePathname();
  const [count, setCount] = useState(0);
  const reads = useNotificationReads();

  useEffect(() => {
    let live = true;
    void reads.count().then(value => {
      if (live) startTransition(() => setCount(value));
    }, () => {});
    return () => { live = false; };
  }, [pathname, reads]);

  return count;
}
