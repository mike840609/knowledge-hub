import { workspaceHttp, type WorkspaceRouteContext } from "@/server/workspace-http";
export async function GET(_request: Request, context: WorkspaceRouteContext) { return workspaceHttp(async (s, c) => s.workspaceAccess.workspaceState(c, (await context.params).workspaceId)); }
