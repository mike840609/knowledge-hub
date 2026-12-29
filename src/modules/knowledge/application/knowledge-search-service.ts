import { readAsCaller, syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { evaluateWorkspaceCapabilities } from "@/modules/workspaces/application/workspace-authorization";
import type { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { parseSearchFilters, hasSearchFilters, type SearchFilterInput } from "../domain/search-filters";
import { parseSearchQuery, searchPhrase } from "../domain/search-query";
import type { KnowledgeSearchRow } from "../ports/knowledge-search-repository";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";

export const SEARCH_PAGE_SIZE = 20;
const PALETTE_SIZE = 8;
export const SEARCH_MAX_PAGE = 50;

export type SearchScope = { kind: "workspace"; workspaceId: string } | { kind: "all" };

export type KnowledgeSearchInput = SearchFilterInput & {
  q: string;
  scope: SearchScope;
  sourceId?: string | null;
  includeArchived?: boolean;
  page?: number;
  /** A fixed first page with no pagination or lookahead. */
  palette?: boolean;
  /** Also count every match, for a page that says how many there are. */
  countTotal?: boolean;
  /** The agent API needs imported paths. Web results also show Hub folders. */
  locations?: "source" | "full";
};

export type KnowledgeSearchResult = {
  terms: string[];
  hits: KnowledgeSearchRow[];
  page: number;
  hasNext: boolean;
  tooLong: boolean;
  /** Every match, under the same authorization; only with `countTotal`, and not on a page past the last. */
  total?: number;
};

/**
 * Phase 4 spec §5. A keyword match IS a read: a hit proves the document
 * contains the term, so matching only ever happens inside Workspaces where
 * the caller holds document.read. Discover-only Workspaces contribute no
 * hits, no counts and no names.
 */
export class KnowledgeSearchService {
  constructor(
    private readonly unitOfWork: KnowledgeUnitOfWork,
    private readonly workspaces: WorkspaceQueryService,
  ) {}

  async search(caller: CallerContext, input: KnowledgeSearchInput): Promise<KnowledgeSearchResult> {
    const parsed = parseSearchQuery(input.q);
    const filters = parseSearchFilters(input);
    const page = input.palette ? 1 : Math.min(Math.max(input.page ?? 1, 1), SEARCH_MAX_PAGE);
    const includeArchived = input.includeArchived ?? false;
    if (parsed.tooLong || (parsed.terms.length === 0 && !hasSearchFilters(filters) && !input.sourceId)) {
      return { terms: parsed.terms, hits: [], page, hasNext: false, tooLong: parsed.tooLong };
    }
    // The accessible list is read outside the search unit of work, exactly as
    // the existing read models do; capabilities are then re-checked per row.
    const accessible = input.scope.kind === "all" ? await this.workspaces.listWorkspaces(caller) : [];
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const workspaceIds = input.scope.kind === "workspace"
        ? await scopedWorkspace(repositories, caller, input.scope.workspaceId)
        : await readableWorkspaces(
            repositories,
            caller,
            accessible.filter((workspace) => includeArchived || workspace.lifecycleState !== "ARCHIVED").map((workspace) => workspace.id),
          );
      const rows = await repositories.search.search({
        terms: parsed.terms,
        phrase: searchPhrase(input.q),
        filters,
        workspaceIds,
        sourceId: input.sourceId ?? null,
        includeArchived,
        limit: input.palette ? PALETTE_SIZE : SEARCH_PAGE_SIZE + 1,
        offset: (page - 1) * SEARCH_PAGE_SIZE,
        ...(input.countTotal ? { countTotal: true } : {}),
        ...(input.locations ? { locations: input.locations } : {}),
      });
      const total = rows[0]?.total;
      const pageRows = rows.slice(0, input.palette ? PALETTE_SIZE : SEARCH_PAGE_SIZE);
      // The extra hit only answers hasNext. File paths and root documents
      // need no ancestry read. All remaining paths share this connection.
      const nested = pageRows.filter(hit => hit.needsFolderPath);
      const chains = nested.length ? await repositories.tree.listDocumentChains(nested) : null;
      const hits = pageRows.map(({ needsFolderPath, ...row }) => {
        if (!needsFolderPath) return row;
        const path = chains?.get(row.documentId)
          ?.filter(node => node.nodeType === "FOLDER" && (includeArchived || node.status === "ACTIVE"))
          .reverse().map(node => node.name).filter(Boolean).join(" › ");
        return path ? { ...row, folderPath: path } : row;
      });
      return {
        terms: parsed.terms,
        filters,
        ...(total === undefined ? {} : { total }),
        hits,
        page,
        hasNext: !input.palette && rows.length > SEARCH_PAGE_SIZE,
        tooLong: false,
      };
    });
  }
}

/** Undiscoverable -> not found; discoverable but unreadable -> access denied. */
async function scopedWorkspace(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  workspaceId: string,
): Promise<string[]> {
  await repositories.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
  return [workspaceId];
}

async function readableWorkspaces(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  candidateIds: readonly string[],
): Promise<string[]> {
  const readable: string[] = [];
  for (const workspaceId of candidateIds) {
    const capabilities = await evaluateWorkspaceCapabilities(repositories, caller, workspaceId);
    if (capabilities.has("document.read")) readable.push(workspaceId);
  }
  return readable;
}
