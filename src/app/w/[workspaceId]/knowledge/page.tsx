import { workspacePath } from "@/lib/hub-paths";
import { redirect } from "next/navigation";

/** Home lists the documents to go on with; this opened the first one by name (2026-12-27-page-homes-design.md §3). */
export default async function WorkspaceKnowledgePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  redirect(workspacePath(workspaceId, "/home"));
}
