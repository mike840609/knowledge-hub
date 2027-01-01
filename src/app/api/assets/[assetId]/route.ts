import { imageWidth } from "@/lib/image-sizes";
import { imageResponse } from "@/server/image-response";
import { workspaceHttp } from "@/server/workspace-http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ assetId: string }> }) {
  return workspaceHttp(async (services, caller) => {
    const { assetId } = await context.params;
    return imageResponse(await services.images.read(caller, assetId, imageWidth(new URL(request.url).searchParams)));
  });
}
