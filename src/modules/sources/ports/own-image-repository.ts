/** One person's uploads in one Workspace. Nothing here reads, counts or deletes any other image. */
export type ImageOwner = { workspaceId: string; userId: string };

export type OwnImage = { id: string; width: number; height: number; uploadedAt: Date };

export interface OwnImageRepository {
  /** Newest first. The same image in several Sources is listed once, by its newest upload. `next` is where the following page starts. */
  page(owner: ImageOwner, after: { at: string; id: string } | null, limit: number): Promise<{ images: OwnImage[]; next: { at: string; id: string } | null }>;
  /** Which of these are the owner's, with the Source each is in. */
  findSources(owner: ImageOwner, assetIds: readonly string[]): Promise<Map<string, string>>;
  /** The text around an image's address in the newest saved revision that refers to it. */
  passages(assetIds: readonly string[]): Promise<Map<string, string>>;
}
