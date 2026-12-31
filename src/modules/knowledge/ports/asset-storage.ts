/** Opaque image bytes. Callers must check access before fetching them. */
export interface AssetStorage {
  put(assetId: string, bytes: Uint8Array): Promise<void>;
  get(assetId: string): Promise<Uint8Array | null>;
}

export interface ImageReferenceRepository {
  /** For a recovery copy, clone only the caller's own images in this workspace. */
  copyOwnedUploads(sourceId: string, authorId: string, assetIds: readonly string[]): Promise<Map<string, string>>;
  /** Only images belonging to this source and readable by the author. */
  attach(revisionId: string, sourceId: string, authorId: string, assetIds: readonly string[]): Promise<void>;
  hasSavedReference(assetId: string): Promise<boolean>;
  hasCurrentReference(assetId: string, documentId: string): Promise<boolean>;
}
