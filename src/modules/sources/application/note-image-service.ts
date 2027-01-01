import { createHash } from "node:crypto";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import { requireHubManagedSource } from "@/modules/knowledge/application/internal/tree-transaction";
import { assertActiveFolderAncestry } from "@/modules/knowledge/application/tree-validation";
import { assertDocumentUnlocked } from "@/modules/knowledge/domain/document-lock";
import { DocumentArchivedError, DocumentNotFoundError, IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import type { ImageCopy } from "@/modules/knowledge/ports/asset-storage";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { DomainError } from "@/shared/domain/errors";
import { isUuid, uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceRepositories, SourceUnitOfWork } from "../ports/unit-of-work";
import { ensureDefaultHubSource } from "./ensure-default-hub-source";

type Destination = { workspaceId: string; documentId?: string; parentId?: string };
type NormalizedImage = { bytes: Uint8Array; width: number; height: number; copies?: readonly ImageCopy[] };
const notFound = () => new DomainError("ASSET_NOT_FOUND", "Image unavailable.");

/** Lock the same Source → Workspace → Document chain as a revision write. */
async function requireDestination(r: SourceRepositories, caller: CallerContext, target: Destination, sourceId: string) {
  const source = await requireHubManagedSource(r, caller, sourceId);
  if (source.workspaceId !== target.workspaceId) throw new DocumentNotFoundError();
  if (target.documentId) {
    const document = await r.documents.lockById(target.documentId);
    if (!document || document.sourceId !== source.id) throw new DocumentNotFoundError();
    if (document.status !== "ACTIVE") throw new DocumentArchivedError();
    assertDocumentUnlocked(document);
  } else if (target.parentId) {
    await assertActiveFolderAncestry(r, source.id, target.parentId);
  }
}

export class NoteImageService {
  constructor(private readonly uow: SourceUnitOfWork) {}

  async upload(caller: CallerContext, target: Destination, decode: () => Promise<NormalizedImage>) {
    const { workspaceId, documentId, parentId } = target;
    if (!isUuid(workspaceId) || (documentId !== undefined && !isUuid(documentId)) ||
      (parentId !== undefined && !isUuid(parentId))) throw new DocumentNotFoundError();
    // Don't hold a database connection or any row locks while streaming and decoding.
    const existing = await this.uow.run(async r => {
      if (documentId || parentId) {
        // A new page in a folder belongs to that folder's source. Resolve the
        // source without disclosing the state of another owner's document.
        await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
        const destination = documentId ? await r.documents.findById(documentId) : await r.tree.findById(parentId!);
        if (!destination || (await r.sourcePolicy.findById(destination.sourceId))?.workspaceId !== workspaceId) {
          throw new DocumentNotFoundError();
        }
        await requireDestination(r, caller, target, destination.sourceId);
        return destination.sourceId;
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
      return { id, url: `/api/assets/${id}`, width, height, sizeBytes: bytes.byteLength };
    });
  }

  /** The owner can read retained history and their own unpublished uploads. A width is a choice of size, never of access. */
  async read(caller: CallerContext, assetId: string, width?: number): Promise<Uint8Array> {
    if (!isUuid(assetId)) throw notFound();
    return this.uow.run(async r => {
      const asset = await r.assets.findById(assetId);
      if (!asset?.uploadedBy || asset.mimeType !== "image/webp") throw notFound();
      const source = await r.sourcePolicy.findById(asset.sourceId);
      if (!source || source.ownership !== "HUB_MANAGED") throw notFound();
      await r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId);
      if (asset.uploadedBy !== caller.identity.id && !await r.imageReferences.hasSavedReference(assetId)) throw notFound();
      const bytes = await r.assetStorage.get(assetId, width);
      if (!bytes) throw notFound();
      return bytes;
    }, { readOnlySnapshot: true });
  }
}
