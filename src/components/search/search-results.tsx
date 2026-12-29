import { workspacePath } from "@/lib/hub-paths";
import { Illustration } from "@/components/knowledge/illustration";
import { Search, FileText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";
import { WorkspaceContentActions } from "@/components/knowledge/workspace-content-actions";
import Link from "next/link";
import type { SearchPageModel } from "@/server/search-read";
import { SEARCH_MAX_PAGE, SEARCH_PAGE_SIZE } from "@/modules/knowledge/application/knowledge-search-service";
import { plainSearchSnippet } from "@/lib/search-snippet";
import { SearchResultList } from "@/components/search/search-result-list";

function pageHref(model: SearchPageModel, page: number): string {
  const params = new URLSearchParams({ q: model.q });
  if (model.sourceId) params.set("source", model.sourceId);
  for (const key of ["path", "from", "to", "offset", "sort"] as const) if (model[key]) params.set(key, model[key]!);
  if (model.includeArchived) params.set("archived", "1");
  if (page > 1) params.set("page", String(page));
  return workspacePath(model.workspaceId, `/search?${params.toString()}`);
}

export function SearchResults({ model }: { model: SearchPageModel }) {
  if (model.filterError) return <p role="alert" className="text-body text-kh-danger">{model.filterError}</p>;
  if (model.timedOut) {
    return (
      <p role="alert" className="rounded-md border border-kh-border p-6 text-body text-kh-danger">
        Search timed out. Add filters, then try again.
      </p>
    );
  }
  if (model.result?.tooLong) {
    return <p role="alert" className="rounded-md border border-kh-border p-6 text-body text-kh-danger">Query is too long; use at most 200 characters.</p>;
  }
  if (model.hasDocuments === false) return <EmptyState icon={FileText} title="No saved documents yet" illustration={<Illustration kind="search" />} description="Search finds words in your documents." action={<WorkspaceContentActions workspaceId={model.workspaceId} />} />;
  const result = model.result;
  if (result === null) {
    return <p className="py-2 text-body text-kh-text-muted">Enter a keyword or choose a source, path or date range.</p>;
  }
  // An empty page past the first says nothing about the earlier matches.
  if (!result.hits.length && result.page > 1) {
    return (
      <EmptyState
        icon={Search}
        title="No results on this page"
        description="Go back to the first page with the same search and filters."
        action={<Link className={buttonClasses({ variant: "secondary" })} href={pageHref(model, 1)}>Go to first page</Link>}
      />
    );
  }
  if (result.hits.length === 0) {
    // Including archived documents and changing the sort order cannot narrow the search.
    const filtered = Boolean(model.sourceId || model.path || model.from || model.to);
    const params = new URLSearchParams({ q: model.q });
    if (model.includeArchived) params.set("archived", "1");
    if (model.sort && model.sort !== "relevance") params.set("sort", model.sort);
    return (
      <EmptyState
        icon={Search}
        title="No results for this query."
        description={filtered
          ? model.q.trim() ? "Keep your keyword and remove the source, path or date filters to search more broadly." : "Clear the filters to start a new search."
          : "Try a shorter keyword or a phrase from a document. You can also go on from a recent document on Home."}
        action={filtered
          ? <Link className={buttonClasses({ variant: "secondary" })} href={workspacePath(model.workspaceId, `/search?${params}`)}>Search without filters</Link>
          : <Link className={buttonClasses({ variant: "secondary" })} href={workspacePath(model.workspaceId, "/home")}>Go to Home</Link>}
      />
    );
  }
  const archivedSources = new Set(model.sources.filter(source => source.status === "ARCHIVED").map(source => source.id));
  const hasNextPage = result.hasNext && result.page < SEARCH_MAX_PAGE;
  const start = (result.page - 1) * SEARCH_PAGE_SIZE + 1;
  const end = start + result.hits.length - 1;
  const total = result.total ?? end;
  // Only as many pages as can be opened.
  const pages = Math.max(result.page, Math.min(Math.ceil(total / SEARCH_PAGE_SIZE), SEARCH_MAX_PAGE));
  const countLabel = result.page > 1 || result.hasNext
    ? `Showing ${start}–${end} of ${total} results · Page ${result.page} of ${pages}`
    : `${result.hits.length} ${result.hits.length === 1 ? "result" : "results"}`;
  return (
    <>
      <p role="status" className="mb-2 text-caption text-kh-text-muted">{countLabel}</p>
      {/* Keep the rows in the initial HTML. The list hydrates from its data
          instead of a second copy of the markup and controls for every hit. */}
      <SearchResultList
        terms={result.terms}
        includeArchived={model.includeArchived}
        hits={result.hits.map(hit => ({
          documentId: hit.documentId, sourceId: hit.sourceId, workspaceId: hit.workspaceId,
          title: hit.title, pageIcon: hit.pageIcon, sourceName: hit.sourceName,
          sourcePath: hit.sourcePath, folderPath: hit.folderPath, status: hit.status,
          updatedAt: hit.updatedAt, archivedSource: archivedSources.has(hit.sourceId),
          snippet: plainSearchSnippet(hit.snippet, hit.snippetClipped, result.terms),
        }))}
      />
      {(result.page > 1 || hasNextPage) && (
        <nav aria-label="Search pages" className="mt-4 flex gap-3 text-body">
          {result.page > 1 && <Link className={buttonClasses({ variant: "secondary" })} href={pageHref(model, result.page - 1)}>Previous</Link>}
          {hasNextPage && <Link className={buttonClasses({ variant: "secondary" })} href={pageHref(model, result.page + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}
