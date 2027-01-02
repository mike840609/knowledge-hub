import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { requireHubManagedSource } from "@/modules/knowledge/application/internal/tree-transaction";
import { assertActiveFolderAncestry } from "@/modules/knowledge/application/tree-validation";
import { assertDocumentUnlocked } from "@/modules/knowledge/domain/document-lock";
import { DocumentArchivedError, DocumentNotFoundError } from "@/modules/knowledge/domain/errors";
import { isUuid } from "@/shared/ids/uuidv7";
import type { SourceRepositories } from "../ports/unit-of-work";

/** The document an image is for, the folder of one not written yet, or neither: then it goes to Notes. */
export type ImageDestination = { workspaceId: string; documentId?: string; parentId?: string };

export function assertDestination({ workspaceId, documentId, parentId }: ImageDestination) {
  if (!isUuid(workspaceId) || (documentId !== undefined && !isUuid(documentId)) ||
    (parentId !== undefined && !isUuid(parentId))) throw new DocumentNotFoundError();
}

/**
 * A new page in a folder belongs to that folder's source. Resolve the
 * source without disclosing the state of another owner's document.
 */
export async function findDestinationSource(r: SourceRepositories, caller: CallerContext, { workspaceId, documentId, parentId }: ImageDestination) {
  await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
  const destination = documentId ? await r.documents.findById(documentId) : await r.tree.findById(parentId!);
  if (!destination || (await r.sourcePolicy.findById(destination.sourceId))?.workspaceId !== workspaceId) {
    throw new DocumentNotFoundError();
  }
  return destination.sourceId;
}

/** Lock the same Source → Workspace → Document chain as a revision write. */
export async function requireDestination(r: SourceRepositories, caller: CallerContext, target: ImageDestination, sourceId: string) {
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
