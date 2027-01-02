import { requestIds } from "@/server/image-input";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/** Deletes those of the named images that are still unused, for good. Answers which they were. */
export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const { workspaceId } = await context.params;
    const { assetIds, keep } = await requestIds(request, "assetIds", "keep");
    return services.imageStorage.deleteUnused(caller, workspaceId, assetIds, keep);
  });
}
