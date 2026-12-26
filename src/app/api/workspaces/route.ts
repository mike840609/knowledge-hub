import { workspaceHttp } from "@/server/workspace-http";
export async function GET() { return workspaceHttp((s, c) => s.workspaceAccess.navigation(c)); }
