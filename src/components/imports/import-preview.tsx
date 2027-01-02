"use client";

import { ImportSafetyWarning } from "./import-safety-warning";
import Link from "next/link";
import { useMemo, useState } from "react";
import { workspacePath } from "@/lib/hub-paths";
import type { ImportPreview } from "@/modules/sources/application/reconcile-import-snapshot";
import type { ImportPreviewChange } from "@/modules/sources/domain/import-plan";
import { ImportChangeGroup } from "@/components/imports/import-change-group";
import { ImportStickyFooter } from "@/components/imports/import-sticky-footer";
import { ImportSummary } from "@/components/imports/import-summary";
import { SelectMenu } from "@/components/ui/select-menu";
import { ImportWarningSummary } from "@/components/imports/import-warning-summary";
import { Label } from "@/components/ui/label";

type ChangeGroupKey = "added" | "updated" | "moved" | "archived" | "unchanged";

type ChangeFilter = "all" | "added" | "updated" | "moved" | "renamed" | "archived" | "warnings";

const GROUP_META: { key: ChangeGroupKey; title: string }[] = [
  { key: "added", title: "Added" },
  { key: "updated", title: "Updated" },
  { key: "moved", title: "Moved / Renamed" },
  { key: "archived", title: "Archived / Restored" },
  { key: "unchanged", title: "Unchanged" },
];

const FILTER_META: { value: ChangeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "added", label: "Added" },
  { value: "updated", label: "Updated" },
  { value: "moved", label: "Moved" },
  { value: "renamed", label: "Renamed" },
  { value: "archived", label: "Archived" },
  { value: "warnings", label: "Warnings" },
];

function groupOf(change: ImportPreviewChange): ChangeGroupKey {
  const labels = new Set(change.labels);
  if (labels.has("MOVED") || labels.has("RENAMED")) return "moved";
  if (labels.has("ADDED")) return "added";
  if (labels.has("UPDATED")) return "updated";
  if (labels.has("ARCHIVED") || labels.has("RESTORED") || labels.has("REMOVED")) return "archived";
  return "unchanged";
}

/**
 * Label-based filter predicate. Unlike groupOf (display grouping with
 * precedence), every filter tests its own label(s) independently so a
 * multi-label change (e.g. ["RENAMED", "UPDATED"]) appears under each matching
 * filter — the same per-label independence summarizeImportChanges uses. The
 * option counts are not summary figures though: they count changes, while the
 * summary counts per-kind totals and diagnostics, so the two differ by unit.
 * "warnings" matches any diagnostic, BLOCKING included.
 */
export function matchesFilter(change: ImportPreviewChange, filter: ChangeFilter): boolean {
  if (filter === "all") return true;
  if (filter === "warnings") return change.diagnostics.length > 0;
  const labels = new Set(change.labels);
  if (filter === "moved") return labels.has("MOVED");
  if (filter === "renamed") return labels.has("RENAMED");
  if (filter === "added") return labels.has("ADDED");
  if (filter === "updated") return labels.has("UPDATED");
  if (filter === "archived") return labels.has("ARCHIVED") || labels.has("RESTORED") || labels.has("REMOVED");
  return false;
}

function countFor(changes: readonly ImportPreviewChange[], filter: ChangeFilter): number {
  return changes.filter((change) => matchesFilter(change, filter)).length;
}

