/** One person's uploads in one Workspace. Nothing here reads, counts or deletes any other image. */
export type ImageOwner = { workspaceId: string; userId: string };

export type OwnImage = { id: string; width: number; height: number; uploadedAt: Date };

/** Where a page ended: a time in microseconds and an id, so that two images of one moment are neither skipped nor repeated. */
export type ImagePlace = { at: string; id: string };
/** `next` is where the following page starts. */
export type ImagePage<Image> = { images: Image[]; next: ImagePlace | null };

export interface OwnImageRepository {
  /** Newest first. The same image in several Sources is listed once, by its newest upload. */
  page(owner: ImageOwner, after: ImagePlace | null, limit: number): Promise<ImagePage<OwnImage>>;
  /** Which of these are the owner's, with the Source each is in. */
  findSources(owner: ImageOwner, assetIds: readonly string[]): Promise<Map<string, string>>;
  /** The text around an image's address in the newest saved revision that refers to it. */
  passages(assetIds: readonly string[]): Promise<Map<string, string>>;
}
