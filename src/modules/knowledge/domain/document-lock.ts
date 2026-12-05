import type { KnowledgeDocument } from "./document";
import { DocumentLockedError } from "./errors";

/**
 * A page lock (2026-12-05 page lock design) guards a page against accidental edits. It is an attribute of the
 * document, not content and not a lifecycle state, and it grants nothing: it only refuses writes to the page's
 * content and to its place until an editor unlocks it.
 */
export function isDocumentLocked(document: Pick<KnowledgeDocument, "lockedAt">): boolean {
  return document.lockedAt !== null && document.lockedAt !== undefined;
}

/**
 * The one check every blocked write path makes, on the document row it has just locked `FOR UPDATE`, so a save
 * and a lock are serialized by that row.
 */
export function assertDocumentUnlocked(document: Pick<KnowledgeDocument, "lockedAt">): void {
  if (isDocumentLocked(document)) throw new DocumentLockedError();
}
