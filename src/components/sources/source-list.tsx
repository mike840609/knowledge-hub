"use client";

import { workspacePath } from "@/lib/hub-paths";
import { Illustration } from "@/components/knowledge/illustration";

import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { DisplayMenu } from "@/components/ui/display-menu";
import { FilterToggle } from "@/components/ui/filter-toggle";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import type { FolderImportClientLimits } from "@/components/imports/folder-import-form";
import { navigateListRows } from "@/lib/list-row-navigation";
import { Database, FolderPlus, X } from "lucide-react";
import { Status } from "@/components/ui/status";
import type { SourceListItemModel } from "@/server/source-read";
import { ATTENTION_ORDER, knowledgeFreshness, type AttentionStatus } from "@/modules/personal/application/knowledge-freshness";
import { FreshnessSettings, type FreshnessPreference } from "@/components/knowledge/freshness-settings";
import type { SourceSyncFilterView } from "@/server/source-sync-filter";
import { filterChipClasses } from "@/components/ui/filter-chip";
import { SourceListRow } from "@/components/sources/source-list-row";
import { WorkspaceImportLink } from "@/components/shell/workspace-import-link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { groupSourceItems, showSourceGroupLabels } from "@/lib/source-groups";

const DEFAULT_SORT = "attention";
const SORTS = [
  { value: DEFAULT_SORT, label: "Attention first" },
  { value: "name", label: "Name" },
  { value: "recent", label: "Last successful sync" },
];

/** What a sync filter says when nothing matches it: the words Insights' own lists used. */
const NOTHING_MATCHES: Record<SourceSyncFilterView["filter"], string> = {
  folders: "No synced folders yet.",
  successful: "No active folders have a successful latest sync attempt.",
  failed: "No active folders have a failed latest sync attempt.",
  pending: "No previews are waiting for Apply.",
};

/**
 * Why each Source needs attention. My Space asks the rule Home counts with, so the number there and the rows here
 * agree (2026-12-26-one-attention-rule-design.md); a team has no freshness preference, so only a run can ask for it.
 */
function attentionOf(items: SourceListItemModel[], freshness: { preference: FreshnessPreference; now: string } | null): Map<string, AttentionStatus> {
  if (freshness) return new Map(knowledgeFreshness(items, freshness.preference.thresholdDays, new Date(freshness.now)).map(reminder => [reminder.sourceId, reminder.status]));
  return new Map(items.flatMap((item): [string, AttentionStatus][] =>
    item.source.status !== "ACTIVE" ? [] : item.pendingPreviewId ? [[item.source.id, "pending"]] : item.latestRun?.status === "FAILED" ? [[item.source.id, "failed"]] : []));
}

/** `?attention=1` is the filter being on. Replaced, not navigated to: the rows are already here. */
function writeAttentionParam(on: boolean) {
  const url = new URL(window.location.href);
  if (on) url.searchParams.set("attention", "1");
  else url.searchParams.delete("attention");
  window.history.replaceState(null, "", url);
}

