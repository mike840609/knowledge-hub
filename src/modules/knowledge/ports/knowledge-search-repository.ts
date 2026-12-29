/** Phase 4 spec §6.2: one row per matching Document, already scoped by the caller's readable Workspaces. */
export type KnowledgeSearchRow = {
  documentId: string;
  sourceId: string;
  workspaceId: string;
  title: string;
  /** Equal values tie on title relevance, including MariaDB's folded matches. */
  titleRank?: number;
  pageIcon: string | null;
  sourceName: string;
  folderPath?: string;
  sourcePath?: string | null;
  workspaceName: string;
  snippet: string;
  /** Whether `snippet` was cut out of a longer body at either end, so a reader can mark the cut. */
  snippetClipped?: { start: boolean; end: boolean };
  status: "ACTIVE" | "ARCHIVED";
  updatedAt: Date;
  /** How many documents match in all, the same on every row; only with `countTotal`. */
  total?: number;
};

export type KnowledgeSearchCriteria = {
  /** Already parsed and de-duplicated; every term must match (AND). */
  terms: readonly string[];
  /** The query before term deduplication and truncation, for title ranking only. */
  phrase?: string;
  filters?: import("../domain/search-filters").SearchFilters;
  /** Workspaces the caller may READ. An empty list must produce no rows. */
  workspaceIds: readonly string[];
  sourceId: string | null;
  includeArchived: boolean;
  limit: number;
  offset: number;
  countTotal?: boolean;
  /** Read imported paths. In full mode, also identify hits needing folder breadcrumbs. */
  locations?: "source" | "full";
};

/** A parent is relevant only for a document without an imported path. */
export type KnowledgeSearchMatch = KnowledgeSearchRow & { needsFolderPath?: true };

export interface KnowledgeSearchRepository {
  search(criteria: KnowledgeSearchCriteria): Promise<KnowledgeSearchMatch[]>;
}
