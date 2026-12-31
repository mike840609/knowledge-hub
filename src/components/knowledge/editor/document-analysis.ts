import { linkSignature } from "./link-signature";
import { MAY_LINK_TO_A_DOCUMENT } from "@/modules/knowledge/domain/document-links";
import type { CanonicalReviewBlock } from "@/modules/knowledge/domain/review-anchor";
import type { OutlineEntry } from "@/shared/markdown/outline";
import type { PreviewSections } from "@/components/search/preview-sections";
import type { imageContext } from "./source-image-context";

type Results = { preview: PreviewSections; review: CanonicalReviewBlock[]; links: string; outline: OutlineEntry[]; imageContext: ReturnType<typeof imageContext> };
export type AnalysisRequest = { id: number; kind: keyof Results; markdown: string };
export type AnalysisResponse = { id: number; result?: Results[keyof Results] };

let worker: Worker | undefined;
let sequence = 0;
const pending = new Map<number, (value?: AnalysisResponse["result"]) => void>();
let idle: ReturnType<typeof setTimeout>;

function stop() {
  worker?.terminate();
  worker = undefined;
  for (const finish of pending.values()) finish();
}

// Only plain values cross the boundary. The editor and selection stay on the
// main thread. An unavailable worker returns undefined for local evaluation.
export function analyze<K extends keyof Results>(kind: K, markdown: string, signal?: AbortSignal): Promise<Results[K] | undefined> {
  if ((kind !== "preview" && kind !== "imageContext" && markdown.length < 12000) || typeof Worker === "undefined" || signal?.aborted) return Promise.resolve(undefined);
  const id = ++sequence;
  clearTimeout(idle);
  return new Promise(resolve => {
    const timeout = setTimeout(stop, 3000);
    const cancel = () => finish();
    function finish(result?: AnalysisResponse["result"]) {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", cancel);
      pending.delete(id);
      if (!pending.size) idle = setTimeout(stop, 60000);
      resolve(result as Results[K] | undefined);
    }
    signal?.addEventListener("abort", cancel);
    pending.set(id, finish);
    try {
      if (!worker) {
        worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<AnalysisResponse>) => pending.get(data.id)?.(data.result);
        worker.onerror = worker.onmessageerror = stop;
      }
      worker.postMessage({ id, kind, markdown } satisfies AnalysisRequest);
    } catch { stop(); }
  });
}

export async function savedLinks(markdown: string, signal: AbortSignal) {
  if (!MAY_LINK_TO_A_DOCUMENT.test(markdown)) return "[]";
  return await analyze("links", markdown, signal) ?? (signal.aborted ? "[]" : linkSignature(markdown));
}
