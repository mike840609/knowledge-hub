import { workspacePath } from "@/lib/hub-paths";
import { redirect } from "next/navigation";

/**
 * Source health is each folder's own page, one click from it; the list of folders that led there is Sources' synced
 * folders filter (2026-12-24-page-merges-design.md §3).
 */
export default async function SourceHealthRedirect({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  redirect(workspacePath(workspaceId, "/sources?sync=folders"));
}
