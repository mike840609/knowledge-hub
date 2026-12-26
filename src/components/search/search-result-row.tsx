import { documentPath } from "@/lib/hub-paths";
import Link from "next/link";
import { FileText } from "lucide-react";
import { HighlightedSearchText } from "./highlighted-search-text";
import { plainSearchSnippet } from "@/lib/search-snippet";
import type { KnowledgeSearchRow } from "@/modules/knowledge/ports/knowledge-search-repository";
import { Timestamp } from "@/components/ui/timestamp";

function asDate(value: Date): Date {
  return value instanceof Date ? value : new Date(value);
}


export function SearchResultRow({
  hit, terms, includeArchived, showWorkspace,
}: {
  hit: KnowledgeSearchRow;
  terms: readonly string[];
  includeArchived: boolean;
  /** Only when results can span workspaces; otherwise the column is noise. */
  showWorkspace: boolean;
}) {
  const href = `${documentPath(hit.workspaceId, hit.sourceId, hit.documentId)}${includeArchived ? "?includeArchived=true" : ""}`;
  const snippet = plainSearchSnippet(hit.snippet, hit.snippetClipped);
  const updatedAt = asDate(hit.updatedAt);
  return (
    <li>
      {/* Metadata is one group that changes layout rather than two that hide
          each other: `hidden` drops content from the accessibility tree, so a
          narrow-viewport reader would lose the source and date entirely.
          Below sm it wraps under the title; from sm it becomes aligned
          right-hand columns a reader can scan straight down. */}
      <Link href={href} data-search-result data-document={hit.documentId} data-terms={JSON.stringify(terms)} className="kh-interactive-row flex items-start gap-3 px-3 py-2">
        {hit.pageIcon ? <span className="mt-0.5 shrink-0 text-body leading-none" aria-hidden="true">{hit.pageIcon}</span> : <FileText size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-kh-text-muted" />}
        <span className="min-w-0 flex-1 sm:flex sm:items-start sm:gap-3">
          <span className="block min-w-0 sm:flex-1">
            <span className="block truncate text-body font-medium text-kh-text">
              <HighlightedSearchText text={hit.title} terms={terms} />
            </span>
            {hit.folderPath || hit.sourcePath ? <span className="block truncate text-caption text-kh-text-muted">{hit.folderPath ?? hit.sourcePath}</span> : null}
            {snippet && (
              <span className="mt-0.5 line-clamp-2 text-body-sm text-kh-text-secondary">
                <HighlightedSearchText text={snippet} terms={terms} />
              </span>
            )}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-caption text-kh-text-muted sm:mt-0 sm:shrink-0 sm:flex-nowrap sm:justify-end">
            {showWorkspace && (
              <span className="max-w-[9rem] truncate">{hit.workspaceName}</span>
            )}
            <span className="max-w-[10rem] truncate">
              {hit.sourceName}
            </span>
            <Timestamp value={updatedAt} variant="date" className="sm:w-[7.5rem] sm:text-right" />
          </span>
        </span>
      </Link>
    </li>
  );
}
