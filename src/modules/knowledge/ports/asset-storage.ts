/** Opaque image bytes. Callers must check access before fetching them. */
export interface AssetStorage {
  put(assetId: string, bytes: Uint8Array): Promise<void>;
  get(assetId: string): Promise<Uint8Array | null>;
  getMany(assetIds: readonly string[]): Promise<Map<string, Uint8Array>>;
}

export interface ImageReferenceRepository {
  /** For a recovery copy, clone only the caller's own images in this workspace. */
  copyOwnedUploads(sourceId: string, authorId: string, assetIds: readonly string[]): Promise<Map<string, string>>;
  /** Only images belonging to this source and readable by the author. */
  attach(revisionId: string, sourceId: string, authorId: string, assetIds: readonly string[]): Promise<void>;
  /** Uploaded images attached to these exact saved revisions in the given source, including archived notes. */
  listForRevisions(sourceId: string, revisionIds: readonly string[]): Promise<{ revisionId: string; assetId: string }[]>;
  hasSavedReference(assetId: string): Promise<boolean>;
  hasCurrentReference(assetId: string, documentId: string): Promise<boolean>;
}
