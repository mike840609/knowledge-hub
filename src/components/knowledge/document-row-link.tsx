"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { whenIdle } from "@/lib/when-idle";
import { fetchDocumentScripts } from "./document-scripts";
import { DESKTOP_NOTE_MEDIA } from "./note-prefetch";

// One media listener for all lists, including the sidebar rendered in a portal.
// Start with automatic prefetch off so hydration cannot enqueue every visible row.
export const ViewportNotePrefetch = createContext(false);

export function NotePrefetchProvider({ children }: { children: ReactNode }) {
  const [viewportPrefetch, setViewportPrefetch] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.(DESKTOP_NOTE_MEDIA);
    if (!media) return;
    const update = () => setViewportPrefetch(!media.matches);
    update();
    media.addEventListener?.("change", update);
    // A prefetched document brings its page's scripts too. Where none is until the pointer rests on its link, they are
    // fetched on their own, once, or the first click would wait for them as well as for the document.
    const cancel = media.matches ? whenIdle(fetchDocumentScripts) : undefined;
    return () => {
      media.removeEventListener?.("change", update);
      cancel?.();
    };
  }, []);
  return <ViewportNotePrefetch.Provider value={viewportPrefetch}>{children}</ViewportNotePrefetch.Provider>;
}

// Desktop hover and keyboard focus share the tree's bounded intent listener.
// A touch screen has no preceding hover, so keep Next's viewport prefetch there.
export function DocumentRowLink(props: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const viewportPrefetch = useContext(ViewportNotePrefetch);
  return <Link {...props} prefetch={viewportPrefetch ? undefined : false} data-note-prefetch="" />;
}
