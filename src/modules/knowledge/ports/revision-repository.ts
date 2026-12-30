import type { AgentContextDocument } from "../domain/agent-context";
import type { KnowledgeRevision, KnowledgeRevisionSummary } from "../domain/revision";

/** Where a document is kept and what it is called now, without its body. */
export type CurrentTitle = { documentId: string; sourceId: string; title: string };

export interface RevisionRepository {
  markCheckpoint(id: string, reason: string, name?: string): Promise<void>;
  pruneWorking(documentId: string): Promise<void>;
  insert(revision: KnowledgeRevision): Promise<void>;
  /** Many revisions in few statements; for a bulk write in one transaction. */
  insertMany(revisions: readonly KnowledgeRevision[]): Promise<void>;
  findById(id: string): Promise<KnowledgeRevision | null>;
  /** Many revisions in few statements; returns only the ids that exist. */
  findByIds(ids: readonly string[]): Promise<KnowledgeRevision[]>;
  /** Current saved documents for a validated selection. Return null if their
   * combined UTF-8 bodies alone would exceed the caller's output budget. */
  loadContextDocuments(workspaceId: string, documentIds: readonly string[], maxMarkdownBytes: number): Promise<AgentContextDocument[] | null>;
  findCurrent(documentId: string): Promise<KnowledgeRevision | null>;
  /** Many documents' current titles in few statements; a document that is not there is simply absent. */
  listCurrentTitles(documentIds: readonly string[]): Promise<CurrentTitle[]>;
  findByRevisionNo(documentId: string, revisionNo: number): Promise<KnowledgeRevision | null>;
  /** The number of one of this document's revisions, without its body. */
  findNumber(documentId: string, revisionId: string): Promise<number | null>;
  listByDocument(documentId: string): Promise<KnowledgeRevision[]>;
  listSummariesByDocument(documentId: string): Promise<KnowledgeRevisionSummary[]>;
  nextRevisionNumber(documentId: string): Promise<number>;
  /** The same for many documents in few statements; one without a revision is simply absent. */
  nextRevisionNumbers(documentIds: readonly string[]): Promise<Map<string, number>>;
}
