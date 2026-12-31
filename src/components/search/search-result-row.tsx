import { documentPath } from "@/lib/hub-paths";
import { DocumentActionRow } from "@/components/actions/document-actions";
import { DocumentRowLink } from "@/components/knowledge/document-row-link";
import { FileText } from "lucide-react";
import { HighlightedSearchText } from "./highlighted-search-text";
import type { KnowledgeSearchRow } from "@/modules/knowledge/ports/knowledge-search-repository";
import { ROW_PEEK_SHORTCUT, sidePeekAction } from "@/components/actions/action-registry";
import { RowPreviewButton } from "@/components/knowledge/row-preview-button";
import { Status } from "@/components/ui/status";
import { Timestamp } from "@/components/ui/timestamp";

/** Ready-to-display text from the server. The row never needs raw Markdown. */
export type SearchResultHit = Pick<KnowledgeSearchRow,
  "documentId" | "sourceId" | "workspaceId" | "title" | "pageIcon" | "sourceName" |
  "sourcePath" | "folderPath" | "snippet" | "status" | "updatedAt"
>;

function asDate(value: Date): Date {
  return value instanceof Date ? value : new Date(value);
}

export function SearchResultRow({
  hit, terms, includeArchived, archivedSource = false,
}: {
  hit: SearchResultHit;
  terms: readonly string[];
  includeArchived: boolean;
  archivedSource?: boolean;
}) {
  const href = `${documentPath(hit.workspaceId, hit.sourceId, hit.documentId)}${includeArchived ? "?includeArchived=true" : ""}`;
  const { snippet } = hit;
  const updatedAt = asDate(hit.updatedAt);
  // The full page accepts includeArchived. The preview endpoint reads only active documents and sources.
  const archived = hit.status === "ARCHIVED" || archivedSource;
  const location = hit.folderPath ?? hit.sourcePath;
  return (
    <DocumentActionRow
      title={hit.title} href={href} sourceId={hit.sourceId} documentId={hit.documentId} archived={archived}
      className="kh-interactive-row group flex items-start"
    >
      {/* Metadata is one group that changes layout rather than two that hide
          each other: `hidden` drops content from the accessibility tree, so a
          narrow-viewport reader would lose the source and date entirely.
          In a split pane it wraps under the title. With room it becomes aligned
          right-hand columns a reader can scan straight down. */}
      <DocumentRowLink
        href={href}
        data-search-result
        data-document={hit.documentId}
        data-peek-source={archived ? undefined : hit.sourceId}
        aria-keyshortcuts={archived ? undefined : ROW_PEEK_SHORTCUT}
        data-terms={JSON.stringify(terms)}
        className="kh-focus-ring flex min-w-0 flex-1 items-start gap-3 rounded-md px-3 py-2"
      >
        {hit.pageIcon ? <span className="mt-0.5 shrink-0 text-body leading-none" aria-hidden="true">{hit.pageIcon}</span> : <FileText size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-kh-text-muted" />}
        <span className="min-w-0 flex-1 pane-md:flex pane-md:items-start pane-md:gap-3">
          <span className="block min-w-0 pane-md:flex-1">
            <span title={hit.title} className="block truncate text-body font-medium text-kh-text">
              <HighlightedSearchText text={hit.title} terms={terms} />
            </span>
            {location ? <span title={location} className="block truncate text-caption text-kh-text-muted">{location}</span> : null}
            {archived ? <Status kind="archived" className="text-caption text-kh-text-muted">{archivedSource ? "Source archived" : "Archived"}</Status> : null}
            {snippet && (
              <span className="mt-0.5 line-clamp-2 text-body-sm text-kh-text-secondary">
                <HighlightedSearchText text={snippet} terms={terms} />
              </span>
            )}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-caption text-kh-text-muted pane-md:mt-0 pane-md:shrink-0 pane-md:flex-nowrap pane-md:justify-end">
            <span title={hit.sourceName} className="max-w-[10rem] truncate">
              {hit.sourceName}
            </span>
            <Timestamp value={updatedAt} variant="date" className="pane-md:w-[7.5rem] pane-md:text-right" />
          </span>
        </span>
      </DocumentRowLink>
      <span className="mt-1.5 hidden w-6 shrink-0 lg:block">
        {!archived && <RowPreviewButton
          withShortcut
          actions={[sidePeekAction(hit)]}
          label={hit.title}
          className="kh-row-action flex"
        />}
      </span>
    </DocumentActionRow>
  );
}
