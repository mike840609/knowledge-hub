"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";

/**
 * A component whose code is fetched when it is first drawn, or ahead of that with `preload()`.
 *
 * It takes the place of `next/dynamic`, which waits through Suspense. React keeps a Suspense fallback it has shown
 * for 300 ms, even an empty one, so whatever opened that way took a third of a second the first time however soon its
 * code arrived. Without a fallback of its own it would suspend into the page's, whose skeleton hides the page
 * (edit-mode scan, 2026-12-24).
 */
export function onDemand<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  { waiting = null, failed }: { waiting?: ReactNode; /** Without it, a failure goes to the page's error boundary. */ failed?: ReactNode } = {},
) {
  let arrived: ComponentType<Props> | undefined;
  let fetching: Promise<ComponentType<Props>> | undefined;
  // A refusal is not kept: the next one to ask tries again.
  const read = () => fetching ??= load().then(component => arrived = component).finally(() => { fetching = undefined; });

  function OnDemand(props: Props) {
    const [Shown, setShown] = useState(() => arrived);
    const [failure, setFailure] = useState<{ cause: unknown }>();
    useEffect(() => {
      if (Shown) return;
      let live = true;
      read().then(component => { if (live) setShown(() => component); }, (cause: unknown) => { if (live) setFailure({ cause }); });
      return () => { live = false; };
    }, [Shown]);
    if (Shown) return <Shown {...props} />;
    if (!failure) return waiting;
    if (failed === undefined) throw failure.cause;
    return failed;
  }
  return Object.assign(OnDemand, { preload: () => { if (!arrived) read().catch(() => {}); } });
}
