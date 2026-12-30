import type { AgentContextDocument } from "@/modules/knowledge/domain/agent-context";
import type { KnowledgeRevision, KnowledgeRevisionSummary } from "@/modules/knowledge/domain/revision";
import type { CurrentTitle, RevisionRepository } from "@/modules/knowledge/ports/revision-repository";
import type { QueryConnection, DbRow } from "./shared";
import { asDate, asJsonObject, asNumber, insertBatches, readByIds, valueRows } from "./shared";

function mapRevision(row: DbRow): KnowledgeRevision {
  return {
    history: { state: row.history_state === "WORKING" ? "WORKING" : "CHECKPOINT", activityId: row.history_activity_id ? String(row.history_activity_id) : null, windowStartedAt: row.history_window_started_at ? asDate(row.history_window_started_at) : null, name: row.version_name ? String(row.version_name) : null, reason: String(row.history_reason ?? "LEGACY") },
    id: String(row.id), documentId: String(row.document_id), revisionNo: asNumber(row.revision_no, "revision number"),
    title: String(row.title), markdown: String(row.markdown), metadata: asJsonObject(row.metadata, "metadata") as KnowledgeRevision["metadata"],
    contentHash: String(row.content_hash), createdBy: String(row.created_by), createdAt: asDate(row.created_at),
  };
}

function mapRevisionSummary(row: DbRow): KnowledgeRevisionSummary {
  return {
    history: { state: row.history_state === "WORKING" ? "WORKING" : "CHECKPOINT", activityId: row.history_activity_id ? String(row.history_activity_id) : null, windowStartedAt: row.history_window_started_at ? asDate(row.history_window_started_at) : null, name: row.version_name ? String(row.version_name) : null, reason: String(row.history_reason ?? "LEGACY") },
    id: String(row.id), revisionNo: asNumber(row.revision_no, "revision number"), createdAt: asDate(row.created_at),
  };
}

/** One `IN (?…)` batch per statement; well under MariaDB's placeholder limit. */
const REVISION_ID_CHUNK = 500;

function placeholders(count: number): string {
  return Array(count).fill("?").join(", ");
}

export class MariaDbRevisionRepository implements RevisionRepository {
  constructor(private readonly connection: QueryConnection) {}

