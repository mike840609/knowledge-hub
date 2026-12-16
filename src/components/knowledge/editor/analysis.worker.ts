import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";
import { extractOutline } from "@/shared/markdown/outline";
import type { AnalysisRequest, AnalysisResponse } from "./document-analysis";
import { linkSignature } from "./link-signature";

const analyze = { review: projectReviewBlocks, outline: extractOutline, links: linkSignature };

self.onmessage = ({ data: { id, kind, markdown } }: MessageEvent<AnalysisRequest>) => {
  try {
    self.postMessage({ id, result: analyze[kind](markdown) } satisfies AnalysisResponse);
  } catch {
    self.postMessage({ id } satisfies AnalysisResponse);
  }
};
