import { workspaceLandingHref } from "@/lib/workspace-landing";
import { applicationServices } from "@/server/composition";
import { FreshnessReminders } from "@/components/knowledge/freshness-reminders";
import { FRESHNESS_KEY, freshnessThreshold } from "@/modules/personal/application/knowledge-freshness";
import { importRuntimeConfig } from "@/server/import-config";
import { notFound } from "next/navigation";
import { WorkspaceImportLink } from "@/components/shell/workspace-import-link";
import { SourceList } from "@/components/sources/source-list";
import { getSourceListModel } from "@/server/source-read";
import { sourceSyncFilter } from "@/server/source-sync-filter";
import { PageHeader } from "@/components/shell/page-header";
import { buttonClasses } from "@/components/ui/button";

export const metadata = { title: "Sources" };

export default async function WorkspaceSourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams?: Promise<{ sync?: string | string[] }>;
}) {
  const { workspaceId } = await params;
  const model = await getSourceListModel(workspaceId);
  if (!model) notFound();
  // Insights' folder lists live here as a filter (2026-12-24-page-merges-design.md §2). My Space only: a team has no Insights.
  const sync = model.workspace.type === "PERSONAL" ? await sourceSyncFilter(workspaceId, (await searchParams)?.sync) : null;
  // A newer blocked preview can be the latest one in Sources. Both links
  // should lead to a preview that qualified for the Insights filter.
  const pending = sync?.pendingBySource;
  const items = pending ? model.items.map(item => {
    const previewId = pending[item.source.id];
    return previewId ? { ...item, pendingPreviewId: previewId } : item;
  }) : model.items;
  const preference = model.workspace.type === "PERSONAL" ? await (async () => {
    const services = applicationServices();
    const { caller } = await services.establishTrustedCaller();
    return services.personalPreferences.get(caller, workspaceId, FRESHNESS_KEY);
  })() : null;
  const limits = importRuntimeConfig().limits;
  return (
    <div className="kh-page pb-6">
      <PageHeader
        location={model.workspace.name}
        locationHref={workspaceLandingHref(model.workspace)}
        title="Sources"
        // The empty state carries the same action as its primary; two of them on one screen is one too many.
        // Source health is each folder's own page, one click from it (2026-12-24-page-merges-design.md §3).
        actions={model.items.length === 0 ? null : <WorkspaceImportLink
          className={buttonClasses({ variant: "secondary" })}
          href={`/w/${workspaceId}/sources/import`}
        >
          Import folder
        </WorkspaceImportLink>}
      />
      <div className="mt-6">
        <SourceList workspaceId={workspaceId} items={items} syncFilter={sync} limits={{ maxMarkdownFileBytes: limits.maxMarkdownFileBytes, maxAssetFileBytes: limits.maxAssetFileBytes, maxAssetTotalBytes: limits.maxAssetTotalBytes }} />
      </div>
      {preference ? <div className="-mx-3 mt-6"><FreshnessReminders workspaceId={workspaceId} items={items} preference={{thresholdDays: freshnessThreshold(preference.value), version: preference.version}} now={new Date().toISOString()} /></div> : null}
    </div>
  );
}
