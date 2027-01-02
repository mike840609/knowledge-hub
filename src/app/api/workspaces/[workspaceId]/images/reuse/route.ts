import { imageDestination, requestIds } from "@/server/image-input";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/** Addresses at which the document or folder can hold the caller's earlier uploads. */
export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const { workspaceId } = await context.params;
    const { assetIds } = await requestIds(request, "assetIds");
    return services.imageLibrary.reuse(caller, imageDestination(request, workspaceId), assetIds);
  });
}
