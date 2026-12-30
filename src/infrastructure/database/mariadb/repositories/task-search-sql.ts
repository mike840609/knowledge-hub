import { searchTitleRank } from "./search-title-rank";
import type { TaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import { buildTaskSearchLikePattern } from "@/modules/task-knowledge/domain/task-search-query";
import type { TaskSearchCursor } from "@/modules/task-knowledge/domain/task-search-cursor";

/** Scope is mandatory even though application service already checks My Space ownership. */
export function buildTaskSearchSql(
  workspaceId: string,
  ownerUserId: string,
  query: TaskSearchQuery,
  cursor: TaskSearchCursor | null,
  limit: number,
  order: "completed" | "relevance" = "completed",
): { sql: string; params: Array<string | number> } {
  const where: string[] = [
    "b.workspace_id = ? AND b.owner_user_id = ?",
    "t.lifecycle = ?",
  ];
  const params: Array<string | number> = [workspaceId, ownerUserId, query.lifecycle];
  if (query.agent) { where.push("p.agent = ?"); params.push(query.agent); }
  if (query.verification) { where.push("p.verification_status = ?"); params.push(query.verification); }
  if (query.fromEpochMs !== null) { where.push("p.completed_at_epoch_ms >= ?"); params.push(query.fromEpochMs); }
  if (query.beforeEpochMs !== null) { where.push("p.completed_at_epoch_ms < ?"); params.push(query.beforeEpochMs); }
  for (const term of query.terms) {
    where.push("(p.title COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!' OR p.search_body COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!')");
    const pattern = buildTaskSearchLikePattern(term);
    params.push(pattern, pattern);
  }
  if (cursor && order === "relevance") throw new Error("Task search cursors require completion order.");
  if (cursor) {
    where.push("(p.completed_at_epoch_ms < ? OR (p.completed_at_epoch_ms = ? AND t.id < ?))");
    params.push(cursor.completedAtEpochMs, cursor.completedAtEpochMs, cursor.taskResultId);
  }
  // Both the time-ordered list and ranked search can match thousands of
  // tasks. Sort the keys first so the two MEDIUMTEXT fields never enter
  // the sort's temporary table. Fetch only the selected latest revisions.
  const rankParams: string[] = [];
  const ranked = order === "relevance";
  const rank = ranked ? searchTitleRank("p.title", query.terms, query.q, rankParams) : "0";
  return {
    sql: `SET STATEMENT max_statement_time=5 FOR
      SELECT matched.task_result_id, matched.lifecycle, matched.latest_revision_no,
        matched.binding_label, matched.binding_status, matched.completed_at_epoch_ms,
        page.agent, page.verification_status, page.title, page.summary, page.search_body
      FROM (
        SELECT t.id AS task_result_id, t.lifecycle, t.latest_revision_no,
          b.label AS binding_label, b.status AS binding_status, p.completed_at_epoch_ms,
          ${rank} AS title_hits
        FROM task_results t
        JOIN task_export_bindings b ON b.id = t.binding_id
        JOIN task_result_search p ON p.task_result_id = t.id AND p.revision_no = t.latest_revision_no
        WHERE ${where.join(" AND ")}
        ORDER BY ${ranked ? "title_hits DESC, " : ""}p.completed_at_epoch_ms DESC, t.id DESC LIMIT ?
      ) matched
      JOIN task_result_search page ON page.task_result_id = matched.task_result_id AND page.revision_no = matched.latest_revision_no
      ORDER BY ${ranked ? "matched.title_hits DESC, " : ""}matched.completed_at_epoch_ms DESC, matched.task_result_id DESC`,
    params: [...rankParams, ...params, limit],
  };
}
