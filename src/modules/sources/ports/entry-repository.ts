import type { SourceEntry } from "../domain/source-entry";

export interface EntryRepository {
  findByDocumentIds(documentIds:string[]):Promise<SourceEntry[]>;
  countActiveDocuments(sourceId: string): Promise<number>;
  findBySourcePath(sourceId: string, sourcePath: string): Promise<SourceEntry | null>;
  findById(entryId: string): Promise<SourceEntry | null>;
  /** Many entries in few statements; missing ids are simply absent. */
  findByIds(entryIds: readonly string[]): Promise<SourceEntry[]>;
  findByExternalId(sourceId: string, externalId: string): Promise<SourceEntry | null>;
  /** Every entry of the Source, archived ones too, that holds one of the ids as the database compares them. */
  findByExternalIds(sourceId: string, externalIds: readonly string[]): Promise<SourceEntry[]>;
  findByDocumentId(documentId: string): Promise<SourceEntry | null>;
  findByTreeNodeId(treeNodeId: string): Promise<SourceEntry | null>;
  insert(entry: SourceEntry): Promise<void>;
  insertMany(entries: readonly SourceEntry[]): Promise<void>;
  update(entry: SourceEntry): Promise<void>;
  /** The next three write many entries in few statements. In the first two, each entry must exist. */
  setExternalIds(changes: readonly { entryId: string; externalId: string }[], actorId: string, seenAt: Date): Promise<void>;
  updateLocators(changes: readonly { entryId: string; sourcePath: string; contentHash: string | null }[], actorId: string, seenAt: Date): Promise<void>;
  /** The entries of these nodes that have another status. An entry is last seen when it is archived; a restore does not change that. */
  updateStatuses(sourceId: string, treeNodeIds: readonly string[], status: "ACTIVE" | "ARCHIVED", actorId: string, at: Date): Promise<void>;
}
