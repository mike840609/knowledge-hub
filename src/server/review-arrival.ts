import type { ReviewArrival } from "@/modules/knowledge/domain/document-review";
import { applicationServices } from "@/server/composition";
import { ShareLinkNotFoundError } from "@/modules/knowledge/domain/document-share-link";

/**
 * Which discussions of their document await its owner, for the page to make room for them in its first frame. Extra to the
 * page, never a reason for it to fail: without an answer the discussions open once the browser has loaded them.
 */
export async function getReviewArrival(documentId: string, thread?: string): Promise<ReviewArrival | undefined> {
  try {
    const services = applicationServices();
    const { caller } = await services.establishTrustedCaller();
    return await services.reviews.arrivalForOwner(caller, documentId, thread);
  } catch (error) {
    // Not the owner's own document: it has no discussions panel either.
    if (!(error instanceof ShareLinkNotFoundError)) console.warn("The discussions of a document were not read with its page.");
    return undefined;
  }
}
