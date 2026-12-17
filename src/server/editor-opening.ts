import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { collectHeadings, extractOutline, outlineFromHeadings, type OutlineEntry } from "@/shared/markdown/outline";
import { parseMarkdown } from "@/shared/markdown/parse";

type Opening = { outline: OutlineEntry[]; end: number };
const recent = new Map<string, Opening>();

// A fresh authorized read supplies the Markdown on every visit. Cache only its
// outline and a block boundary, never the source, links, editor or permissions.
function openingFor(markdown: string): Opening {
  const digest = createHash("sha256").update(markdown, "utf16le").digest("hex");
  const cached = recent.get(digest);
  if (cached) return cached;

  const tree = parseMarkdown(markdown);
  const outline = outlineFromHeadings(collectHeadings(tree));
  const opening = tree.children.slice(0, 64);
  const end = opening.at(-1)?.position?.end.offset ?? markdown.length;
  const shortened = tree.children.length > 128 && end < markdown.length / 2 &&
    opening.every(node => node.type === "paragraph" || node.type === "heading" ||
      node.type === "table" || node.type === "code");
  const result = { outline, end: shortened ? end : markdown.length };
  if (outline.reduce((n, h) => n + h.text.length + h.slug.length, 0) <= 64 * 1024) {
    // Don't retain substrings backed by the full document.
    recent.set(digest, structuredClone(result));
    if (recent.size > 32) recent.delete(recent.keys().next().value!);
  }
  return result;
}

// The server reader is temporary on an editable route. During a client
// navigation send enough complete blocks to fill a tall screen, without
// rendering and shipping thousands of nodes the editor will immediately
// replace. Document requests (including reloads and no-JS) keep the full reader.
// Definition-style links and HTML can reach across block boundaries.
export async function editorOpening(markdown: string) {
  if (markdown.length >= 12_000 && !markdown.includes("<") && !/\][ \t]*:/.test(markdown) &&
    (await headers()).get("sec-fetch-dest") === "empty") {
    const { outline, end } = openingFor(markdown);
    return { outline, standIn: markdown.slice(0, end) };
  }
  return { outline: extractOutline(markdown), standIn: markdown };
}
