import { createHash } from "node:crypto";
import type { KnowledgeAsset } from "@/modules/sources/domain/asset";
import type { AssetRepository } from "@/modules/sources/ports/asset-repository";
import type { QueryConnection, DbRow } from "./shared";
import { asDate, asJsonObject, insertBatches, valueRows } from "./shared";

function mapAsset(row: DbRow): KnowledgeAsset {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    ...(row.uploaded_by ? { uploadedBy: String(row.uploaded_by), lastUsedAt: asDate(row.last_used_at) } : {}),
    sourcePath: String(row.source_path),
    sourcePathHash: String(row.source_path_hash),
    mimeType: row.mime_type === null ? null : String(row.mime_type),
    contentHash: row.content_hash === null ? null : String(row.content_hash),
    metadata: asJsonObject(row.metadata, "asset metadata"),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}
function pathHash(asset: KnowledgeAsset): string {
  return asset.sourcePathHash ?? createHash("sha256").update(asset.sourcePath, "utf8").digest("hex");
}
function updatedAt(asset: KnowledgeAsset): Date {
  return asset.updatedAt ?? asset.createdAt;
}

export class MariaDbAssetRepository implements AssetRepository {
  constructor(private readonly connection: QueryConnection) {}

  async insert(asset: KnowledgeAsset): Promise<void> {
    await this.connection.query(
      "INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, content_hash, metadata, created_at, updated_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [asset.id, asset.sourceId, asset.sourcePath, pathHash(asset), asset.mimeType, asset.contentHash, JSON.stringify(asset.metadata), asset.createdAt, updatedAt(asset), asset.uploadedBy ?? null],
    );
  }

  async findById(assetId: string): Promise<KnowledgeAsset | null> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM knowledge_assets WHERE id = ?", [assetId]);
    return rows[0] ? mapAsset(rows[0]) : null;
  }

  async findUploads(assetIds: readonly string[]): Promise<KnowledgeAsset[]> {
    const found: KnowledgeAsset[] = [];
    for (let at = 0; at < assetIds.length; at += 500) {
      const rows = await this.connection.query<DbRow[]>(
        "SELECT a.* FROM knowledge_assets a WHERE a.id IN (?) AND a.uploaded_by IS NOT NULL AND EXISTS (SELECT 1 FROM knowledge_asset_blobs b WHERE b.asset_id = a.id)",
        [assetIds.slice(at, at + 500)],
      );
      found.push(...rows.map(mapAsset));
    }
    return found;
  }

  async findBySourcePath(sourceId: string, sourcePath: string): Promise<KnowledgeAsset | null> {
    const rows = await this.connection.query<DbRow[]>(
      "SELECT * FROM knowledge_assets WHERE source_id = ? AND source_path_hash = ?",
      [sourceId, createHash("sha256").update(sourcePath, "utf8").digest("hex")],
    );
    return rows[0] ? mapAsset(rows[0]) : null;
  }

  async listBySourceId(sourceId: string): Promise<KnowledgeAsset[]> {
    const rows = await this.connection.query<DbRow[]>("SELECT * FROM knowledge_assets WHERE source_id = ? ORDER BY source_path, id", [sourceId]);
    return rows.map(mapAsset);
  }

  async upsertMany(assets: readonly KnowledgeAsset[]): Promise<void> {
    const sized = assets.map((asset) => ({ asset, metadata: JSON.stringify(asset.metadata) }));
    for (const batch of insertBatches(sized, ({ asset, metadata }) => Buffer.byteLength(asset.sourcePath) + Buffer.byteLength(metadata))) {
      await this.connection.query(
        `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, content_hash, metadata, created_at, updated_at)
         VALUES ${valueRows(batch.length, 9)}
         ON DUPLICATE KEY UPDATE source_path=VALUES(source_path), mime_type=VALUES(mime_type), content_hash=VALUES(content_hash), metadata=VALUES(metadata), updated_at=VALUES(updated_at)`,
        batch.flatMap(({ asset, metadata }) => [asset.id, asset.sourceId, asset.sourcePath, pathHash(asset), asset.mimeType, asset.contentHash, metadata, asset.createdAt, updatedAt(asset)]),
      );
    }
  }

  async deleteMany(sourceId: string, assetIds: readonly string[]): Promise<void> {
    for (const batch of insertBatches(assetIds)) {
      // The index is named because MariaDB would rather read a small table whole, and a DELETE waits for every row it passes.
      await this.connection.query(
        `DELETE a FROM knowledge_assets a FORCE INDEX (PRIMARY) WHERE a.source_id = ? AND a.id IN (${batch.map(() => "?").join(", ")})`,
        [sourceId, ...batch],
      );
    }
  }
}
