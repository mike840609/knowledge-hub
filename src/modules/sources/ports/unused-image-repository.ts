import type { ImageOwner, ImagePage, ImagePlace, OwnImage } from "./own-image-repository";

export type UnusedImage = OwnImage & { bytes: number };

/**
 * Uploads that can be deleted for good (image storage design §3). An image is unused when no kept version refers to
 * it, nothing has used it lately and no text mentions it. `find` and `lock` answer the first two, `mentioned` the third.
 */
export interface UnusedImageRepository {
  /** Those unused the longest first. */
  find(owner: ImageOwner, after: ImagePlace | null, limit: number): Promise<ImagePage<UnusedImage>>;
  /**
   * Which of these ids stand in any text the Hub keeps, whoever wrote it and wherever it is. Where that cannot be told,
   * all of them. Rejects with `ImageCheckTimeoutError` when it takes longer than `seconds`.
   */
  mentioned(assetIds: readonly string[], seconds: number): Promise<Set<string>>;
  /** The drafts the owner keeps in this Workspace cannot change until the transaction ends. */
  lockDrafts(owner: ImageOwner): Promise<void>;
  /** Locks these uploads and answers the ones that are still unused. */
  lock(owner: ImageOwner, assetIds: readonly string[]): Promise<UnusedImage[]>;
  /** The images, their bytes and their smaller copies. */
  delete(owner: ImageOwner, assetIds: readonly string[]): Promise<void>;
}
