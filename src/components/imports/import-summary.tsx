import type { ImportPreview } from "@/modules/sources/application/reconcile-import-snapshot";

/** The counts there are, in words; empty when every one is 0. */
const counts = (of: Record<string, number>) => Object.entries(of).filter(([, count]) => count > 0).map(([label, count]) => `${count} ${label}`).join(" · ");
const plural = (count: number, one: string) => ({ [count === 1 ? one : `${one}s`]: count });

export function ImportSummary({ preview }: { preview: ImportPreview }): React.JSX.Element {
  const { documents, folders, assets, warnings, blockers } = preview.summary;
  const rows = [
    ["Documents", counts({ added: documents.added, updated: documents.updated, moved: documents.moved, renamed: documents.renamed, archived: documents.archived, restored: documents.restored, unchanged: documents.unchanged }) || "None"],
    ["Folders", counts({ added: folders.added, archived: folders.archived, restored: folders.restored })],
    ["Assets", counts({ added: assets.added, updated: assets.updated, removed: assets.removed, unchanged: assets.unchanged })],
    ["Diagnostics", counts({ ...plural(warnings, "warning"), ...plural(blockers, "blocker") })],
  ];
  const source = preview.sourceName ?? preview.sourceId ?? preview.proposedSourceName;
  const noArchive = preview.state === "READY" && !preview.expired && !preview.hasBlockers
    && preview.safety?.archivedDocuments === 0 && !preview.safety.highRisk && documents.archived === 0
    && (preview.sourceId !== null || documents.added > 0);

  return (
    <section aria-labelledby="import-summary-heading" className="rounded-md border border-kh-border bg-kh-bg p-4">
      <h2 id="import-summary-heading" className="text-caption font-medium text-kh-text-muted">Summary</h2>
      <dl className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <dt className="sr-only">Source</dt>
        <dd className="min-w-0 break-words text-title font-semibold text-kh-text">{source ?? "New source"}</dd>
        {source || preview.basedOnVersion !== null ? (
          <>
            <dt className="sr-only">Based on</dt>
            <dd className="text-body-sm text-kh-text-muted">{preview.basedOnVersion === null ? "New source" : `Version ${preview.basedOnVersion}`}</dd>
          </>
        ) : null}
      </dl>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-body sm:grid-cols-2">
        {rows.map(([label, value]) => value ? (
          <div key={label} className="flex gap-2">
            <dt className="w-24 shrink-0 text-kh-text-muted">{label}</dt>
            <dd className="text-kh-text">{value}</dd>
          </div>
        ) : null)}
      </dl>
      {noArchive ? <p className="mt-2 text-body-sm text-kh-text-secondary">No documents will be archived.</p> : null}
    </section>
  );
}
