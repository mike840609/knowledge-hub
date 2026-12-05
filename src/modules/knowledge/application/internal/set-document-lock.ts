import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { DocumentArchivedError, DocumentNotFoundError } from "../../domain/errors";
import { isDocumentLocked } from "../../domain/document-lock";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";
import { requireHubManagedSource } from "./tree-transaction";

export type DocumentLockState = { locked: boolean; lockedAt: Date | null; lockedBy: string | null };

export const DOCUMENT_LOCKED_EVENT = "DOCUMENT_LOCKED";
export const DOCUMENT_UNLOCKED_EVENT = "DOCUMENT_UNLOCKED";

/**
 * Locks or unlocks a page (2026-12-05 page lock design). Anyone who may edit the document may do either, so a lock
 * never strands a page its editors cannot open again; it takes the same preamble as every Hub write — caller,
 * HUB_MANAGED and ACTIVE Source, Workspace `content-write` capability — then the document row lock, which every
 * blocked write path also takes, so a save racing a lock is serialized by it.
 *
 * Not content: no revision, no current-revision pointer, no `updated_at`. Idempotent: the first locker and time are
 * kept, and nothing is audited when nothing changed.
 */
export async function setDocumentLockInTransaction(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  documentId: string,
  locked: boolean,
  now: Date,
): Promise<DocumentLockState> {
  const existing = await repositories.documents.findById(documentId);
  if (!existing) throw new DocumentNotFoundError();
  const source = await requireHubManagedSource(repositories, caller, existing.sourceId);
  const document = await repositories.documents.lockById(documentId);
  if (!document || document.sourceId !== source.id) throw new DocumentNotFoundError();
  if (document.status !== "ACTIVE") throw new DocumentArchivedError();
  if (isDocumentLocked(document) === locked) {
    return { locked, lockedAt: document.lockedAt ?? null, lockedBy: document.lockedBy ?? null };
  }
  const lock = locked ? { lockedBy: caller.identity.id, lockedAt: now } : null;
  await repositories.documents.updateLock(document.id, lock);
  await repositories.auditEvents.append({
    id: uuidv7(), workspaceId: source.workspaceId, actorUserId: caller.identity.id, actorKind: "USER",
    eventType: locked ? DOCUMENT_LOCKED_EVENT : DOCUMENT_UNLOCKED_EVENT,
    targetType: "KNOWLEDGE_DOCUMENT", targetId: document.id,
    payload: { sourceId: source.id }, correlationId: null, createdAt: now,
  });
  return { locked, lockedAt: lock?.lockedAt ?? null, lockedBy: lock?.lockedBy ?? null };
}
