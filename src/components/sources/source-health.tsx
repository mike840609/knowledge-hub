import { workspacePath } from "@/lib/hub-paths";
import Link from "next/link";
import type { SourceHealthPage } from "@/modules/sources/application/get-source-health";
import { CopySourcePath } from "@/components/knowledge/copy-source-path";

/** The Source page's health section below its heading. `firstHref` leads back to the first issues, from a later page or a place in the list that is gone. */
export function SourceHealth({ model, firstHref }: { model: SourceHealthPage | null; firstHref?: string }) {
  const first = firstHref ? <Link className="rounded-md text-body text-kh-link kh-focus-ring" href={firstHref}>First issues</Link> : null;
  if (!model) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-body text-kh-danger">Source health could not be checked. {firstHref ? "Start again from the first issues." : "Reload the page to try again."}</p>
        {first}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {model.indexIncomplete ? (
        <p role="status" className="text-body text-kh-text-muted">
          Link checks are incomplete because some workspace indexes are missing
          or stale. The issues below may be incomplete.
        </p>
      ) : null}
      {model.legacyWarnings ? (
        <p className="text-body">
          The latest sync recorded {model.legacyWarnings} warnings without
          document details.
        </p>
      ) : null}
      {model.diagnostics.length ? (
        <ul className="divide-y divide-kh-border">
          {model.diagnostics.map((d) => (
            <li key={d.id} className="py-3">
              {d.href ? (
                <Link className="text-body text-kh-link" href={d.href}>
                  {d.title}
                </Link>
              ) : (
                <p>{d.title}</p>
              )}
              <p className="text-body text-kh-text-secondary">{d.message}</p>
              {d.sourcePath ? <CopySourcePath path={d.sourcePath} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-kh-text-muted">
          {model.indexIncomplete
            ? "No issues found in the available indexes."
            : "No link issues or recorded import warnings."}
        </p>
      )}
      {first || model.nextCursor ? (
        <nav aria-label="Source health pages" className="flex gap-4">
          {first}
          {model.nextCursor ? (
            <Link
              className="rounded-md text-body text-kh-link kh-focus-ring"
              href={`${workspacePath(model.workspaceId, `/sources/${model.sourceId}`)}?after=${encodeURIComponent(model.nextCursor)}#source-health`}
            >
              Next issues
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
