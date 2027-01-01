import type { ImageSizes } from "@/lib/image-sizes";
import type { AssetStorage, ImageCopy, ImageReferenceRepository } from "@/modules/knowledge/ports/asset-storage";
import { USE_NOTED_HOURS } from "@/modules/sources/domain/image-use";
import { DomainError } from "@/shared/domain/errors";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { affectedRows, type QueryConnection, type DbRow } from "./shared";

/** The days an unused image is kept are counted from its last use, so noting that twice a day is enough. */
const USED_RECENTLY = `NOW(6) - INTERVAL ${USE_NOTED_HOURS} HOUR`;

export class MariaDbAssetStorage implements AssetStorage {
  constructor(private readonly connection: QueryConnection) {}

  async put(assetId: string, bytes: Uint8Array): Promise<void> {
    await this.connection.query("INSERT INTO knowledge_asset_blobs (asset_id, data) VALUES (?, ?)", [assetId, Buffer.from(bytes)]);
  }

  async putCopies(assetId: string, copies: readonly ImageCopy[]): Promise<void> {
    for (const { width, height, bytes } of copies) {
      await this.connection.query(
        `INSERT INTO knowledge_asset_copies (asset_id, width, height, size_bytes, data) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE asset_id = asset_id`, [assetId, width, height, bytes.byteLength, Buffer.from(bytes)],
      );
    }
  }

  async get(assetId: string, width?: number): Promise<Uint8Array | null> {
    if (width !== undefined) {
      const copies = await this.connection.query<{ data: Buffer }[]>("SELECT data FROM knowledge_asset_copies WHERE asset_id = ? AND width = ?", [assetId, width]);
      if (copies[0]) return copies[0].data;
    }
    const rows = await this.connection.query<{ data: Buffer }[]>("SELECT data FROM knowledge_asset_blobs WHERE asset_id = ?", [assetId]);
    return rows[0]?.data ?? null;
  }
}

export class MariaDbImageReferences implements ImageReferenceRepository {
  constructor(private readonly connection: QueryConnection) {}

  async copyOwnedUploads(sourceId: string, authorId: string, assetIds: readonly string[]) {
    // Save a copy always goes to Notes. The destination source is already
    // locked. Keep its uploads independent, including when the original
    // was a draft in Agent Documents, without fetching blobs into Node.
    const replacements = new Map<string, string>();
    const copied = new Map<string, string>();
    for (let start = 0; start < assetIds.length; start += 500) {
      const batch = assetIds.slice(start, start + 500);
      const rows = await this.connection.query<{ id: string; source_path_hash: string; existing: string | null }[]>(
        `SELECT a.id, a.source_path_hash, prior.id AS existing FROM knowledge_assets a
         JOIN knowledge_sources original ON original.id = a.source_id AND original.ownership = 'HUB_MANAGED'
         JOIN knowledge_sources dest ON dest.id = ? AND dest.workspace_id = original.workspace_id
         LEFT JOIN knowledge_assets prior ON prior.source_id = dest.id AND prior.source_path_hash = a.source_path_hash
           AND prior.uploaded_by = a.uploaded_by AND prior.content_hash = a.content_hash
         WHERE a.source_id <> dest.id AND a.uploaded_by = ? AND a.mime_type = 'image/webp'
           AND a.id IN (${batch.map(() => "?").join(", ")})`,
        [sourceId, authorId, ...batch],
      );
      for (const row of rows) {
        let id = row.existing ?? copied.get(row.source_path_hash);
        if (!id) {
          id = uuidv7();
          await this.connection.query(
            `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, content_hash, metadata, created_at, updated_at, uploaded_by)
             SELECT ?, ?, source_path, source_path_hash, mime_type, content_hash, metadata, NOW(6), NOW(6), uploaded_by
             FROM knowledge_assets WHERE id = ?`, [id, sourceId, row.id],
          );
          const result = await this.connection.query(
            "INSERT INTO knowledge_asset_blobs (asset_id, data) SELECT ?, data FROM knowledge_asset_blobs WHERE asset_id = ?", [id, row.id],
          );
          if (!affectedRows(result)) throw new DomainError("ASSET_NOT_FOUND", "Image unavailable.");
          await this.connection.query(
            `INSERT INTO knowledge_asset_copies (asset_id, width, height, size_bytes, data)
             SELECT ?, width, height, size_bytes, data FROM knowledge_asset_copies WHERE asset_id = ?`, [id, row.id],
          );
          copied.set(row.source_path_hash, id);
        }
        replacements.set(row.id, id);
      }
    }
    return replacements;
  }