export function ImportPreview({
  workspaceId,
  preview,
}: {
  workspaceId: string;
  preview: ImportPreview;
}): React.JSX.Element {
  const [filter, setFilter] = useState<ChangeFilter>("all");
  const groups = useMemo(() => {
    const grouped: Record<ChangeGroupKey, ImportPreviewChange[]> = {
      added: [],
      updated: [],
      moved: [],
      archived: [],
      unchanged: [],
    };
    for (const change of preview.changes) {
      if (matchesFilter(change, filter)) grouped[groupOf(change)].push(change);
    }
    return grouped;
  }, [preview.changes, filter]);
  // §19 allows 20,000 manifest entries; recomputing 7 option counts on every
  // render would be 140,000 predicate calls. They depend only on the changes.
  const counts = useMemo(
    () => FILTER_META.map((option) => countFor(preview.changes, option.value)),
    [preview.changes],
  );

  const scope = preview.importScope;
  const rulesChanged = !!scope && (scope.paths.length !== scope.previousPaths.length
    || scope.paths.some(path => !scope.previousPaths.includes(path)));

  return (
    <div className="flex flex-col gap-4 pb-6">
      <ImportSummary preview={preview} />
      {preview.state === "READY" && preview.sameNameSource ? <section aria-label="Same name" className="rounded-md border border-kh-border p-3 text-body [overflow-wrap:anywhere]">
        <p>You already have a source named “{preview.sameNameSource.name}”. Applying this import makes a second one.</p>
        <Link className="kh-focus-ring rounded-md text-kh-link underline-offset-2 hover:underline"
          href={workspacePath(workspaceId, `/sources/${preview.sameNameSource.id}${preview.sameNameSource.updatable ? "/update" : ""}`)}>
          {preview.sameNameSource.updatable ? "Update the existing source" : "Open the existing source"}
        </Link>
      </section> : null}
      {preview.safety?.highRisk ? <ImportSafetyWarning safety={preview.safety} /> : null}
      {scope && rulesChanged ? (
        <section aria-label="Import scope" className="space-y-1 rounded-md border border-kh-warning-border bg-kh-warning-bg p-3 text-body [overflow-wrap:anywhere]">
          <p className="font-medium text-kh-warning">
            Exclusion rules changed.{preview.summary.documents.archived > 0 ? " Review archived documents before applying." : ""}
          </p>
          <PathRules label="Excluded paths" paths={scope.paths} />
          <PathRules label="Previously" paths={scope.previousPaths} />
          <p className="text-body-sm">Applying saves these rules for future syncs on all devices.</p>
        </section>
      ) : null}
      <ImportWarningSummary preview={preview} />
      <ScanDetails preview={preview} rulesChanged={rulesChanged} />
      <div className="flex items-center gap-2 text-body">
        <Label inline htmlFor="import-change-filter">
          Filter changes
        </Label>
        <SelectMenu
          id="import-change-filter"
          value={filter}
          onValueChange={setFilter}
          options={FILTER_META.map((option, index) => ({ value: option.value, label: `${option.label} (${counts[index]})` }))}
        />
      </div>
      {/*
        Under an explicit filter every surviving group is what the user asked
        for, so none of them start collapsed. Without this, a diagnostic-only
        change (labels: []) lands in "unchanged" and the Warnings filter would
        render it inside a collapsed group — the one row the filter exists to
        show. The filter is part of the key because ImportChangeGroup only
        reads defaultExpanded as its initial state.
      */}
      {GROUP_META.filter((group) => filter === "all" || groups[group.key].length > 0).map((group) => (
        <ImportChangeGroup
          key={`${filter}-${group.key}`}
          title={group.title}
          snapshotId={preview.snapshotId}
          changes={groups[group.key]}
          defaultExpanded={filter !== "all" || (group.key !== "unchanged" && groups[group.key].length > 0)}
        />
      ))}
      <ImportStickyFooter workspaceId={workspaceId} preview={preview} />
    </div>
  );
}

/** A comma is valid within a path, so separate rules have separate rows. */
function PathRules({ label, paths }: { label: string; paths: string[] }) {
  if (!paths.length) return <p>{label}: None</p>;
  return (
    <div>
      <p>{label}</p>
      <ul aria-label={label} className="list-disc pl-5">
        {paths.map(path => <li key={path}><bdi>{path}</bdi></li>)}
      </ul>
    </div>
  );
}

/** Only routine checks fold away. Changed scope and high-risk counts stay ahead of the diagnostic lists. */
function ScanDetails({ preview: { safety, importScope }, rulesChanged }: { preview: ImportPreview; rulesChanged: boolean }) {
  const routine = safety && !safety.highRisk;
  if (!importScope && !routine) return null;
  const excluded = importScope?.excludedCount ?? 0;
  return (
    <details className="text-body-sm text-kh-text-muted">
      <summary className="w-fit cursor-pointer rounded-md py-1 kh-focus-ring">
        Scan details{excluded > 0 ? ` · ${excluded} ${excluded === 1 ? "file" : "files"} excluded` : ""}
      </summary>
      {importScope ? (
        <div className="my-2 space-y-1 [overflow-wrap:anywhere]">
          {!rulesChanged && <PathRules label="Excluded paths" paths={importScope.paths} />}
          {excluded === 0 && <p>No files excluded by path rules.</p>}
          <p>Hidden files and folders, node_modules and Thumbs.db are always skipped.</p>
        </div>
      ) : null}
      {routine && <ImportSafetyWarning safety={safety} />}
    </details>
  );
}