export function SourceList({ workspaceId, items, limits, syncFilter = null, freshness = null }: { workspaceId: string; items: SourceListItemModel[]; limits?: FolderImportClientLimits; syncFilter?: SourceSyncFilterView | null; /** My Space's reminder preference and the request's time; null in a team. */ freshness?: { preference: FreshnessPreference; now: string } | null }) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const accessConfirmed = confirmed && access.workspace.id === workspaceId;
  const canImport = accessConfirmed && access.actions.canImport;
  const [showArchived, setShowArchived] = useState(false);
  // The box answers a click at once; the address follows, and an address that changes on its own (a link) is taken up.
  const inAddress = useSearchParams().get("attention") === "1";
  const [seenAddress, setSeenAddress] = useState(inAddress);
  const [attentionOnly, setAttentionOnly] = useState(inAddress);
  if (inAddress !== seenAddress) {
    setSeenAddress(inAddress);
    setAttentionOnly(inAddress);
  }
  const changeAttention = (on: boolean) => { setAttentionOnly(on); writeAttentionParam(on); };
  const router = useRouter();
  const [saved, setSaved] = useState<FreshnessPreference | null>(null);
  // What was saved here holds until the server's own answer is as new.
  const preference = freshness && saved && saved.version > freshness.preference.version ? saved : freshness?.preference;
  // The refresh drops the pages kept for Back, Home among them: each still counts with the old threshold. Leaving
  // before it lands cancels it, so the setting says it is saving until then.
  const [refreshing, startRefresh] = useTransition();
  const changePreference = (next: FreshnessPreference) => { setSaved(next); startRefresh(() => router.refresh()); };
  const [sort, setSort] = useState(DEFAULT_SORT);
  const attention = attentionOf(items, freshness && preference ? { preference, now: freshness.now } : null);
  const needsAttention = (item: SourceListItemModel) => attention.has(item.source.id);
  const urgency = (item: SourceListItemModel) => { const status = attention.get(item.source.id); return status ? ATTENTION_ORDER.indexOf(status) : ATTENTION_ORDER.length; };
  // A sync filter (from Insights) keeps the rows its service named; the toggle and Display apply on top of it.
  const inSyncFilter = syncFilter ? new Set(syncFilter.sourceIds) : null;
  const newFolders = syncFilter?.newFolders ?? [];
  const matching = items
    .filter(item => (!inSyncFilter || inSyncFilter.has(item.source.id)) && (showArchived || item.source.status === "ACTIVE"));
  const attentionCount = matching.filter(needsAttention).length;
  const visible = (attentionOnly ? matching.filter(needsAttention) : matching).sort((a,b) => {
    if (sort === "attention") return urgency(a) - urgency(b) || a.source.name.localeCompare(b.source.name);
    if (sort === "recent") return (b.latestSuccessfulRun?.completedAt?.getTime() ?? 0) - (a.latestSuccessfulRun?.completedAt?.getTime() ?? 0) || a.source.name.localeCompare(b.source.name);
    return a.source.name.localeCompare(b.source.name);
  });
  if (items.length === 0 && newFolders.length === 0) {
    return (
      <EmptyState
        icon={Database} illustration={<Illustration kind="sources" />}
        title="No sources yet"
        description={!accessConfirmed ? "Checking workspace access…" : canImport ? "A source is a Markdown folder the Hub keeps in sync." : access.workspace.lifecycleState === "ARCHIVED" ? "This workspace is archived. Ask a workspace owner to restore it before importing a folder." : "A source is a folder of Markdown the Hub keeps in sync. Ask a member with import access to add a folder; its documents will appear in Knowledge."}
        action={canImport ? (
          <WorkspaceImportLink
            className={buttonClasses({ variant: "primary" })}
            href={workspacePath(workspaceId, "/sources/import")}
          >
            Import folder
          </WorkspaceImportLink>
        ) : undefined}
      />
    );
  }
  const groups = groupSourceItems(visible);
  const orderedGroups = sort === "attention"
    ? [...groups].sort((a, b) => Number(b.items.some(needsAttention)) - Number(a.items.some(needsAttention)))
    : groups;
  const labelled = showSourceGroupLabels(orderedGroups);
  const showCount = attentionOnly || Boolean(syncFilter) || visible.length !== items.length;
  const sourceNoun = items.length === 1 ? "source" : "sources";
  // Needs attention qualifies the sources, so it follows them; with no Source at all there is nothing to count but
  // new folders.
  const countParts = [
    ...(items.length ? [`${visible.length} of ${items.length} ${sourceNoun}`, ...(attentionOnly ? [freshness ? "failed, awaiting Apply, never imported or due for an update" : "failed sync or awaiting Apply"] : [])] : []),
    ...(newFolders.length ? [`${newFolders.length} new ${newFolders.length === 1 ? "folder" : "folders"}`] : []),
  ];
  const rows = (groupItems: SourceListItemModel[], showType: (item: SourceListItemModel) => boolean = () => true) => (
    <ul className="-mx-3 flex flex-col gap-1">
      {groupItems.map((item) => (
        <SourceListRow key={item.source.id} workspaceId={workspaceId} item={item} limits={limits} attention={attention.get(item.source.id)} showTypeLabel={showType(item)} />
      ))}
    </ul>
  );
  return (
    <div className="space-y-3" onKeyDown={navigateListRows}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kh-border pb-2">
      <div className="flex flex-wrap items-center gap-2">
        <FilterToggle checked={attentionOnly} onChange={e => changeAttention(e.target.checked)} count={attentionCount}>Needs attention</FilterToggle>
        {syncFilter ? (
          <Link href={workspacePath(workspaceId, attentionOnly ? "/sources?attention=1" : "/sources")} aria-label={`Remove filter: ${syncFilter.label} (${syncFilter.sourceIds.length + syncFilter.newFolders.length})`} className={filterChipClasses}>
            <span className="min-w-0 truncate">{syncFilter.label} · {syncFilter.sourceIds.length + newFolders.length}</span>
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <DisplayMenu changed={showArchived || sort !== DEFAULT_SORT}>
        <MenuGroup>
          <MenuGroupLabel>Order</MenuGroupLabel>
          <MenuRadioGroup value={sort} onValueChange={setSort}>
            {SORTS.map(option => <MenuRadioItem key={option.value} value={option.value}>{option.label}</MenuRadioItem>)}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem checked={showArchived} onCheckedChange={setShowArchived}>Show archived</MenuCheckboxItem>
      </DisplayMenu>
    </div>
    {syncFilter?.truncated && <p role="status" className="text-caption text-kh-text-muted">Only the first 10,000 matching records are included.</p>}
    {showCount && countParts.length ? <p role="status" className="text-caption text-kh-text-muted">{countParts.join(" · ")}</p> : null}
    {attentionOnly && preference ? <FreshnessSettings workspaceId={workspaceId} items={items} preference={preference} onChange={changePreference} settling={refreshing} /> : null}
    {newFolders.length ? (
      <ul aria-label="New folders awaiting Apply" className="-mx-3 flex flex-col gap-1">
        {/* Laid out as a Source row is, so the status drops under the name at phone width instead of truncating it. */}
        {newFolders.map(preview => (
          <li key={preview.previewId} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-2 px-1">
            <span className="flex h-8 w-8 items-center justify-center"><FolderPlus size={16} aria-hidden="true" className="text-kh-text-muted" /></span>
            <Link data-list-row href={workspacePath(workspaceId, `/sources/imports/${preview.previewId}`)} className="group kh-focus-ring flex min-h-10 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2 transition-colors hover:bg-kh-bg-hover focus-visible:bg-kh-bg-hover">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-kh-text group-hover:text-kh-link group-hover:underline group-focus-visible:text-kh-link group-focus-visible:underline">{preview.name}</span>
              <span className="order-last inline-flex w-full flex-wrap items-center gap-1 text-caption text-kh-text-muted sm:order-none sm:w-auto sm:shrink-0">
                <Status kind="pending">New folder</Status><span aria-hidden="true">·</span><span className="font-medium text-kh-link">Review preview</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    ) : null}
    {!visible.length && !newFolders.length ? <div className="space-y-2"><p className="text-body text-kh-text-muted">{syncFilter && !attentionOnly ? NOTHING_MATCHES[syncFilter.filter] : "No sources match these filters."}</p>{attentionOnly ? <Button variant="ghost" size="sm" onClick={() => changeAttention(false)}>Show all sources</Button> : null}</div> : null}
    {labelled ? (
      <div className="space-y-4">
        {orderedGroups.map((group) => (
          <section key={group.key} aria-labelledby={`source-group-${group.key}`} className="space-y-1">
            <h2 id={`source-group-${group.key}`} className="px-1 text-caption font-medium text-kh-text-muted">{group.label}</h2>
            {rows(group.items, (item) => group.key === "hub" && item.source.sourceType === "FILE_UPLOAD")}
          </section>
        ))}
      </div>
    ) : visible.length > 0 ? rows(visible) : null}
    </div>
  );
}
