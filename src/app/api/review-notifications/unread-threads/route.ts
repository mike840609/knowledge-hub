// The unread badges of a document page: ids only, so opening a document does not load every unread notice.
export const dynamic = "force-dynamic";
import { reviewHttp } from "@/server/review-http";
export async function GET(request: Request) {
  return reviewHttp(request, async (service, caller) => service.listUnreadThreadsForOwner(caller));
}
