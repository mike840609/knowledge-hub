import type { HomeNotice } from "@/components/knowledge/home-attention";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";

/** Home's unread queue data: every unread kind, proposals included, because the queue renders their decision controls. */
export type HomeQueueData = { notices: HomeNotice[]; total: number };

/**
 * Unread notices plus the badge-equal total for Home's queue. The total comes from the count query (unbounded),
 * not the list length (capped), so the queue header and the rail badge always agree. A failed read yields
 * none: it never blocks Home.
 */
export async function unreadHomeNotices(
  reviews: Pick<DocumentReviewService, "listUnreadForOwner" | "countUnreadForOwner">,
  caller: CallerContext,
): Promise<HomeQueueData> {
  try {
    const { notifications } = await reviews.listUnreadForOwner(caller);
    const notices = notifications.map(n => ({ ...n, createdAt: n.createdAt.toISOString(), readAt: n.readAt ? n.readAt.toISOString() : null }));
    let total = notices.length;
    try {
      total = (await reviews.countUnreadForOwner(caller)).count;
    } catch {
      // The list length is the honest fallback: it never promises more than was read.
    }
    return { notices, total };
  } catch {
    return { notices: [], total: 0 };
  }
}
