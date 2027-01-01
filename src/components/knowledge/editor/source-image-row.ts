import type { Nodes } from "mdast";
import { EXIT, visit } from "unist-util-visit";
import { IMAGE_ROW_MARKER, imageRowIn } from "@/shared/markdown/image-row";
import { parseMarkdown } from "@/shared/markdown/parse";

/**
 * Markdown mode's half of "a picture put on a row goes under it" (image rows spec §4). Written into the row's line it
 * would fill the row up to three, or leave its comment in the middle of the pictures.
 */

/** Where the row of pictures whose Markdown holds `offset` starts and ends, its edges included. */
export function sourceImageRow(tree: Nodes, offset: number) {
  let row: { start: number; end: number } | undefined;
  visit(tree, "paragraph", node => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || offset < start || end < offset || !imageRowIn(node)) return;
    row = { start, end };
    return EXIT;
  });
  return row;
}

/** What opens a paragraph right under the row that ends at `end`, in the same list item, quote or toggle. */
export function underImageRow(markdown: string, end: number) {
  if (!markdown.slice(0, end).endsWith(IMAGE_ROW_MARKER)) return null;
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const row = sourceImageRow(parseMarkdown(markdown.slice(bom)), end - bom);
  if (!row) return null;
  const start = bom + row.start;
  // A list's marker takes its room on the first line only, a to-do's box takes none, and a quote marks every line.
  const line = markdown.slice(markdown.lastIndexOf("\n", start - 1) + 1, start);
  const indent = line.replace(/\[[ xX]\][ \t]+$/, "").replace(/[^>\s]/g, " ");
  return { start, before: `\n${indent.trimEnd()}\n${indent}` };
}
