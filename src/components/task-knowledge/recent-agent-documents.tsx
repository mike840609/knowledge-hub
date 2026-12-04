import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Timestamp } from "@/components/ui/timestamp";

export type AgentDocumentsView = { sourceId: string; documents: { documentId: string; title: string; revisionNo: number; updatedAt: string }[] } | null;

/** The Agents page's left column: the latest documents an agent pushed. They live in the Agent Documents Source; this only points there. */
export function RecentAgentDocuments({ workspaceId, view }: { workspaceId: string; view: AgentDocumentsView }) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-title font-medium text-kh-text">Agent documents</h2>
        {view ? (
          <Link href={`/w/${workspaceId}/sources/${view.sourceId}`} aria-label="View all agent documents" className="kh-focus-ring inline-flex min-h-6 items-center gap-1 rounded-md text-caption text-kh-link">
            View all <ArrowRight size={12} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {!view || view.documents.length === 0 ? (
        <p className="border-t border-kh-border py-3 text-body text-kh-text-muted">
          No agent documents yet. Type <code className="font-mono text-body-sm">/hub-push</code> in your agent to upload a local Markdown file.
        </p>
      ) : (
        <ul aria-label="Agent documents" className="divide-y divide-kh-border border-y border-kh-border">
          {view.documents.map((document) => (
            <li key={document.documentId}>
              <Link href={`/w/${workspaceId}/knowledge/${view.sourceId}/${document.documentId}`} className="kh-focus-ring block rounded-md py-2.5 transition-colors hover:bg-kh-bg-hover">
                <span className="block truncate text-body text-kh-text">{document.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-kh-text-muted">
                  <span>Revision {document.revisionNo}</span>
                  <span aria-hidden="true">·</span>
                  <Timestamp value={document.updatedAt} variant="short" label="Updated" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
