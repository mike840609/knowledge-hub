import { documentPath, workspacePath } from "@/lib/hub-paths";
import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import { DocumentRowLink } from "@/components/knowledge/document-row-link";
import { Timestamp } from "@/components/ui/timestamp";

export type AgentDocumentsView = { sourceId: string; documents: { documentId: string; title: string; revisionNo: number; updatedAt: string }[] } | null;

/** The Agents page's left column: the latest documents an agent pushed. They live in the Agent Documents Source; this only points there. */
export function RecentAgentDocuments({ workspaceId, view }: { workspaceId: string; view: AgentDocumentsView }) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-title font-medium text-kh-text">Agent documents</h2>
        {view ? (
          <Link prefetch={false} href={workspacePath(workspaceId, `/sources/${view.sourceId}`)} aria-label="View all agent documents" className="kh-focus-ring inline-flex min-h-6 items-center gap-1 rounded-md text-caption text-kh-link">
            View all <ArrowRight size={12} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {!view || view.documents.length === 0 ? (
        <p className="py-1 text-body text-kh-text-muted">
          Upload a local Markdown file with <code className="font-mono text-body-sm">$hub-push</code> in Codex or <code className="font-mono text-body-sm">/hub-push</code> in Claude Code or OpenCode.
        </p>
      ) : (
        // Home's row: one line (icon, title, revision and time), as Recent task results above it.
        <ul aria-label="Agent documents" className="-mx-3 space-y-0.5">
          {view.documents.map((document) => (
            <li key={document.documentId} className="kh-interactive-row">
              <DocumentRowLink href={documentPath(workspaceId, view.sourceId, document.documentId)} className="kh-focus-ring flex min-h-8 min-w-0 items-center gap-3 rounded-md px-3">
                <FileText size={14} aria-hidden="true" className="shrink-0 text-kh-text-muted" />
                <span className="min-w-0 flex-1 truncate py-1 text-body text-kh-text">{document.title}</span>
                <span className="shrink-0 text-caption tabular-nums text-kh-text-muted">
                  Rev {document.revisionNo} · <Timestamp value={document.updatedAt} variant="short" label="Updated" />
                </span>
              </DocumentRowLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
