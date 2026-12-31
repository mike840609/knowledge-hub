import type { AssetStorage, ImageReferenceRepository } from "@/modules/knowledge/ports/asset-storage";
import { DomainError } from "@/shared/domain/errors";
import { affectedRows, type QueryConnection, type DbRow } from "./shared";

export class MariaDbAssetStorage implements AssetStorage {
  constructor(private readonly connection: QueryConnection) {}

  async put(assetId: string, bytes: Uint8Array): Promise<void> {
    await this.connection.query("INSERT INTO knowledge_asset_blobs (asset_id, data) VALUES (?, ?)", [assetId, Buffer.from(bytes)]);
  }

  async get(assetId: string): Promise<Uint8Array | null> {
    const rows = await this.connection.query<{ data: Buffer }[]>("SELECT data FROM knowledge_asset_blobs WHERE asset_id = ?", [assetId]);
    return rows[0]?.data ?? null;
  }
}

export class MariaDbImageReferences implements ImageReferenceRepository {
  constructor(private readonly connection: QueryConnection) {}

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
      // Notes may have been renamed or archived between uploading a draft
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
  }

  async hasSavedReference(assetId: string) {
    const rows = await this.connection.query<DbRow[]>("SELECT 1 FROM knowledge_revision_assets WHERE asset_id = ? LIMIT 1", [assetId]);
    return rows.length > 0;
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
