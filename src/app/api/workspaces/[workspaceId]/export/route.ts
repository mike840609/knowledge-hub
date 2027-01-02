import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";
import { workspaceExport } from "@/server/knowledge-export";
import { streamZip } from "@/server/export-zip";

export async function GET(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { workspaceId } = await context.params;
    const includeImages = new URL(request.url).searchParams.get("images") !== "omit";
    const zip = await workspaceExport(services.queries, caller, workspaceId, { includeImages });
    return new Response(streamZip(zip), {
      headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="my-space.zip"' },
    });
  });
}
