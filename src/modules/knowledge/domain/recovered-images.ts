import type { Definition } from "mdast";
import { toMarkdown } from "mdast-util-to-markdown";
import { visit } from "unist-util-visit";
import { markdownBytes, MAX_MARKDOWN_BYTES } from "@/lib/markdown-limits";
import { imageAssetId } from "@/lib/note-images";
import { ContentTooLargeError } from "@/shared/domain/errors";
import { parseMarkdown } from "@/shared/markdown/parse";

// A standalone image serializer cannot see its containing GFM table. Escape
// cell delimiters and encode line breaks from a shared definition's title.
const inlineImage = { unsafe: [{ character: "|" }, { character: "\n" }, { character: "\r" }] };

export function remapRecoveredImages(markdown: string, replacements: ReadonlyMap<string, string>) {
  if (!replacements.size) return markdown;
  return remapImageDestinations(markdown, id => {
    const replacement = replacements.get(id);
    return replacement && "/api/assets/" + replacement;
  });
}

/** Rewrite only image destinations. Examples, alt text and ordinary links stay as authored. */
export function remapImageDestinations(
  markdown: string,
  resolve: (id: string) => string | undefined,
  maxBytes = MAX_MARKDOWN_BYTES,
) {
  if (!markdown.includes("![")) return markdown;
  // The parser consumes the BOM before reporting offsets.
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const tree = parseMarkdown(markdown.slice(bom));
  const references = new Set<string>();
  const links = new Set<string>();
  const definitions = new Map<string, Definition>();
  visit(tree, node => {
    if (node.type === "imageReference") references.add(node.identifier);
    if (node.type === "linkReference") links.add(node.identifier);
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
  });
  const parts: string[] = [];
  let cursor = 0;
  let size = 0;
  // Deep relative paths and a long shared title repeated on every image
  // can expand a short source past its budget. Bound the parts before joining.
  function append(text: string) {
    size += markdownBytes(text);
    if (size > maxBytes) throw new ContentTooLargeError("The rewritten image links exceed the size limit.");
    parts.push(text);
  }
  visit(tree, node => {
    if (node.type !== "image" && node.type !== "definition" && node.type !== "imageReference") return;
    // A definition used only by images needs a single edit. If ordinary
    // links use it too, inline just the images and leave the definition alone.
    if (node.type === "definition" &&
      (!references.has(node.identifier) || links.has(node.identifier) || definitions.get(node.identifier) !== node)) return;
    if (node.type === "imageReference" && !links.has(node.identifier)) return;
    const target = node.type === "imageReference" ? definitions.get(node.identifier) : node;
    if (!target) return;
    const id = imageAssetId(target.url);
    const url = id && resolve(id);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (!url || start === undefined || end === undefined) return;
    const raw = markdown.slice(start + bom, end + bom);
    // Keep original formatting for ordinary destinations. Encoded URLs and
    // URLs repeated in the label or title need the parser's exact meaning.
    const index = raw.indexOf(target.url);
    let updated: string;
    // Only "/" and "-" in a canonical asset URL can have backslash escapes.
    if (node.type !== "imageReference" && index !== -1 && index === raw.lastIndexOf(node.url) && !/&|\\[/-]/.test(raw)) {
      updated = raw.replace(node.url, url);
    } else if (node.type === "definition") {
      updated = toMarkdown({ ...node, url }).trimEnd();
    } else {
      updated = toMarkdown({ type: "image", alt: node.alt, title: target.title, url }, inlineImage).trimEnd();
    }
    append(markdown.slice(cursor, start + bom));
    append(updated);
    cursor = end + bom;
  });
  if (!parts.length) return markdown;
  append(markdown.slice(cursor));
  return parts.join("");
}
