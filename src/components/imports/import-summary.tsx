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
  return (
    <section aria-labelledby="import-summary-heading" className="rounded-md border border-kh-border bg-kh-bg p-4">
      <h2 id="import-summary-heading" className="text-body font-medium text-kh-text">
        Summary
      </h2>
      <dl className="mt-3 grid gap-2 text-body sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-kh-text-muted">Source</dt>
          <dd className="text-kh-text">{preview.sourceName ?? preview.sourceId ?? preview.proposedSourceName ?? "New source"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-kh-text-muted">Based on</dt>
          <dd className="text-kh-text">{preview.basedOnVersion === null ? "New source" : `Version ${preview.basedOnVersion}`}</dd>
        </div>
        {rows.map(([label, value]) => value ? (
          <div key={label} className="flex gap-2">
            <dt className="w-24 shrink-0 text-kh-text-muted">{label}</dt>
            <dd className="text-kh-text">{value}</dd>
          </div>
        ) : null)}
      </dl>
    </section>
  );
}
