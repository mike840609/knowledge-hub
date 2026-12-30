import type { CanonicalImportOutline, CanonicalImportState } from "../domain/import-plan";

export interface ImportCanonicalStateRepository {
  load(sourceId: string): Promise<CanonicalImportState>;
  /** The same documents and folders, checked alike, without reading a text: a Source can hold 256 MiB of them. */
  outline(sourceId: string): Promise<CanonicalImportOutline>;
}
