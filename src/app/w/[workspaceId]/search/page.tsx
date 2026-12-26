import { workspaceLandingHref } from "@/lib/workspace-landing";
import { SavedSearches } from "@/components/search/saved-searches";
import { SearchForm } from "@/components/search/search-form";
import { SearchResults } from "@/components/search/search-results";
import { firstSearchParam, type SearchParamValue } from "@/lib/search-params";
import { getSearchPageModel } from "@/server/search-read";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Search" };

export default async function WorkspaceSearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams?: Promise<{
    path?: SearchParamValue; from?: SearchParamValue; to?: SearchParamValue; offset?: SearchParamValue; sort?: SearchParamValue;
    q?: SearchParamValue;
    scope?: SearchParamValue;
    source?: SearchParamValue;
    archived?: SearchParamValue;
    page?: SearchParamValue;
  }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const q = firstSearchParam(query?.q);
  const scope = firstSearchParam(query?.scope);
  const source = firstSearchParam(query?.source);
  const archived = firstSearchParam(query?.archived);
  const page = firstSearchParam(query?.page);
  const parsedPage = Number.parseInt(page ?? "1", 10);
  const model = await getSearchPageModel(workspaceId, {
    path: firstSearchParam(query?.path), from: firstSearchParam(query?.from), to: firstSearchParam(query?.to), offset: firstSearchParam(query?.offset), sort: firstSearchParam(query?.sort),
    q: q ?? "",
    scope: scope === "all" ? "all" : "workspace",
    sourceId: source ? source : null,
    includeArchived: archived === "1",
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  });
  return (
    <div className="kh-page pb-6">
      <PageHeader location={model.workspaceName} locationHref={workspaceLandingHref({ id: workspaceId, type: model.isPersonal ? "PERSONAL" : "TEAM" })} title="Search"
        actions={model.isPersonal ? <SavedSearches workspaceId={model.workspaceId} /> : null} />
      <div className="mt-6">
        <SearchForm
          workspaceId={model.workspaceId}
          q={model.q}
          scope={model.scope}
          sourceId={model.sourceId}
          includeArchived={model.includeArchived}
          filters={model}
          sources={model.sources}
          teamsEnabled={process.env.KM_TEAM_WORKSPACES_ENABLED === "true"}
        />
      </div>
      <div className="mt-6">
        <SearchResults model={model} />
      </div>
    </div>
  );
}
