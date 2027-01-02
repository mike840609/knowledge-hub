import { createHash } from "node:crypto";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import { IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import type { ImageCopy } from "@/modules/knowledge/ports/asset-storage";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { DomainError } from "@/shared/domain/errors";
import { isUuid, uuidv7 } from "@/shared/ids/uuidv7";
import type { KnowledgeAsset } from "../domain/asset";
import { USE_NOTED_HOURS } from "../domain/image-use";
import type { SourceRepositories, SourceUnitOfWork } from "../ports/unit-of-work";
import { ensureDefaultHubSource } from "./ensure-default-hub-source";
import { assertDestination, findDestinationSource, requireDestination, type ImageDestination } from "./image-destination";

type NormalizedImage = { bytes: Uint8Array; width: number; height: number; copies?: readonly ImageCopy[] };
const notFound = () => new DomainError("ASSET_NOT_FOUND", "Image unavailable.");

export class NoteImageService {
  constructor(private readonly uow: SourceUnitOfWork) {}

  async upload(caller: CallerContext, target: ImageDestination, decode: () => Promise<NormalizedImage>) {
    assertDestination(target);
    const { workspaceId, documentId, parentId } = target;
    // Don't hold a database connection or any row locks while streaming and decoding.
    const existing = await this.uow.run(async r => {
      if (documentId || parentId) {
        const sourceId = await findDestinationSource(r, caller, target);
        await requireDestination(r, caller, target, sourceId);
        return sourceId;
      }
      await syncCallerIdentity(r.users, caller);
      await lockWorkspaceForMutation(r, caller, workspaceId, "content-write");
      return null;
    });
    const { bytes, width, height, copies = [] } = await decode();
    const sourceId = existing ?? await ensureDefaultHubSource(this.uow, caller, workspaceId);
    const contentHash = createHash("sha256").update(bytes).digest("hex");
    const uploadedBy = caller.identity.id;
    const sourcePath = `uploads/${uploadedBy}/${contentHash}.webp`;
    return this.uow.run(async r => {
      await requireDestination(r, caller, target, sourceId);
      // The source lock serializes retries. Never reuse another writer's draft.
      const previous = await r.assets.findBySourcePath(sourceId, sourcePath);
      if (previous && (previous.uploadedBy !== uploadedBy || previous.contentHash !== contentHash)) {
        throw new IntegrityViolationError("Inconsistent image metadata.");
      }
      const id = previous?.id ?? uuidv7();
      if (!previous) {
        await r.assets.insert({
          id, sourceId, sourcePath, contentHash, uploadedBy, mimeType: "image/webp",
          metadata: { width, height, sizeBytes: bytes.byteLength }, createdAt: new Date(),
        });
        await r.assetStorage.put(id, bytes);
      }
      await r.assetStorage.putCopies(id, copies);
      if (previous) await r.imageReferences.markUsed([id]);
      return { id, url: `/api/assets/${id}`, width, height, sizeBytes: bytes.byteLength };
    });
  }

  /** The owner can read retained history and their own unpublished uploads. A width is a choice of size, never of access. */
  async read(caller: CallerContext, assetId: string, width?: number): Promise<Uint8Array> {
    const { bytes, lastUsedAt } = await this.load(caller, assetId, width);
    // Showing an image is a use of it. That it could not be written down is no reason to withhold the image.
    if (!lastUsedAt || Date.now() - lastUsedAt.getTime() > USE_NOTED_HOURS * 3_600_000) {
      await this.uow.run(r => r.imageReferences.markShown(assetId)).catch(() => undefined);
    }
    return bytes;
  }

  /**
   * The size in bytes of those of the images that `read` would give this caller. A download of many announces its own
   * size, and what it leaves out, before it reads the first.
   */
  async sizes(caller: CallerContext, assetIds: readonly string[]): Promise<Map<string, number>> {
    return this.uow.run(async r => {
      const sizes = new Map<string, number>();
      const sources = new Map<string, Promise<void>>();
      for (const asset of await r.assets.findUploads(assetIds)) {
        try {
          await requireReadable(r, caller, asset, sources);
        } catch (error) {
          if (error instanceof DomainError) continue;
          throw error;
        }
        const size = asset.metadata.sizeBytes;
        if (Number.isSafeInteger(size)) sizes.set(asset.id, size as number);
      }
      return sizes;
    }, { readOnlySnapshot: true });
  }

  /** One image of a download, judged as `read` judges it. What a saved document shows needs no mark of its use. */
  async download(caller: CallerContext, assetId: string): Promise<Uint8Array> {
    return (await this.load(caller, assetId)).bytes;
  }

  private async load(caller: CallerContext, assetId: string, width?: number) {
    if (!isUuid(assetId)) throw notFound();
    return this.uow.run(async r => {
      const asset = await requireReadable(r, caller, await r.assets.findById(assetId));
      const bytes = await r.assetStorage.get(assetId, width);
      if (!bytes) throw notFound();
      return { bytes, lastUsedAt: asset.lastUsedAt };
    }, { readOnlySnapshot: true });
  }
}

/** The whole judgement of one upload. `sources` keeps that of its Source for the other images in the same snapshot. */
async function requireReadable(r: SourceRepositories, caller: CallerContext, asset: KnowledgeAsset | null, sources = new Map<string, Promise<void>>()): Promise<KnowledgeAsset> {
  if (!asset?.uploadedBy || asset.mimeType !== "image/webp") throw notFound();
  const source = sources.get(asset.sourceId) ?? requireReadableSource(r, caller, asset.sourceId);
  sources.set(asset.sourceId, source);
  await source;
  if (asset.uploadedBy !== caller.identity.id && !await r.imageReferences.hasSavedReference(asset.id)) throw notFound();
  return asset;
}

async function requireReadableSource(r: SourceRepositories, caller: CallerContext, sourceId: string): Promise<void> {
  const source = await r.sourcePolicy.findById(sourceId);
  if (!source || source.ownership !== "HUB_MANAGED") throw notFound();
  await r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId);
}
