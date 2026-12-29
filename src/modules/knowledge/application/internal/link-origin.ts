import type { CatalogDocument, LinkOrigin } from "../../domain/link-resolution";

/** A document as a link's origin, with the catalog's path for it when the catalog holds it. */
export function linkOrigin(
  document: { id: string; sourceId: string },
  entry: Pick<CatalogDocument, "sourcePath"> | undefined,
): LinkOrigin {
  return { documentId: document.id, sourceId: document.sourceId, sourcePath: entry?.sourcePath ?? null };
}
