import { imageResponse } from "@/server/image-response";
import { getSharedImage } from "@/server/share-read";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ token: string; assetId: string }> }) {
  const { token, assetId } = await context.params;
  return imageResponse(await getSharedImage(token, assetId, new URL(request.url).searchParams));
}
