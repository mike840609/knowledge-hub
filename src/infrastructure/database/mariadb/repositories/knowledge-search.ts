import { searchTitleRank } from "./search-title-rank";
import { hasSearchFilters } from "@/modules/knowledge/domain/search-filters";
import { SearchTimeoutError } from "@/modules/knowledge/domain/errors";
import { toLikePattern, toPhrasePattern } from "@/modules/knowledge/domain/search-query";
import type {
  KnowledgeSearchCriteria,
  KnowledgeSearchRepository,
  KnowledgeSearchMatch,
} from "@/modules/knowledge/ports/knowledge-search-repository";
import type { DbRow, QueryConnection } from "./shared";
import { asDate, asRequiredString } from "./shared";

/** MariaDB reports a max_statement_time interruption as errno 1969. */
const SEARCH_TIMEOUT_ERRNO = 1969;
const SEARCH_TIMEOUT_SECONDS = 5;
const SNIPPET_LENGTH = 160;
const SNIPPET_LEAD = 60;

function mapRow(row: DbRow): KnowledgeSearchMatch {
  // MariaDB counts Unicode characters. One lookahead character tells us
  // whether the window ends early, without reading the length of a LONGTEXT.
  const window = [...String(row.snippet ?? "")];
  const rawSnippet = window.slice(0, SNIPPET_LENGTH).join("");
  return {
    snippetClipped: { start: Number(row.anchor_at) > SNIPPET_LEAD + 1, end: window.length > SNIPPET_LENGTH },
    documentId: String(row.document_id),
    sourceId: String(row.source_id),
    workspaceId: String(row.workspace_id),
    title: asRequiredString(row.title, "search title"),
    titleRank: Number(row.title_hits ?? 0),
    pageIcon: row.page_icon === null || row.page_icon === undefined ? null : String(row.page_icon),
    sourceName: asRequiredString(row.source_name, "search source name"),
    ...(row.source_path != null ? { sourcePath: String(row.source_path) } : Number(row.has_parent) === 1 ? { needsFolderPath: true } : {}),
    workspaceName: asRequiredString(row.workspace_name, "search workspace name"),
    // A block link's target is an HTML comment; no result copy or API consumer should show it.
    snippet: rawSnippet.replace(/<!--[\s\S]*?-->/g, " "),
    status: String(row.status) as "ACTIVE" | "ARCHIVED",
    updatedAt: asDate(row.updated_at),
    ...(row.total === undefined ? {} : { total: Number(row.total) }),
  };
}

function isTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && "errno" in error
    && Number((error as { errno: unknown }).errno) === SEARCH_TIMEOUT_ERRNO;
}

/**
 * Only evaluated on the bounded page. Prefer a passage containing the
 * whole query. Otherwise show why the body matched when a title already
 * explains the first term. At most one fallback branch reads the body.
 */
function snippetAnchor(terms: readonly string[], parameters: unknown[]): string {
  const body = "anchor_r.markdown COLLATE utf8mb4_unicode_ci";
  const position = (term: string) => {
    const quoted = term.includes(" ");
    parameters.push(quoted ? toPhrasePattern(term) : term);
    return quoted ? `REGEXP_INSTR(${body}, ?)` : `LOCATE(?, ${body})`;
  };
  if (terms.length === 1) return position(terms[0]);
  const phrase = terms.join(" ");
  const fits = [...phrase].length <= SNIPPET_LENGTH - SNIPPET_LEAD;
  if (fits) parameters.push(phrase);
  const title = "anchor_r.title COLLATE utf8mb4_unicode_ci";
  const branches = terms.map(term => {
    parameters.push(toLikePattern(term));
    let absent = `${title} NOT LIKE ? ESCAPE '!'`;
    if (term.includes(" ")) {
      parameters.push(toPhrasePattern(term));
      absent += ` AND ${title} NOT REGEXP ?`;
    }
    return `WHEN ${absent} THEN ${position(term)}`;
  });
  const fallback = `CASE ${branches.join(" ")} ELSE ${position(terms[0])} END`;
  return fits ? `COALESCE(NULLIF(LOCATE(?, ${body}), 0), ${fallback})` : fallback;
}

export class MariaDbKnowledgeSearchRepository implements KnowledgeSearchRepository {
  constructor(private readonly connection: QueryConnection) {}

