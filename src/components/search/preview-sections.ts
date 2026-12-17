import { parseMarkdown } from "@/shared/markdown/parse";

// Continuations borrow the original header and delimiter row for rendering.
// Store source offsets so search sees each match once and the worker never
// has to copy a long header for every page of the same table.
export type PreviewSections = {
  offsets: number[];
  tableHeaders: Record<number, [start: number, end: number]>;
};

export function previewSections(markdown: string): PreviewSections {
  const intact: PreviewSections = { offsets: [0], tableHeaders: {} };
  // Keep document-wide references, local heading IDs and HTML containers together.
  if (markdown.includes("](#") || markdown.includes("[[#") || markdown.includes("<")) return intact;
  const offsets = [0];
  const tableHeaders: PreviewSections["tableHeaders"] = {};
  const tree = parseMarkdown(markdown);
  for (const block of tree.children) {
    if (block.type === "definition" || block.type === "footnoteDefinition") return intact;
    const start = block.position?.start.offset;
    if (start === undefined) return intact;
    const previous = offsets[offsets.length - 1];
    if (start - previous >= 1800 || tableHeaders[previous]) offsets.push(start);
    if (block.type !== "table") continue;

    // Only split top-level GFM tables, at row boundaries from the same
    // parser as the reader. Budget fewer rows when each row has many cells.
    const rows = block.children;
    const perPage = Math.max(1, Math.min(24, Math.floor(96 / rows[0].children.length)));
    const headerEnd = rows[1]?.position?.start.offset;
    if (headerEnd === undefined) continue;
    for (let i = perPage + 1; i < rows.length; i += perPage) {
      const offset = rows[i].position?.start.offset;
      if (offset === undefined) return intact;
      offsets.push(offset);
      tableHeaders[offset] = [start, headerEnd];
    }
  }
  return { offsets, tableHeaders };
}
