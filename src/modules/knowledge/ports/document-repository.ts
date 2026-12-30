import type { KnowledgeDocument } from "../domain/document";

export interface DocumentRepository {
  insertDraft(document: KnowledgeDocument): Promise<void>;
  /** Many drafts in few statements; for a bulk create in one transaction. */
  insertDrafts(documents: readonly KnowledgeDocument[]): Promise<void>;
  findById(id: string): Promise<KnowledgeDocument | null>;
  /** Many documents in few statements; missing ids are simply absent. */
  findByIds(ids: readonly string[]): Promise<KnowledgeDocument[]>;
  lockById(id: string): Promise<KnowledgeDocument | null>;
  /** Locks many documents of one Source in few statements; an id that is not one of them is simply absent. */
  lockInSource(sourceId: string, documentIds: readonly string[]): Promise<KnowledgeDocument[]>;
  setCurrentRevision(documentId: string, revisionId: string, updatedBy: string): Promise<void>;
  /** Many documents in few statements; each must exist, and the revision must be its own. */
  setCurrentRevisions(changes: readonly { documentId: string; revisionId: string }[], updatedBy: string): Promise<void>;
  assertComplete(documentId: string): Promise<void>;
  assertCompleteMany(documentIds: readonly string[]): Promise<void>;
  updateStatus(documentId: string, status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  /** Many documents in few statements; each must exist. */
  updateStatuses(documentIds: readonly string[], status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  /** Sets or clears the page's emoji; it is presentation, not a revision. */
  updatePageIcon(documentId: string, icon: string | null, actorId: string): Promise<void>;
  /** Sets (who, when) or clears (null) the page lock. Not a revision, and not an edit: `updated_at` is untouched. */
  updateLock(documentId: string, lock: { lockedBy: string; lockedAt: Date } | null): Promise<void>;
}
