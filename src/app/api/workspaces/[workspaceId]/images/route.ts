import { imageDestination } from "@/server/image-input";
import { readImageUpload } from "@/server/image-upload";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/** The caller's own earlier uploads, for the image library. */
export async function GET(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { workspaceId } = await context.params;
    return services.imageLibrary.list(caller, workspaceId, new URL(request.url).searchParams.get("after") ?? undefined);
  });
}

export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const { workspaceId } = await context.params;
    return services.images.upload(caller, imageDestination(request, workspaceId), () => readImageUpload(request));
  }, 201);
}