  async insert(revision: KnowledgeRevision): Promise<void> {
    const h = revision.history;
    await this.connection.query(
      `INSERT INTO knowledge_revisions (id, document_id, revision_no, title, markdown, metadata, content_hash, created_by, created_at,
        history_state, history_activity_id, history_window_started_at, version_name, history_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [revision.id, revision.documentId, revision.revisionNo, revision.title, revision.markdown, JSON.stringify(revision.metadata), revision.contentHash, revision.createdBy, revision.createdAt,
        h?.state ?? "CHECKPOINT", h?.activityId ?? null, h?.windowStartedAt ?? null, h?.name ?? null, h?.reason ?? "LEGACY"],
    );
  }

  async markCheckpoint(id: string, reason: string, name?: string): Promise<void> {
    await this.connection.query(`UPDATE knowledge_revisions SET history_state='CHECKPOINT', history_activity_id=COALESCE(history_activity_id,id), history_window_started_at=COALESCE(history_window_started_at,created_at), history_reason=CASE WHEN version_name IS NULL THEN ? ELSE history_reason END, version_name=COALESCE(?,version_name) WHERE id=?`, [reason,name ?? null,id]);
  }

  async pruneWorking(documentId: string): Promise<void> {
    try {
      await this.connection.query(`DELETE r FROM knowledge_revisions r
        WHERE r.document_id=? AND r.history_state='WORKING'
        AND NOT EXISTS (SELECT 1 FROM knowledge_documents d WHERE d.id=r.document_id AND d.current_revision_id=r.id)
        AND NOT EXISTS (SELECT 1 FROM knowledge_link_index l WHERE l.revision_id=r.id)
        AND NOT EXISTS (SELECT 1 FROM document_review_threads t WHERE t.created_revision_id=r.id)
        AND NOT EXISTS (SELECT 1 FROM document_read_progress p WHERE p.revision_id=r.id)
        AND NOT EXISTS (SELECT 1 FROM sync_run_changes c WHERE c.before_revision_id=r.id)
        AND NOT EXISTS (SELECT 1 FROM sync_run_changes c WHERE c.after_revision_id=r.id)`, [documentId]);
    } catch (error) {
      // A concurrent reader can acquire a reference after the exclusion check.
      // Its foreign key wins; defer optional cleanup until the next save.
      if ((error as { errno?: number }).errno !== 1451) throw error;
    }
  }

  async insertMany(revisions: readonly KnowledgeRevision[]): Promise<void> {
    const sized = revisions.map((revision) => ({ revision, metadata: JSON.stringify(revision.metadata) }));
    const bytes = ({ revision, metadata }: (typeof sized)[number]) => Buffer.byteLength(revision.markdown) + Buffer.byteLength(revision.title) + Buffer.byteLength(metadata);
    for (const batch of insertBatches(sized, bytes)) {
      await this.connection.query(
        `INSERT INTO knowledge_revisions (id, document_id, revision_no, title, markdown, metadata, content_hash, created_by, created_at)
         VALUES ${valueRows(batch.length, 9)}`,
        batch.flatMap(({ revision, metadata }) => [revision.id, revision.documentId, revision.revisionNo, revision.title, revision.markdown, metadata, revision.contentHash, revision.createdBy, revision.createdAt]),
      );
    }
  }

  async findById(id: string): Promise<KnowledgeRevision | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM knowledge_revisions WHERE id = ?", [id]);
    return rows[0] ? mapRevision(rows[0]) : null;
  }

  async findByIds(ids: readonly string[]): Promise<KnowledgeRevision[]> {
    const revisions: KnowledgeRevision[] = [];
    for (let start = 0; start < ids.length; start += REVISION_ID_CHUNK) {
      const batch = ids.slice(start, start + REVISION_ID_CHUNK);
      const rows = await this.connection.query<DbRow[]>(
        `SELECT * FROM knowledge_revisions WHERE id IN (${placeholders(batch.length)})`,
        [...batch],
      );
      revisions.push(...rows.map(mapRevision));
    }
    return revisions;
  }

  async loadContextDocuments(workspaceId: string, documentIds: readonly string[], maxMarkdownBytes: number): Promise<AgentContextDocument[] | null> {
    if (!documentIds.length) return [];
    // READ COMMITTED: measure and read the same saved revisions in one
    // statement. Only keys and lengths pass through the window. Even a
    // selection of 20 large files never sends their bodies past the limit.
    const rows = await this.connection.query<DbRow[]>(
      `SELECT selected.document_id, selected.source_id, s.name AS source_name, e.source_path,
              r.id, r.revision_no, r.title, r.created_at,
              CASE WHEN selected.body_bytes <= ? THEN r.markdown END AS markdown
       FROM (
         SELECT d.id AS document_id, d.source_id, r.id AS revision_id,
                SUM(OCTET_LENGTH(r.markdown)) OVER () AS body_bytes
         FROM knowledge_documents d
         JOIN knowledge_sources s ON s.id = d.source_id
         JOIN knowledge_tree_nodes n ON n.document_id = d.id AND n.source_id = s.id
         JOIN knowledge_revisions r ON r.id = d.current_revision_id AND r.document_id = d.id
         WHERE s.workspace_id = ? AND s.status = 'ACTIVE' AND d.status = 'ACTIVE' AND n.status = 'ACTIVE'
           AND d.id IN (${placeholders(documentIds.length)})
       ) selected
       JOIN knowledge_revisions r ON r.id = selected.revision_id
       JOIN knowledge_sources s ON s.id = selected.source_id
       LEFT JOIN source_entries e ON e.source_id = selected.source_id AND e.document_id = selected.document_id`,
      [maxMarkdownBytes, workspaceId, ...documentIds],
    );
    if (rows.some(row => row.markdown === null)) return null;
    return rows.map(row => ({
      documentId: String(row.document_id), sourceId: String(row.source_id), sourceName: String(row.source_name),
      sourcePath: row.source_path === null ? null : String(row.source_path),
      revisionId: String(row.id), revisionNo: asNumber(row.revision_no, "revision number"),
      title: String(row.title), markdown: String(row.markdown), updatedAt: asDate(row.created_at),
    }));
  }

  async findCurrent(documentId: string): Promise<KnowledgeRevision | null> {
    const rows = await this.connection.query<DbRow[]>(
      `SELECT r.* FROM knowledge_revisions r
       INNER JOIN knowledge_documents d ON d.current_revision_id = r.id AND r.document_id = d.id
       WHERE d.id = ?`,
      [documentId],
    );
    return rows[0] ? mapRevision(rows[0]) : null;
  }

  async listCurrentTitles(documentIds: readonly string[]): Promise<CurrentTitle[]> {
    const rows = await readByIds(documentIds, (ids, batch) => this.connection.query<DbRow[]>(
      `SELECT d.id AS document_id, d.source_id, r.title FROM knowledge_documents d
       INNER JOIN knowledge_revisions r ON r.id = d.current_revision_id AND r.document_id = d.id
       WHERE d.id IN (${ids})`,
      batch,
    ));
    return rows.map(row => ({ documentId: String(row.document_id), sourceId: String(row.source_id), title: String(row.title) }));
  }

  async findByRevisionNo(documentId: string, revisionNo: number): Promise<KnowledgeRevision | null> {
    const rows = await this.connection.query<DbRow[]>(
      "SELECT * FROM knowledge_revisions WHERE document_id = ? AND revision_no = ?",
      [documentId, revisionNo],
    );
    return rows[0] ? mapRevision(rows[0]) : null;
  }

  async findNumber(documentId: string, revisionId: string): Promise<number | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT revision_no FROM knowledge_revisions WHERE id = ? AND document_id = ?", [revisionId, documentId]);
    return rows[0] ? asNumber(rows[0].revision_no, "revision number") : null;
  }

  async listByDocument(documentId: string): Promise<KnowledgeRevision[]> {
    const rows = await this.connection.query<DbRow[]>(
      "SELECT r.* FROM knowledge_revisions r WHERE r.document_id = ? AND (r.history_state = 'CHECKPOINT' OR EXISTS (SELECT 1 FROM knowledge_documents d WHERE d.id=r.document_id AND d.current_revision_id=r.id)) ORDER BY r.revision_no ASC",
      [documentId],
    );
    return rows.map(mapRevision);
  }

  async listSummariesByDocument(documentId: string): Promise<KnowledgeRevisionSummary[]> {
    const rows = await this.connection.query<DbRow[]>(
      `SELECT r.id, r.revision_no, r.created_at,
              r.history_state, r.history_activity_id, r.history_window_started_at,
              r.version_name, r.history_reason
       FROM knowledge_revisions r
       WHERE r.document_id = ?
         AND (r.history_state = 'CHECKPOINT' OR EXISTS (
           SELECT 1 FROM knowledge_documents d WHERE d.id = r.document_id AND d.current_revision_id = r.id
         ))
       ORDER BY r.revision_no ASC`,
      [documentId],
    );
    return rows.map(mapRevisionSummary);
  }

  async nextRevisionNumbers(documentIds: readonly string[]): Promise<Map<string, number>> {
    const rows = await readByIds(documentIds, (ids, batch) => this.connection.query<DbRow[]>(
      `SELECT document_id, MAX(revision_no) + 1 AS next_no FROM knowledge_revisions WHERE document_id IN (${ids}) GROUP BY document_id`,
      batch,
    ));
    return new Map(rows.map(row => [String(row.document_id), asNumber(row.next_no, "next revision number")]));
  }

  async nextRevisionNumber(documentId: string): Promise<number> {
    const rows = await this.connection.query<DbRow[]>("SELECT COALESCE(MAX(revision_no), 0) + 1 AS next_no FROM knowledge_revisions WHERE document_id = ?", [documentId]);
    const next = asNumber(rows[0]?.next_no, "next revision number");
    if (next < 1) throw new Error("Revision number overflow.");
    return next;
  }
}
