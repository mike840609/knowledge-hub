import type { ImportDiagnostic } from "../domain/import-diagnostic";
import type { FinalizedImportSnapshotEntry, ImportSnapshotEntry } from "../domain/import-snapshot";

/** A staged entry's file, as it arrived. */
export type ReceivedMarkdown = { entryId: string; rawMarkdown: string | null; sourceFileHash: string; diagnostics: ImportDiagnostic[] };

export interface ImportSnapshotEntryRepository {
  insertMany(entries: ImportSnapshotEntry[]): Promise<void>;
  listBySnapshotId(snapshotId: string): Promise<ImportSnapshotEntry[]>;
  /** Declared bytes of the snapshot's Markdown entries: what finalize and Apply will load. */
  markdownBytes(snapshotId: string): Promise<number>;
  findByUploadKey(snapshotId: string, uploadKey: string): Promise<ImportSnapshotEntry | null>;
  /** Many entries in few statements; a key the snapshot does not have is simply absent. */
  findByUploadKeys(snapshotId: string, uploadKeys: readonly string[]): Promise<ImportSnapshotEntry[]>;
  markMarkdownReceived(received: readonly ReceivedMarkdown[]): Promise<void>;
  replaceFinalizedEntries(snapshotId: string, entries: FinalizedImportSnapshotEntry[]): Promise<void>;
}
