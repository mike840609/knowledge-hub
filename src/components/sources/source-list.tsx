"use client";
import { Illustration } from "@/components/knowledge/illustration";

import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { useState } from "react";
import { DisplayMenu } from "@/components/ui/display-menu";
import { FilterToggle } from "@/components/ui/filter-toggle";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import type { FolderImportClientLimits } from "@/components/imports/folder-import-form";
import { navigateListRows } from "@/lib/list-row-navigation";
import { Database } from "lucide-react";
import type { SourceListItemModel } from "@/server/source-read";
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

export function SourceList({ workspaceId, items, limits }: { workspaceId: string; items: SourceListItemModel[]; limits?: FolderImportClientLimits }) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const accessConfirmed = confirmed && access.workspace.id === workspaceId;
  const canImport = accessConfirmed && access.actions.canImport;
  const [showArchived, setShowArchived] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const needsAttention = (item: SourceListItemModel) => !!item.pendingPreviewId || item.latestRun?.status === "FAILED";
  const attentionCount = items.filter(needsAttention).length;
  const visible = items.filter(item => (showArchived || item.source.status === "ACTIVE") && (!attentionOnly || needsAttention(item))).sort((a,b) => {
    if (sort === "attention") return Number(needsAttention(b)) - Number(needsAttention(a)) || a.source.name.localeCompare(b.source.name);
    if (sort === "recent") return (b.latestSuccessfulRun?.completedAt?.getTime() ?? 0) - (a.latestSuccessfulRun?.completedAt?.getTime() ?? 0) || a.source.name.localeCompare(b.source.name);
    return a.source.name.localeCompare(b.source.name);
  });
  if (items.length === 0) {
    return (
      <EmptyState
        icon={Database} illustration={<Illustration kind="sources" />}
        title="No sources yet"
        description={!accessConfirmed ? "Checking workspace access…" : canImport ? "A source is a Markdown folder the Hub keeps in sync." : access.workspace.lifecycleState === "ARCHIVED" ? "This workspace is archived. Ask a workspace owner to restore it before importing a folder." : "A source is a folder of Markdown the Hub keeps in sync. Ask a member with import access to add a folder; its documents will appear in Knowledge."}
        action={canImport ? (
          <WorkspaceImportLink
            className={buttonClasses({ variant: "primary" })}
            href={`/w/${workspaceId}/sources/import`}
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
  const showCount = attentionOnly || visible.length !== items.length;
  const sourceNoun = items.length === 1 ? "source" : "sources";
  const rows = (groupItems: SourceListItemModel[], showType: (item: SourceListItemModel) => boolean = () => true) => (
    <ul className="-mx-3 flex flex-col gap-1">
      {groupItems.map((item) => (
        <SourceListRow key={item.source.id} workspaceId={workspaceId} item={item} limits={limits} showTypeLabel={showType(item)} />
      ))}
    </ul>
  );
  return (
    <div className="space-y-3" onKeyDown={navigateListRows}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kh-border pb-2">
      <FilterToggle checked={attentionOnly} onChange={e => setAttentionOnly(e.target.checked)} count={attentionCount}>Needs attention</FilterToggle>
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
    {showCount ? <p role="status" className="text-caption text-kh-text-muted">{visible.length} of {items.length} {sourceNoun}{attentionOnly ? " · failed sync or awaiting Apply" : ""}</p> : null}
    {!visible.length ? <div className="space-y-2"><p className="text-body text-kh-text-muted">No sources match these filters.</p>{attentionOnly ? <Button variant="ghost" size="sm" onClick={() => setAttentionOnly(false)}>Show all sources</Button> : null}</div> : null}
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
