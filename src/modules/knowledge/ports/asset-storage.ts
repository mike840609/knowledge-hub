import type { ImageSizes } from "@/lib/image-sizes";

/** A smaller version of a stored image. `width` is its real width. */
export type ImageCopy = { width: number; height: number; bytes: Uint8Array };

/** Opaque image bytes. Callers must check access before fetching them. */
export interface AssetStorage {
  put(assetId: string, bytes: Uint8Array): Promise<void>;
  /** Kept beside the original. One that is there already stays. */
  putCopies(assetId: string, copies: readonly ImageCopy[]): Promise<void>;
  /** The copy of this width, or the original where none was asked for or kept. */
  get(assetId: string, width?: number): Promise<Uint8Array | null>;
}

export interface ImageReferenceRepository {
  /** For a recovery copy, clone only the caller's own images in this workspace. */
  copyOwnedUploads(sourceId: string, authorId: string, assetIds: readonly string[]): Promise<Map<string, string>>;
  /** Only images belonging to this source and readable by the author. They count as used. */
  attach(revisionId: string, sourceId: string, authorId: string, assetIds: readonly string[]): Promise<void>;
  /** Uploads count as used now (image storage design §3). Written at most twice a day for each. */
  markUsed(assetIds: readonly string[]): Promise<void>;
  /** The same for an image somebody is looking at, which must not wait: rejects where another transaction holds the image. */
  markShown(assetId: string): Promise<void>;
  hasSavedReference(assetId: string): Promise<boolean>;
  hasCurrentReference(assetId: string, documentId: string): Promise<boolean>;
  /** The images a revision refers to, by id: their real size and the copies kept. */
  listSizes(revisionId: string): Promise<ImageSizes>;
}
