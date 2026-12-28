import { workspacePath } from "@/lib/hub-paths";
import { TabTitle } from "@/components/shell/tab-title";
import { getSyncRunDetail } from "@/server/sync-reading";
import { RefreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { SyncRunDetailView } from "@/components/sources/sync-run-detail";
import { notFound } from "next/navigation";
export default async function RunPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; sourceId: string; runId: string }>;
  searchParams: Promise<{ after?: string; unchanged?: string }>;
}) {
  const { workspaceId, sourceId, runId } = await params;
  const { after, unchanged } = await searchParams;
  const detail = await getSyncRunDetail(
    workspaceId,
    sourceId,
    runId,
    Number(after) || 0,
    unchanged === "1",
  );
  if (!detail) notFound();
  return (
    <div className="kh-page pb-6">
      <TabTitle name={`Sync: ${detail.source.name}`} />
      <RefreshOnArrival pathname={workspacePath(workspaceId, `/sources/${sourceId}/runs/${runId}`)} />
      <SyncRunDetailView detail={detail} />
    </div>
  );
}
