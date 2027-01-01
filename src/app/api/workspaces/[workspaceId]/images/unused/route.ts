import { requestIds } from "@/server/image-input";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/**
 * The caller's own uploads that could be deleted now. Changes nothing; a POST because the ids this browser's drafts
 * mention do not fit into an address, and because a search of every text is not for a link to start.
 */
export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const { workspaceId } = await context.params;
    const { keep } = await requestIds(request, "keep");
    return services.imageStorage.findUnused(caller, workspaceId, keep);
  });
}
