import { recordOnboardingStep } from "@/server/onboarding-progress";
import { notFound } from "next/navigation";
import { loadWorkspaceNavigation, loadWorkspaceSourceHeaders, loadWorkspaceState } from "./knowledge-read";
import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import type { KnowledgeSearchResult } from "@/modules/knowledge/application/knowledge-search-service";
import { parseSearchFilters, hasSearchFilters, type SearchFilterInput } from "@/modules/knowledge/domain/search-filters";
import { SearchTimeoutError, ValidationError } from "@/modules/knowledge/domain/errors";
import { applicationServices } from "@/server/composition";
import { DomainError } from "@/shared/domain/errors";

const AUTHORIZATION_NOT_FOUND_CODES = ["WORKSPACE_NOT_FOUND", "WORKSPACE_ACCESS_DENIED", "INSUFFICIENT_WORKSPACE_CAPABILITY"];

export type SearchPageInput = SearchFilterInput & {
  q: string;
  sourceId: string | null;
  includeArchived: boolean;
  page: number;
};

export type SearchPageModel = SearchPageInput & {
  workspaceId: string;
  workspaceName: string;
  sources: SourceView[];
  result: KnowledgeSearchResult | null;
  timedOut: boolean;
  filterError?: string;
  isPersonal?: boolean;
  hasDocuments?: boolean;
};

/**
 * The only Web entry to search. Authorization order is fixed: trusted caller,
 * then Workspace visibility, then canSearch, and only then any content query.
 * Anything the caller may not see resolves to notFound(), matching the
 * existing settings read model.
 */
export async function getSearchPageModel(workspaceId: string, input: SearchPageInput, mode: "page" | "palette" = "page"): Promise<SearchPageModel> {
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  let workspace: { name: string; type?: string };
  try {
    const navigation = await loadWorkspaceNavigation(caller);
    const found = navigation.items.find((item) => item.id === workspaceId);
    if (!found) notFound();
    workspace = found;
    const { actions } = await loadWorkspaceState(caller, workspaceId);
    if (!actions.canSearch) notFound();
  } catch (error) {
    if (error instanceof DomainError && AUTHORIZATION_NOT_FOUND_CODES.includes(error.code)) notFound();
    throw error;
  }

  // The palette never displays filter choices or personal onboarding empty
  // states. Keep both workspace gates above, including personal ownership.
  const isPersonal = workspace.type === "PERSONAL";
  const emptyState = async () => mode === "page" && isPersonal
    ? { hasDocuments: await services.queries.hasDocumentsIncludingArchived(caller, workspaceId) }
    : {};

  async function loadResults() {
    try {
      const filters = parseSearchFilters(input);
      if (input.q.trim() === "" && !hasSearchFilters(filters) && !input.sourceId) {
        return { ...await emptyState(), result: null, timedOut: false };
      }
      const result = await services.search.search(caller, {
        ...input,
        scope: { kind: "workspace", workspaceId },
        locations: "full",
        ...(mode === "palette" ? { palette: true } : { countTotal: true }),
      });
      // A successful query can record progress while an empty page checks
      // whether it should offer the first-document prompt.
      const [presence] = await Promise.all([
        !result.hits.length && !result.tooLong ? emptyState() : {},
        input.q.trim() ? recordOnboardingStep(services.personalPreferences, caller, workspaceId, "search") : undefined,
      ]);
      return { ...presence, result, timedOut: false };
    } catch (error) {
      if (error instanceof ValidationError) return { result: null, timedOut: false, filterError: error.message };
      if (error instanceof SearchTimeoutError) return { result: null, timedOut: true };
      throw error;
    }
  }

  const [headers, results] = await Promise.all([
    mode === "palette" ? [] : loadWorkspaceSourceHeaders(caller, workspaceId, true),
    loadResults(),
  ]);
  const sources = input.includeArchived ? headers : headers.filter(source => source.status === "ACTIVE");
  return { ...input, workspaceId, workspaceName: workspace.name, isPersonal, sources, ...results };
}