  /**
   * Spec §6.2. One statement: the tree-node join reproduces the Knowledge
   * Tree's default visibility (uq_tree_one_document keeps it row-preserving),
   * and the snippet is computed in the same pass so no second query is needed.
   */
  async search(criteria: KnowledgeSearchCriteria): Promise<KnowledgeSearchMatch[]> {
    if (criteria.workspaceIds.length === 0 || (criteria.terms.length === 0 && !criteria.sourceId && !(criteria.filters && hasSearchFilters(criteria.filters)))) return [];
    const anchor = criteria.terms.length > 0;
    const parameters: unknown[] = anchor ? [SNIPPET_LEAD, SNIPPET_LENGTH + 1] : [SNIPPET_LENGTH + 1];
    const place = anchor ? snippetAnchor(criteria.terms, parameters) : "";
    const titleHits = criteria.filters && criteria.filters.sort !== "relevance" ? "0"
      : searchTitleRank("r.title", criteria.terms, criteria.phrase ?? criteria.terms.join(" "), parameters);
    parameters.push(...criteria.workspaceIds);
    parameters.push(criteria.includeArchived ? 1 : 0);
    parameters.push(criteria.sourceId === null ? 1 : 0, criteria.sourceId);
    const termClauses = criteria.terms.map((term, index) => {
      const pattern = toLikePattern(term);
      const matches = ["r.title COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!'"];
      // After the first term narrows the set, a byte match can skip another
      // Unicode scan of a long body. A miss still needs case, width and accent
      // folding. Avoid paying for both scans on single terms and initial misses.
      if (index > 0) matches.push("r.markdown LIKE BINARY ? ESCAPE '!'");
      matches.push("r.markdown COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!'");
      parameters.push(...matches.map(() => pattern));
      if (term.includes(" ")) {
        // Match a wrapped or indented phrase without rewriting every body.
        const wrapped = toPhrasePattern(term);
        matches.push("r.title COLLATE utf8mb4_unicode_ci REGEXP ?", "r.markdown COLLATE utf8mb4_unicode_ci REGEXP ?");
        parameters.push(wrapped, wrapped);
      }
      return `(${matches.join(" OR ")})`;
    });
    const filterClauses: string[] = [];
    if (criteria.filters?.path) {
      const literal = toLikePattern(criteria.filters.path).slice(1, -1);
      filterClauses.push("EXISTS (SELECT 1 FROM source_entries e WHERE e.document_id = d.id AND e.source_id = d.source_id AND (e.source_path = ? OR e.source_path LIKE ? ESCAPE '!'))");
      parameters.push(criteria.filters.path, `${literal}/%`);
    }
    if (criteria.filters?.updatedFrom) { filterClauses.push("r.created_at >= ?"); parameters.push(criteria.filters.updatedFrom); }
    if (criteria.filters?.updatedBefore) { filterClauses.push("r.created_at < ?"); parameters.push(criteria.filters.updatedBefore); }
    const order = criteria.filters?.sort === "newest" ? "r.created_at DESC, d.id ASC" : criteria.filters?.sort === "oldest" ? "r.created_at ASC, d.id ASC" : "title_hits DESC, r.created_at DESC, d.id ASC";
    // The window count materializes every match. Keep the three potentially
    // wide names and any TEXT path out of that temporary table. The current
    // revision supplies the title when we read the bounded page of snippets.
    const outerOrder = criteria.filters?.sort === "newest" ? "matched.updated_at DESC, matched.document_id ASC" : criteria.filters?.sort === "oldest" ? "matched.updated_at ASC, matched.document_id ASC" : "matched.title_hits DESC, matched.updated_at DESC, matched.document_id ASC";
    parameters.push(criteria.limit, criteria.offset);
    const page = `SELECT d.id AS document_id, d.source_id AS source_id, d.current_revision_id AS current_revision_id,
               s.workspace_id AS workspace_id, d.page_icon AS page_icon, d.status AS status, r.created_at AS updated_at,
               ${criteria.locations === "full" ? "n.parent_id IS NOT NULL AS has_parent," : ""}
               (${titleHits}) AS title_hits${criteria.countTotal ? ", COUNT(*) OVER () AS total" : ""}
        FROM knowledge_documents d
        JOIN knowledge_revisions r ON r.id = d.current_revision_id
        JOIN knowledge_tree_nodes n ON n.document_id = d.id
        JOIN knowledge_sources s ON s.id = d.source_id
        WHERE s.workspace_id IN (${criteria.workspaceIds.map(() => "?").join(", ")})
          AND (? = 1 OR (d.status = 'ACTIVE' AND s.status = 'ACTIVE' AND n.status = 'ACTIVE'))
          AND (? = 1 OR d.source_id = ?)
          ${[...termClauses, ...filterClauses].map(clause => `AND ${clause}`).join("\n          ")}
        ORDER BY ${order}
        LIMIT ? OFFSET ?`;
    // The second LIMIT keeps MariaDB from merging the derived table into
    // the projection and evaluating LOCATE or REGEXP_INSTR again. It holds
    // only the bounded page and its offsets. Filter-only searches skip it.
    const located = anchor ? `
        SELECT results.*, ${place} AS anchor_at
        FROM (${page}) results
        JOIN knowledge_revisions anchor_r ON anchor_r.id = results.current_revision_id
        LIMIT ?` : page;
    if (anchor) parameters.push(criteria.limit);
    const sql = `SET STATEMENT max_statement_time=${SEARCH_TIMEOUT_SECONDS} FOR
      SELECT matched.document_id, matched.source_id, matched.workspace_id, body_r.title, matched.page_icon,
             page_s.name AS source_name, w.name AS workspace_name, matched.status, matched.updated_at,
             ${criteria.locations === "full" ? "matched.has_parent," : ""}
             ${criteria.locations ? "e.source_path," : ""}
             ${anchor ? "matched.anchor_at" : "0 AS anchor_at"},
             SUBSTRING(body_r.markdown, ${anchor ? "GREATEST(matched.anchor_at - ?, 1)" : "1"}, ?) AS snippet,
             matched.title_hits AS title_hits${criteria.countTotal ? ", matched.total AS total" : ""}
      FROM (${located}) matched
      JOIN knowledge_revisions body_r ON body_r.id = matched.current_revision_id
      JOIN knowledge_sources page_s ON page_s.id = matched.source_id
      JOIN workspaces w ON w.id = matched.workspace_id
      ${criteria.locations ? "LEFT JOIN source_entries e ON e.source_id = matched.source_id AND e.document_id = matched.document_id" : ""}
      ORDER BY ${outerOrder}`;
    try {
      const rows = await this.connection.query<DbRow[]>(sql, parameters);
      return rows.map(mapRow);
    } catch (error) {
      if (isTimeout(error)) throw new SearchTimeoutError();
      throw error;
    }
  }
}
