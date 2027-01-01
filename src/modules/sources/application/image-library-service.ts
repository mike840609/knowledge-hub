import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { WorkspaceAccessDeniedError, WorkspaceArchivedError, WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";
import { readWorkspaceAccess } from "@/modules/workspaces/application/workspace-authorization";
import { THUMBNAIL_WIDTH } from "@/lib/image-sizes";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuidv7";
import { imageDescription, UNNAMED_IMAGE } from "../domain/image-description";
import type { SourceRepositories, SourceUnitOfWork } from "../ports/unit-of-work";
import { ensureDefaultHubSource } from "./ensure-default-hub-source";
import { assertDestination, findDestinationSource, requireDestination, type ImageDestination } from "./image-destination";

const PAGE = 24;
const MOST_AT_ONCE = 50;
const notFound = () => new DomainError("ASSET_NOT_FOUND", "Image unavailable.");

/** A person's own earlier uploads, for someone who may write where they are to be used again. */
export class ImageLibraryService {
  constructor(private readonly uow: SourceUnitOfWork) {}

  async list(caller: CallerContext, workspaceId: string, cursor?: string) {
    const after = cursor === undefined ? null : readCursor(cursor);
    return this.uow.read(async r => {
      await requireWriter(r, caller, workspaceId);
      const { images, next } = await r.ownImages.page({ workspaceId, userId: caller.identity.id }, after, PAGE);
      const passages = await r.ownImages.passages(images.map(({ id }) => id));
      return {
        images: images.map(image => {
          const passage = passages.get(image.id);
          return { ...image, description: passage ? imageDescription(passage, image.id) : UNNAMED_IMAGE };
        }),
        next: next && `${next.at}~${next.id}`,
      };
    });
  }

  /** Looking through the library is no use of an image, so unlike `NoteImageService.read` this leaves no mark. */
  async thumbnail(caller: CallerContext, workspaceId: string, assetId: string): Promise<Uint8Array> {
    if (!isUuid(assetId)) throw notFound();
    return this.uow.read(async r => {
      await requireWriter(r, caller, workspaceId);
      const own = await r.ownImages.findSources({ workspaceId, userId: caller.identity.id }, [assetId]);
      const bytes = own.has(assetId) && await r.assetStorage.get(assetId, THUMBNAIL_WIDTH);
      if (!bytes) throw notFound();
      return bytes;
    });
  }

  /**
   * Addresses the destination's document can hold: an image in another Source is copied into the
   * destination's, where the same image may already be. In the order asked for, all of them or none.
   */
  async reuse(caller: CallerContext, target: ImageDestination, assetIds: readonly string[]): Promise<{ urls: string[] }> {
    assertDestination(target);
    if (!assetIds.length || assetIds.length > MOST_AT_ONCE || new Set(assetIds).size !== assetIds.length || !assetIds.every(isUuid)) {
      throw new DomainError("INVALID_REQUEST", `Choose up to ${MOST_AT_ONCE} images.`);
    }
    const { workspaceId, documentId, parentId } = target;
    const sourceId = documentId || parentId
      ? await this.uow.read(r => findDestinationSource(r, caller, target))
      : await ensureDefaultHubSource(this.uow, caller, workspaceId);
    return this.uow.run(async r => {
      await requireDestination(r, caller, target, sourceId);
      const own = await r.ownImages.findSources({ workspaceId, userId: caller.identity.id }, assetIds);
      const copies = await r.imageReferences.copyOwnedUploads(sourceId, caller.identity.id, assetIds);
      const ids = assetIds.map(id => {
        const there = own.get(id) === sourceId ? id : copies.get(id);
        if (!there) throw notFound();
        return there;
      });
      await r.imageReferences.markUsed(ids);
      return { urls: ids.map(id => `/api/assets/${id}`) };
    });
  }
}

async function requireWriter(r: SourceRepositories, caller: CallerContext, workspaceId: string) {
  const { workspace, capabilities } = await readWorkspaceAccess(r.workspaces, caller, { workspaceId });
  if (!workspace || !capabilities.has("workspace.discover")) throw new WorkspaceNotFoundError();
  if (!capabilities.has("document.write")) throw new WorkspaceAccessDeniedError();
  if (workspace.lifecycleState === "ARCHIVED") throw new WorkspaceArchivedError();
}

/** Where a page ended: microseconds and id, so that two uploads of one moment are neither skipped nor repeated. */
function readCursor(cursor: string) {
  const [, at, id] = /^(\d{1,16})~([0-9a-f-]{36})$/.exec(cursor) ?? [];
  if (!at || !isUuid(id)) throw new DomainError("INVALID_REQUEST", "Invalid page of images.");
  return { at, id };
}
