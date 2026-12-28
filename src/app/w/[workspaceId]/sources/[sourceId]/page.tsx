import { workspacePath } from "@/lib/hub-paths";
import { TabTitle } from "@/components/shell/tab-title";
import { importRuntimeConfig } from "@/server/import-config";
import { RefreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { SourceDetail } from "@/components/sources/source-detail";
import { getSourceDetailModel } from "@/server/source-read";
import { Suspense } from "react";
import { SourceHealth } from "@/components/sources/source-health";
import { getSourceHealth } from "@/server/source-health";
import { firstSearchParam, type SearchParamValue } from "@/lib/search-params";
import { StatusMessage } from "@/components/ui/status-message";

export default async function WorkspaceSourceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; sourceId: string }>;
  searchParams: Promise<{ import?: string; after?: SearchParamValue }>;
}) {
  const { workspaceId, sourceId } = await params;
  const { import: importParam, after: afterParam } = await searchParams;
  const after = firstSearchParam(afterParam) || undefined;
  const model = await getSourceDetailModel(workspaceId, sourceId);
  if (!model) {
    return (
      <div className="flex min-h-screen supports-[min-height:100dvh]:min-h-dvh flex-col justify-center">
        <StatusMessage
          title="Not found or no access"
          description="This content does not exist or you do not have access to it."
        />
      </div>
    );
  }
  const limits = importRuntimeConfig().limits;
  return (
    <div className="kh-page pb-6">
      <TabTitle name={model.source.name} />
      <RefreshOnArrival pathname={workspacePath(workspaceId, `/sources/${sourceId}`)} />
      <SourceDetail limits={{ maxMarkdownFileBytes: limits.maxMarkdownFileBytes, maxAssetFileBytes: limits.maxAssetFileBytes, maxAssetTotalBytes: limits.maxAssetTotalBytes }} model={model} showImportSuccess={importParam === "success"}
        // Checking reads every link of the Workspace, so the page does not wait for it. An archived Source is not checked.
        health={model.source.status === "ACTIVE" ? (
          <Suspense key={after ?? ""} fallback={<p role="status" className="text-body text-kh-text-muted">Checking links and import warnings…</p>}>
            <SourceHealthResult workspaceId={workspaceId} sourceId={sourceId} after={after} />
          </Suspense>
        ) : null} />
    </div>
  );
}

async function SourceHealthResult({ workspaceId, sourceId, after }: { workspaceId: string; sourceId: string; after?: string }) {
  return <SourceHealth model={await getSourceHealth(workspaceId, sourceId, after)} firstHref={after ? `${workspacePath(workspaceId, `/sources/${sourceId}`)}#source-health` : undefined} />;
}
