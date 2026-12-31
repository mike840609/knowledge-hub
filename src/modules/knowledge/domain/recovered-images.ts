import { toMarkdown } from "mdast-util-to-markdown";
import { visit } from "unist-util-visit";
import { imageAssetId } from "@/lib/note-images";
import { parseMarkdown } from "@/shared/markdown/parse";

/** Rewrite only image destinations. Examples, alt text and ordinary links stay as authored. */
export function remapRecoveredImages(markdown: string, replacements: ReadonlyMap<string, string>) {
  if (!replacements.size) return markdown;
  // The parser consumes the BOM before reporting offsets.
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const tree = parseMarkdown(markdown.slice(bom));
  const references = new Set<string>();
  visit(tree, "imageReference", node => { references.add(node.identifier); });
  const parts: string[] = [];
  let cursor = 0;
  visit(tree, node => {
    if (node.type !== "image" && node.type !== "definition") return;
    if (node.type === "definition" && !references.delete(node.identifier)) return;
    const id = imageAssetId(node.url);
    const replacement = id && replacements.get(id);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (!replacement || start === undefined || end === undefined) return;
    const raw = markdown.slice(start + bom, end + bom);
    const url = "/api/assets/" + replacement;
    // Keep original formatting for ordinary destinations. Encoded URLs and
    // URLs repeated in the label or title need the parser's exact meaning.
    const index = raw.indexOf(node.url);
    const updated = index !== -1 && index === raw.lastIndexOf(node.url) && !/[&\\]/.test(raw)
      ? raw.replace(node.url, url)
      : toMarkdown({ ...node, url }).trimEnd();
    parts.push(markdown.slice(cursor, start + bom), updated);
    cursor = end + bom;
  });
  return parts.join("") + markdown.slice(cursor);
}
