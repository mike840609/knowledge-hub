import { documentPath, workspacePath } from "@/lib/hub-paths";
import { Illustration } from "@/components/knowledge/illustration";
import { History } from "lucide-react";
import Link from "next/link";
import type { FolderUpdatesPage } from "@/modules/personal/application/list-folder-updates";
import { DocumentRowLink } from "./document-row-link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Timestamp } from "@/components/ui/timestamp";
/** "Added 3, updated 2", less a count of nothing. */
function countsText(added: number, updated: number): string {
  if (!updated) return `Added ${added}`;
  return added ? `Added ${added}, updated ${updated}` : `Updated ${updated}`;
}
export function UpdatesList({
  page,
  workspaceId,
  filters = {},
}: {
  page: FolderUpdatesPage;
  workspaceId: string;
  filters?: { sourceId?: string; unreadOnly?: boolean; paginated?: boolean };
}) {
  const filtered = Boolean(filters.sourceId || filters.unreadOnly);
  const partialHistory = Boolean(filters.paginated || page.nextCursor);
  let emptyTitle = "No recorded folder changes to show.";
  if (filters.unreadOnly) {
    emptyTitle = partialHistory ? "No unread updates on this page." : "No unread folder updates match these filters.";
  } else if (partialHistory) {
    emptyTitle = "No recorded folder changes on this page.";
  } else if (filtered) {
    emptyTitle = "No folder updates match these filters.";
  }
  const showAll = filtered || filters.paginated;
  return page.runs.length ? (
    <div className="flex flex-col gap-6">
      {page.runs.map(
        ({ run, sourceName, changes, totalChanges, added, updated, firstImport }) => (
          <details key={run.id} open={!firstImport}>
            <summary className="kh-focus-ring flex items-center gap-1 rounded-md pb-1">
              <span className="min-w-0 flex-1 text-body font-medium text-kh-text">
                {[sourceName, firstImport ? "First import" : "", countsText(added, updated)].filter(Boolean).join(" · ")}
              </span>
              <span className="shrink-0 text-caption text-kh-text-muted">
                <Timestamp value={run.completedAt ?? run.startedAt} />
              </span>
            </summary>
            <ul className="-mx-3 space-y-0.5">
              {changes.map((c) => c.documentId && (
                <li key={c.id} className="kh-interactive-row relative px-3 py-2">
                  <DocumentRowLink
                    className="flex gap-2 text-body text-kh-text"
                    href={`${documentPath(workspaceId, run.sourceId, c.documentId)}?revision=${c.afterRevisionNo}`}
                  >
                    {/* Unread is a dot in the row's gutter, so titles and paths keep one left edge; a read row says nothing. */}
                    {c.unread ? <span aria-hidden="true" className="absolute left-0 top-4 size-1.5 rounded-full bg-kh-primary" /> : null}
                    <span className={`flex-1 ${c.unread ? "font-medium" : ""}`}>{c.title}</span>
                    <span className="text-caption text-kh-text-muted">
                      {c.labels.includes("ADDED") ? "Added" : "Updated"}
                      {c.unread ? <span className="sr-only"> · Unread</span> : null}
                    </span>
                  </DocumentRowLink>
                  <p className="text-caption text-kh-text-muted">
                    {c.sourcePath}
                  </p>
                </li>
              ))}
            </ul>
            <Link
              prefetch={false}
              className="kh-focus-ring inline-block rounded-md py-2 text-caption text-kh-link"
              href={workspacePath(workspaceId, `/sources/${run.sourceId}/runs/${run.id}`)}
            >
              {totalChanges > changes.length ? "View all changes" : "View sync result"}
            </Link>
          </details>
        ),
      )}
    </div>
  ) : (
    <EmptyState
      icon={History}
      illustration={!filtered && !partialHistory ? <Illustration kind="updates" /> : undefined}
      title={emptyTitle}
      description={<>
        {filtered ? "Show all updates to include read changes and other folders." : "Applied folder imports that add or update active documents appear here."}
        {page.nextCursor ? " Older updates may contain more changes." : ""}
      </>}
      action={<Link className={buttonClasses({ variant: "secondary" })} href={workspacePath(workspaceId, showAll ? "/updates" : "/sources")}>
        {showAll ? "Show all updates" : "Manage folders"}
      </Link>}
    />
  );
}
