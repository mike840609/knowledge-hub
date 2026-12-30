import type { SourceEntry, SourceEntryType } from "@/modules/sources/domain/source-entry";
import type { EntryRepository } from "@/modules/sources/ports/entry-repository";
import type { QueryConnection, DbRow } from "./shared";
import { affectedRows, asDate, asNumber, asRequiredString, caseById, insertBatches, readByIds, UPDATE_ROWS, valueRows } from "./shared";

function mapEntry(row: DbRow): SourceEntry {
  return {
    id: String(row.id), sourceId: String(row.source_id), externalId: row.external_id === null ? null : String(row.external_id),
    sourcePath: String(row.source_path), entryType: String(row.entry_type) as SourceEntryType,
    contentHash: row.content_hash === null ? null : String(row.content_hash), documentId: row.document_id === null ? null : String(row.document_id),
    treeNodeId: row.tree_node_id === null || row.tree_node_id === undefined ? null : String(row.tree_node_id),
    status: String(row.status) as "ACTIVE" | "ARCHIVED", updatedBy: asRequiredString(row.updated_by, "source entry updated_by"),
    archivedBy: row.archived_by === null ? null : String(row.archived_by), archivedAt: row.archived_at === null ? null : asDate(row.archived_at),
    firstSeenAt: asDate(row.first_seen_at), lastSeenAt: asDate(row.last_seen_at),
  };
}

export class MariaDbEntryRepository implements EntryRepository {
  constructor(private readonly connection: QueryConnection) {}

  async findByDocumentIds(documentIds:string[]):Promise<SourceEntry[]>{
    const result:SourceEntry[]=[];const ids=[...new Set(documentIds)];
    for(let i=0;i<ids.length;i+=500){const batch=ids.slice(i,i+500);const rows=await this.connection.query<DbRow[]>(`SELECT * FROM source_entries WHERE document_id IN (${batch.map(()=>"?").join(",")})`,batch);result.push(...rows.map(mapEntry));}return result;
  }
  async countActiveDocuments(sourceId: string): Promise<number> {
    const rows=await this.connection.query<DbRow[]>("SELECT COUNT(*) AS count FROM source_entries WHERE source_id=? AND entry_type='DOCUMENT' AND status='ACTIVE'",[sourceId]);
    return asNumber(rows[0].count,"active document count");
  }

  async findBySourcePath(sourceId: string, sourcePath: string): Promise<SourceEntry | null> {
    // `source_path = ?` uses `idx_entries_source_path (source_id, source_path(255))`, and
    // `BINARY source_path = BINARY ?` preserves exact trailing-space comparison under PAD SPACE.
    const rows=await this.connection.query<DbRow[]>("SELECT * FROM source_entries WHERE source_id=? AND source_path=? AND BINARY source_path=BINARY ? LIMIT 1",[sourceId,sourcePath,sourcePath]);
    return rows[0]?mapEntry(rows[0]):null;
  }

