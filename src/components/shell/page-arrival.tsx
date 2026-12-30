"use client";

import { startTransition, Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * A page that has a loading screen, shown the moment it is here.
 *
 * React keeps a loading screen it has shown for 300 ms when the page's arrival is what ends it, however soon that is.
 * It does not when a transition ends it. So this screen, once drawn, asks for the page in one: React waits until all
 * of the page is here, and puts it in the screen's place at once.
 *
 * The page's file hands this over before it reads anything; what it reads goes into `children`. The router puts what
 * arrives first in place in a transition of its own, and anything later only after the hold this is there to avoid.
 */
export function PageArrival({ loading, children }: { loading: ReactNode; children: ReactNode }) {
  // The server's HTML has the route's own loading screen, and is taken over as it stands.
  const fromServer = useSyncExternalStore(unchanging, () => false, () => true);
  const [waits, setWaits] = useState(!fromServer);
  if (!waits) return children;
  return (
    <Suspense fallback={<LoadingScreen onDrawn={() => startTransition(() => setWaits(false))}>{loading}</LoadingScreen>}>
      {children}
      <PageDrawn onDrawn={() => setWaits(true)} />
    </Suspense>
  );
}

function LoadingScreen({ onDrawn, children }: { onDrawn: () => void; children: ReactNode }) {
  useEffect(onDrawn, []);
  return children;
}

/** React has shown the page itself before the transition could: it stays where it was drawn, with what was typed in it. */
function PageDrawn({ onDrawn }: { onDrawn: () => void }) {
  useLayoutEffect(onDrawn, []);
  return null;
}

const unchanging = () => () => {};

/** Draws nothing, and waits as every client component of a page does for all of the page's scripts (`ScriptsFirst`). */
export function PageScripts() {
  return null;
}
