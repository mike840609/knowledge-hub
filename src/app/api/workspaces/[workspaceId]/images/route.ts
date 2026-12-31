import { readImageUpload } from "@/server/image-upload";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const { workspaceId } = await context.params;
    const params = new URL(request.url).searchParams;
    const documentId = params.get("documentId") ?? undefined;
    const parentId = params.get("parentId") ?? undefined;
    return services.images.upload(caller, { workspaceId, documentId, parentId }, () => readImageUpload(request));
  }, 201);
}
