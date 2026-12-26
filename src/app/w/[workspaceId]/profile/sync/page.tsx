import { workspacePath } from "@/lib/hub-paths";
import { redirect } from "next/navigation";
import { isSyncFilter } from "@/server/source-sync-filter";

/**
 * Insights' folder lists became a Sources filter (2026-12-24-page-merges-design.md §2). An old link lands on the same
 * rows; an unknown filter on Sources itself. The page it lands on authorizes as before.
 */
export default async function ProfileSyncRedirect({ params, searchParams }: { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ filter?: string | string[] }> }) {
  const { workspaceId } = await params;
  const { filter = "folders" } = await searchParams;
  redirect(isSyncFilter(filter) ? workspacePath(workspaceId, `/sources?sync=${filter}`) : workspacePath(workspaceId, "/sources"));
}
