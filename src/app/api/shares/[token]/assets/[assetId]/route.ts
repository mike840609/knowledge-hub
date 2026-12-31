import { imageResponse } from "@/server/image-response";
import { getSharedImage } from "@/server/share-read";
import { workspaceHttp } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

/** A named share needs a trusted reader. The company Gateway sends no identity to /s/. */
export async function GET(request: Request, context: { params: Promise<{ token: string; assetId: string }> }) {
  return workspaceHttp(async (_services, caller) => {
    const { token, assetId } = await context.params;
    return imageResponse(await getSharedImage(token, assetId, new URL(request.url).searchParams, caller.identity.id));
  });
}
