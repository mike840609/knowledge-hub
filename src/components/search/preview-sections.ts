import { parseMarkdown } from "@/shared/markdown/parse";

// Split only between complete top-level Markdown blocks. Preserve document-wide
// references, heading IDs used by local links and the reader's HTML containers.
export function previewSections(markdown: string): number[] {
  if (markdown.includes("](#") || markdown.includes("[[#") || markdown.includes("<")) return [0];
  const offsets = [0];
  const tree = parseMarkdown(markdown);
  for (const block of tree.children) {
    if (block.type === "definition" || block.type === "footnoteDefinition") return [0];
    const start = block.position?.start.offset;
    if (start === undefined) return [0];
    if (start - offsets[offsets.length - 1] >= 1800) offsets.push(start);
  }
  return offsets;
}
