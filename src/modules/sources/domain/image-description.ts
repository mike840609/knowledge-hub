import { EXIT, visit } from "unist-util-visit";
import { imageAssetId } from "@/lib/note-images";
import { parseMarkdown } from "@/shared/markdown/parse";

/**
 * Inserting into a Markdown field writes a description between `![` and `](` as it is. These could end it
 * there, start code or HTML that runs past it, or end the table cell it stands in.
 */
const UNSAFE = /[\p{Cc}[\]\\`<>|]+/gu;
const LONGEST = 200;
/** What an upload without a usable file name is called too. */
export const UNNAMED_IMAGE = "Image";

/** What a passage of a document says the image shows, in words that are safe to write into another. */
export function imageDescription(passage: string, assetId: string): string {
  let alt = "";
  visit(parseMarkdown(passage), "image", node => {
    if (imageAssetId(node.url) !== assetId) return;
    alt = node.alt ?? "";
    return EXIT;
  });
  const words = alt.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
  return [...words].slice(0, LONGEST).join("").trim() || UNNAMED_IMAGE;
}
