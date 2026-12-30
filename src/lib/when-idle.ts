/** Runs `callback` once the browser has nothing better to do, unless the page is hidden or its connection is offline, slow or metered. */
export function whenIdle(callback: () => void) {
  let idle: number | undefined;
  const timer = window.setTimeout(() => {
    const run = () => {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      if (document.visibilityState === "visible" && navigator.onLine &&
          !connection?.saveData && !connection?.effectiveType?.includes("2g")) callback();
    };
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(run);
    else run();
  }, 200);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}