  async attach(revisionId: string, sourceId: string, authorId: string, assetIds: readonly string[]) {
    // The source is locked by the Hub writer. A guessed id in pasted Markdown
    // cannot expose another user's private draft, or a different source.
    for (let start = 0; start < assetIds.length; start += 500) {
      const batch = assetIds.slice(start, start + 500);
      const result = await this.connection.query(
        `INSERT INTO knowledge_revision_assets (revision_id, asset_id)
         SELECT ?, a.id FROM knowledge_assets a
         WHERE a.source_id = ? AND a.uploaded_by IS NOT NULL AND a.id IN (${batch.map(() => "?").join(", ")})
           AND (a.uploaded_by = ? OR EXISTS (SELECT 1 FROM knowledge_revision_assets saved WHERE saved.asset_id = a.id))`,
        [revisionId, sourceId, ...batch, authorId],
      );
      if (affectedRows(result) === batch.length) continue;
      // Notes may have been archived between uploading a draft
      // and saving it. Tell the author about their own displaced uploads only.
      // Missing, foreign-workspace and other people's private ids stay opaque.
      const displaced = await this.connection.query<DbRow[]>(
        `SELECT 1 FROM knowledge_assets a
         JOIN knowledge_sources original ON original.id = a.source_id
         JOIN knowledge_sources dest ON dest.id = ? AND dest.workspace_id = original.workspace_id
         WHERE a.source_id <> dest.id AND a.uploaded_by = ?
           AND a.id IN (${batch.map(() => "?").join(", ")}) LIMIT 1`,
        [sourceId, authorId, ...batch],
      );
      if (displaced.length) {
        throw new DomainError("IMAGE_SOURCE_CHANGED",
          "An image belongs to a different source. Remove it and insert the image file again before saving.");
      }
    }
    // Only what was attached: an id written into a note says nothing about an image its author may not see.
    if (assetIds.length) await this.connection.query(
      `UPDATE knowledge_assets a JOIN knowledge_revision_assets ra ON ra.asset_id = a.id AND ra.revision_id = ?
       SET a.last_used_at = NOW(6) WHERE a.last_used_at < ${USED_RECENTLY}`, [revisionId]);
  }

  async markUsed(assetIds: readonly string[]) {
    for (let start = 0; start < assetIds.length; start += 500) {
      const batch = assetIds.slice(start, start + 500);
      await this.connection.query(
        `UPDATE knowledge_assets SET last_used_at = NOW(6)
         WHERE id IN (${batch.map(() => "?").join(", ")}) AND uploaded_by IS NOT NULL AND last_used_at < ${USED_RECENTLY}`, batch,
      );
    }
  }

  async markShown(assetId: string) {
    // Only a deletion or another mark holds the row for longer than a moment. Whoever wants to see the image waits for neither.
    await this.connection.query(
      `SET STATEMENT innodb_lock_wait_timeout=0 FOR
       UPDATE knowledge_assets SET last_used_at = NOW(6) WHERE id = ? AND last_used_at < ${USED_RECENTLY}`, [assetId]);
  }

  async hasSavedReference(assetId: string) {
    const rows = await this.connection.query<DbRow[]>("SELECT 1 FROM knowledge_revision_assets WHERE asset_id = ? LIMIT 1", [assetId]);
    return rows.length > 0;
  }

  async listSizes(revisionId: string) {
    const rows = await this.connection.query<{ id: string; width: string | null; height: string | null; copy: number | null }[]>(
      `SELECT a.id, JSON_VALUE(a.metadata, '$.width') AS width, JSON_VALUE(a.metadata, '$.height') AS height, c.width AS copy
       FROM knowledge_revision_assets ra
       JOIN knowledge_assets a ON a.id = ra.asset_id
       LEFT JOIN knowledge_asset_copies c ON c.asset_id = a.id
       WHERE ra.revision_id = ? ORDER BY a.id, c.width`, [revisionId],
    );
    const sizes: ImageSizes = {};
    for (const row of rows) {
      const width = Number(row.width), height = Number(row.height);
      // Without its real size an image is drawn as if nothing were known about it.
      if (!(width > 0 && height > 0)) continue;
      const size = sizes[row.id] ??= { width, height, copies: [] };
      if (row.copy !== null) size.copies = [...size.copies, row.copy];
    }
    return sizes;
  }

  async hasCurrentReference(assetId: string, documentId: string) {
    const rows = await this.connection.query<DbRow[]>(
      `SELECT 1 FROM knowledge_documents d
       JOIN knowledge_revision_assets ra ON ra.revision_id = d.current_revision_id
       JOIN knowledge_assets a ON a.id = ra.asset_id AND a.source_id = d.source_id
       WHERE d.id = ? AND d.status = 'ACTIVE' AND ra.asset_id = ?`, [documentId, assetId],
    );
    return rows.length > 0;
  }
}
