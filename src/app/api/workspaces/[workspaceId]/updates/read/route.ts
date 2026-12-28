import { requestFields, workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";

/** Mark all read on Updates: everything up to the newest update the page showed. */
export async function POST(request: Request, context: WorkspaceRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { workspaceId } = await context.params;
    const { through } = await requestFields(request, ["through"]);
    await services.updatesRead.markAllRead(caller, workspaceId, through);
  }, 204);
}
