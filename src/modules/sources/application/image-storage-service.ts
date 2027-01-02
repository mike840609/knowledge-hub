import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { DomainError } from "@/shared/domain/errors";
import { isUuid, uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceUnitOfWork } from "../ports/unit-of-work";
import type { ImagePlace } from "../ports/own-image-repository";
import { requireImageOwner } from "./image-owner";

const LARGEST = 10;
const PREVIEW = 200;
const MOST_AT_ONCE = 100;
const total = (images: readonly { bytes: number }[]) => images.reduce((sum, { bytes }) => sum + bytes, 0);
/** Ids as the database writes them. Others match nothing. */
const normalized = (ids: readonly string[]) => ids.map(id => id.toLowerCase());

/** What a person's images take up, and deleting those nobody uses (image storage design §3 and §4). */
export class ImageStorageService {
  /** Seconds the search through every text may take. */
  constructor(private readonly uow: SourceUnitOfWork, private readonly seconds = { preview: 20, deletion: 10 }) {}

  /** What the person's uploads in this space take up. */
  async totals(caller: CallerContext, workspaceId: string) {
    return this.uow.read(async r => r.ownImages.totals(await requireImageOwner(r, caller, workspaceId)));
  }

  async usage(caller: CallerContext, workspaceId: string) {
    return this.uow.read(async r => {
      const owner = await requireImageOwner(r, caller, workspaceId);
      return { ...await r.ownImages.totals(owner), documents: await r.ownImages.largestDocuments(owner, LARGEST) };
    });
  }

  /**
   * Images that could be deleted now, those unused the longest first. `keep` holds the ids this person's browser
   * mentions, which the server cannot know. `kept` counts the images left out because they may still be in use.
   */
  async findUnused(caller: CallerContext, workspaceId: string, keep: readonly string[]) {
    const mine = new Set(normalized(keep));
    const until = performance.now() + this.seconds.preview * 1000;
    return this.uow.read(async r => {
      const owner = await requireImageOwner(r, caller, workspaceId);
      let after: ImagePlace | null = null;
      let kept = 0;
      for (;;) {
        const page = await r.unusedImages.find(owner, after, PREVIEW);
        const candidates = page.images.filter(({ id }) => !mine.has(id));
        const mentioned = await r.unusedImages.mentioned(candidates.map(({ id }) => id), (until - performance.now()) / 1000);
        const images = candidates.filter(({ id }) => !mentioned.has(id));
        kept += page.images.length - images.length;
        // A page of which everything is kept says nothing about the images behind it.
        if (images.length || !page.next) return { images, kept, more: page.next !== null };
        after = page.next;
      }
    });
  }

  /**
   * Deletes those of the chosen images that are still unused, all in one transaction. It takes the locks of a save in the
   * order of a save, and every check is made under them: a save that is under way ends first and is seen, one that comes
   * later finds the image gone.
   */
  async deleteUnused(caller: CallerContext, workspaceId: string, assetIds: readonly string[], keep: readonly string[]) {
    if (!assetIds.length || assetIds.length > MOST_AT_ONCE || !assetIds.every(isUuid)) {
      throw new DomainError("INVALID_REQUEST", `Choose up to ${MOST_AT_ONCE} images.`);
    }
    const mine = new Set(normalized(keep));
    const chosen = [...new Set(normalized(assetIds))].filter(id => !mine.has(id));
    return this.uow.run(async r => {
      await syncCallerIdentity(r.users, caller);
      const owner = await requireImageOwner(r, caller, workspaceId);
      const sources = new Set((await r.ownImages.findSources(owner, chosen)).values());
      for (const sourceId of [...sources].sort()) await r.sourcePolicy.lockById(sourceId);
      // Before the Workspace: a new draft holds its own row while it waits for the Workspace's.
      await r.unusedImages.lockDrafts(owner);
      await lockWorkspaceForMutation(r, caller, workspaceId, "content-write", { exclusive: true });
      const unused = new Map((await r.unusedImages.lock(owner, chosen)).map(image => [image.id, image]));
      const mentioned = await r.unusedImages.mentioned([...unused.keys()], this.seconds.deletion);
      const deleted = chosen.filter(id => unused.has(id) && !mentioned.has(id));
      const bytes = total(deleted.map(id => unused.get(id)!));
      if (deleted.length) {
        await r.unusedImages.delete(owner, deleted);
        // No other content can be deleted for good, so this leaves a trace.
        await r.auditEvents.append({
          id: uuidv7(), workspaceId, actorUserId: caller.identity.id, actorKind: "USER", eventType: "IMAGES_DELETED",
          targetType: "WORKSPACE", targetId: workspaceId, payload: { assetIds: deleted, bytes }, correlationId: null, createdAt: new Date(),
        });
      }
      return { deleted, bytes };
    });
  }
}
