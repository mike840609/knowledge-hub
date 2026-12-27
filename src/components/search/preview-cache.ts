import type { Preview } from "./preview-window";

async function readPreview(id: string, signal: AbortSignal): Promise<Preview> {
  const response = await fetch(`/api/documents/${encodeURIComponent(id)}/peek?preview`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Preview unavailable");
  const { title, markdown, metadataTitle } = await response.json() as Preview;
  signal.throwIfAborted();
  const preview: Preview = { title, markdown, metadataTitle };
  // A compact table can contain hundreds of cells well below the usual cutoff.
  if (markdown.length >= 12000 || (markdown.includes("|") && /^(?:[^\n]*\n){24}/.test(markdown))) {
    const analysis = await import("@/components/knowledge/editor/document-analysis").catch(() => null);
    Object.assign(preview, await analysis?.analyze("preview", markdown, signal));
  }
  return preview;
}

// One open palette, one in-flight read (foreground or speculative). Moving to
// the row being warmed promotes the same request, including its worker job.
export function createPreviewCache() {
  const entries = new Map<string, Preview>();
  let pending: { id: string; controller: AbortController; promise: Promise<Preview> } | undefined;

  function stopUnless(id: string | null) {
    if (pending && pending.id !== id) {
      pending.controller.abort();
      pending = undefined;
    }
  }

  function read(id: string) {
    if (pending?.id === id) return pending.promise;
    stopUnless(id);
    const hit = entries.get(id);
    if (hit) return Promise.resolve(hit);
    const controller = new AbortController();
    const promise = readPreview(id, controller.signal).then(result => {
      controller.signal.throwIfAborted();
      entries.set(id, result);
      if (entries.size > 12) entries.delete(entries.keys().next().value!);
      return result;
    }).finally(() => {
      if (pending?.controller === controller) pending = undefined;
    });
    pending = { id, controller, promise };
    return promise;
  }

  return {
    get: (id: string) => entries.get(id),
    read, stopUnless,
    reset() {
      stopUnless(null);
      entries.clear();
    },
  };
}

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
