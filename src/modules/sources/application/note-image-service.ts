import { createHash } from "node:crypto";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import { IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import type { ImageCopy } from "@/modules/knowledge/ports/asset-storage";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { DomainError } from "@/shared/domain/errors";
import { isUuid, uuidv7 } from "@/shared/ids/uuidv7";
import { USE_NOTED_HOURS } from "../domain/image-use";
import type { SourceUnitOfWork } from "../ports/unit-of-work";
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
    if (!isUuid(assetId)) throw notFound();
    const { bytes, lastUsedAt } = await this.uow.run(async r => {
      const asset = await r.assets.findById(assetId);
      if (!asset?.uploadedBy || asset.mimeType !== "image/webp") throw notFound();
      const source = await r.sourcePolicy.findById(asset.sourceId);
      if (!source || source.ownership !== "HUB_MANAGED") throw notFound();
      await r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId);
      if (asset.uploadedBy !== caller.identity.id && !await r.imageReferences.hasSavedReference(assetId)) throw notFound();
      const bytes = await r.assetStorage.get(assetId, width);
      if (!bytes) throw notFound();
      return { bytes, lastUsedAt: asset.lastUsedAt };
    }, { readOnlySnapshot: true });
    // Showing an image is a use of it. That it could not be written down is no reason to withhold the image.
    if (!lastUsedAt || Date.now() - lastUsedAt.getTime() > USE_NOTED_HOURS * 3_600_000) {
      await this.uow.run(r => r.imageReferences.markShown(assetId)).catch(() => undefined);
    }
    return bytes;
  }
}
