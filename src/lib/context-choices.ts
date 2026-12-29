import type { ContextChoice } from "@/modules/knowledge/ports/tree-repository";

/** Rows stay in display order, including when preselected documents come first.
 * Source names and UUIDs cross the server component boundary once per source. */
type ChoiceRow = [documentId: string, source: number, title: string, path: string | null];
export type ChoiceCatalog = {
  sources: { sourceId: string; sourceName: string }[];
  rows: ChoiceRow[];
};

export function choiceCatalog(documents: readonly ContextChoice[]): ChoiceCatalog {
  const indices = new Map<string, number>();
  const sources: ChoiceCatalog["sources"] = [];
  const rows = documents.map(({ documentId, sourceId, title, sourceName, sourcePath }): ChoiceRow => {
    let index = indices.get(sourceId);
    if (index === undefined) {
      index = sources.length;
      indices.set(sourceId, index);
      sources.push({ sourceId, sourceName });
    }
    return [documentId, index, title, sourcePath];
  });
  return { sources, rows };
}

export function expandChoices({ sources, rows }: ChoiceCatalog): ContextChoice[] {
  return rows.map(([documentId, index, title, sourcePath]) => ({
    documentId, title, sourcePath, ...sources[index],
  }));
}
