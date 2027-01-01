import { imageResponse } from "@/server/image-response";
import { workspaceHttp } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/** A thumbnail of one of the caller's own uploads. Documents show images through `/api/assets/:id`. */
export async function GET(_request: Request, context: { params: Promise<{ workspaceId: string; assetId: string }> }) {
  return workspaceHttp(async (services, caller) => {
    const { workspaceId, assetId } = await context.params;
    return imageResponse(await services.imageLibrary.thumbnail(caller, workspaceId, assetId));
  });
}