  async findById(entryId: string): Promise<SourceEntry | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM source_entries WHERE id = ?", [entryId]);
    return rows[0] ? mapEntry(rows[0]) : null;
  }

  async findByIds(entryIds: readonly string[]): Promise<SourceEntry[]> {
    return (await readByIds(entryIds, (placeholders, batch) => this.connection.query<DbRow[]>(`SELECT * FROM source_entries WHERE id IN (${placeholders})`, batch))).map(mapEntry);
  }

  async findByExternalIds(sourceId: string, externalIds: readonly string[]): Promise<SourceEntry[]> {
    return (await readByIds(externalIds, (placeholders, batch) => this.connection.query<DbRow[]>(`SELECT * FROM source_entries WHERE source_id = ? AND external_id IN (${placeholders})`, [sourceId, ...batch]))).map(mapEntry);
  }

  async findByExternalId(sourceId: string, externalId: string): Promise<SourceEntry | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM source_entries WHERE source_id = ? AND external_id = ?", [sourceId, externalId]);
    return rows[0] ? mapEntry(rows[0]) : null;
  }

  async findByDocumentId(documentId: string): Promise<SourceEntry | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM source_entries WHERE document_id = ?", [documentId]);
    return rows[0] ? mapEntry(rows[0]) : null;
  }

  async findByTreeNodeId(treeNodeId: string): Promise<SourceEntry | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM source_entries WHERE tree_node_id = ?", [treeNodeId]);
    return rows[0] ? mapEntry(rows[0]) : null;
  }

  async insert(entry: SourceEntry): Promise<void> {
    await this.connection.query(
      `INSERT INTO source_entries (id, source_id, external_id, source_path, entry_type, content_hash, document_id, tree_node_id, status, updated_by, archived_by, archived_at, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [entry.id, entry.sourceId, entry.externalId, entry.sourcePath, entry.entryType, entry.contentHash, entry.documentId, entry.treeNodeId, entry.status, entry.updatedBy, entry.archivedBy, entry.archivedAt, entry.firstSeenAt, entry.lastSeenAt],
    );
  }

  async insertMany(entries: readonly SourceEntry[]): Promise<void> {
    for (const batch of insertBatches(entries)) {
      await this.connection.query(
        `INSERT INTO source_entries (id, source_id, external_id, source_path, entry_type, content_hash, document_id, tree_node_id, status, updated_by, archived_by, archived_at, first_seen_at, last_seen_at)
         VALUES ${valueRows(batch.length, 14)}`,
        batch.flatMap((entry) => [entry.id, entry.sourceId, entry.externalId, entry.sourcePath, entry.entryType, entry.contentHash, entry.documentId, entry.treeNodeId, entry.status, entry.updatedBy, entry.archivedBy, entry.archivedAt, entry.firstSeenAt, entry.lastSeenAt]),
      );
    }
  }

  async update(entry: SourceEntry): Promise<void> {
    await this.connection.query(
      `UPDATE source_entries SET external_id = ?, source_path = ?, entry_type = ?, content_hash = ?, document_id = ?, tree_node_id = ?, status = ?, updated_by = ?, archived_by = ?, archived_at = ?, last_seen_at = ? WHERE id = ?`,
      [entry.externalId, entry.sourcePath, entry.entryType, entry.contentHash, entry.documentId, entry.treeNodeId, entry.status, entry.updatedBy, entry.archivedBy, entry.archivedAt, entry.lastSeenAt, entry.id],
    );
  }

  async setExternalIds(changes: readonly { entryId: string; externalId: string }[], actorId: string, seenAt: Date): Promise<void> {
    for (const batch of insertBatches(changes, undefined, UPDATE_ROWS)) {
      const result = await this.connection.query(
        `UPDATE source_entries SET external_id = ${caseById(batch.length)}, updated_by = ?, last_seen_at = ? WHERE id IN (${batch.map(() => "?").join(", ")})`,
        [...batch.flatMap(({ entryId, externalId }) => [entryId, externalId]), actorId, seenAt, ...batch.map(({ entryId }) => entryId)],
      );
      if (affectedRows(result) !== batch.length) throw new Error("Source identity could not be updated.");
    }
  }

  async updateLocators(changes: readonly { entryId: string; sourcePath: string; contentHash: string | null }[], actorId: string, seenAt: Date): Promise<void> {
    for (const batch of insertBatches(changes, ({ sourcePath }) => Buffer.byteLength(sourcePath), UPDATE_ROWS)) {
      const result = await this.connection.query(
        `UPDATE source_entries SET source_path = ${caseById(batch.length)}, content_hash = ${caseById(batch.length)}, updated_by = ?, last_seen_at = ? WHERE id IN (${batch.map(() => "?").join(", ")})`,
        [...batch.flatMap(({ entryId, sourcePath }) => [entryId, sourcePath]), ...batch.flatMap(({ entryId, contentHash }) => [entryId, contentHash]), actorId, seenAt, ...batch.map(({ entryId }) => entryId)],
      );
      if (affectedRows(result) !== batch.length) throw new Error("Source path could not be updated.");
    }
  }

  async updateStatuses(sourceId: string, treeNodeIds: readonly string[], status: "ACTIVE" | "ARCHIVED", actorId: string, at: Date): Promise<void> {
    const change = status === "ARCHIVED" ? { sql: "archived_by = ?, archived_at = ?, last_seen_at = ?", values: [actorId, at, at] } : { sql: "archived_by = NULL, archived_at = NULL", values: [] };
    for (const batch of insertBatches(treeNodeIds)) {
      await this.connection.query(
        `UPDATE source_entries SET status = ?, updated_by = ?, ${change.sql} WHERE source_id = ? AND tree_node_id IN (${batch.map(() => "?").join(", ")}) AND status <> ?`,
        [status, actorId, ...change.values, sourceId, ...batch, status],
      );
    }
  }
}
