import { workspacePath } from "@/lib/hub-paths";
import { redirect } from "next/navigation";
export default async function LinkCheckPage({params}:{params:Promise<{workspaceId:string}>}) {
  const {workspaceId}=await params;
  // Straight to where /sources/health now leads (2026-12-24-page-merges-design.md §3), not through it.
  redirect(workspacePath(workspaceId, "/sources?sync=folders"));
}
