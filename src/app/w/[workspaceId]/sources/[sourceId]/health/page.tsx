import { workspacePath } from "@/lib/hub-paths";
import { redirect } from "next/navigation";

/** Source health is a section of the Source's page (2026-12-27-source-health-section-design.md); an old link, its place in the list kept, lands on it. */
export default async function SourceHealthRedirect({ params, searchParams }: {
  params: Promise<{ workspaceId: string; sourceId: string }>;
  searchParams: Promise<{ after?: string | string[] }>;
}) {
  const { workspaceId, sourceId } = await params;
  const { after } = await searchParams;
  const query = typeof after === "string" && after ? `?${new URLSearchParams({ after })}` : "";
  redirect(workspacePath(workspaceId, `/sources/${encodeURIComponent(sourceId)}${query}#source-health`));
}
