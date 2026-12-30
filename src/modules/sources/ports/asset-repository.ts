import type { KnowledgeAsset } from "../domain/asset";

export interface AssetRepository {
  insert(asset: KnowledgeAsset): Promise<void>;
  listBySourceId(sourceId: string): Promise<KnowledgeAsset[]>;
  /** Many assets in few statements. One whose path its Source already has keeps that row, with its id and `createdAt`. */
  upsertMany(assets: readonly KnowledgeAsset[]): Promise<void>;
  /** Those of the assets that belong to the Source. */
  deleteMany(sourceId: string, assetIds: readonly string[]): Promise<void>;
}
