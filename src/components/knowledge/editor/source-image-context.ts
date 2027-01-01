import { parseMarkdown } from "@/shared/markdown/parse";
import { applyImageLayouts } from "@/shared/markdown/image-layout";
import { visit } from "unist-util-visit";

type ImageRange = { start: number; end: number; image: boolean };

// If the worker is unavailable, keep long fences out of the bounded preview
// without parsing a large document on the UI thread. Drop still validates GFM.
export function fallbackImageContext(markdown: string): ImageRange[] {
  if (markdown.length < 12000) return imageContext(markdown);
  const ranges: ImageRange[] = [];
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  let open: { start: number; marker: string; depth: number } | undefined;
  for (const line of markdown.slice(bom).matchAll(/^((?: {0,3}>)*)([^\r\n]*)/gm)) {
    const depth = line[1].split(">").length - 1;
    const start = bom + line.index;
    if (open && depth < open.depth) {
      ranges.push({ start: open.start, end: start, image: false });
      open = undefined;
    }
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line[2]);
    if (!fence) continue;
    const [, marker, rest] = fence;
    if (!open) {
      if (marker.startsWith("`") && rest.includes("`")) continue;
      open = { start, marker, depth };
    } else if (depth === open.depth && marker.startsWith(open.marker) && !rest.trim()) {
      ranges.push({ start: open.start, end: start + line[0].length + 1, image: false });
      open = undefined;
    }
  }
  if (open) ranges.push({ start: open.start, end: markdown.length + 1, image: false });
  return ranges;
}

// Record spans that can extend beyond the few lines probed during a drag.
// Only offsets cross the worker boundary, never the document tree.
export function imageContext(markdown: string) {
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const ranges: ImageRange[] = [];
  const tree = parseMarkdown(markdown.slice(bom));
  if (markdown.includes("<!-- kh-image ")) applyImageLayouts(tree);
  visit(tree, (node, _, parent) => {
    let start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const image = node.type === "image" || node.type === "imageReference";
    const bare = node.type === "link" && markdown[bom + start] !== "[";
    if (!bare && (node.type === "link" || node.type === "linkReference")) {
      start = node.children.at(-1)?.position?.end.offset ?? start + 1;
    } else if (!image && !bare && node.type !== "definition" && node.type !== "code" && node.type !== "inlineCode" && node.type !== "html") {
      return;
    }
    // Only blank-terminated HTML blocks consume a filled separator. Inline
    // tags, comments and explicitly terminated HTML blocks stop before it.
    const blankTerminated = node.type === "html" && (parent?.type === "root" || parent?.type === "listItem" || parent?.type === "blockquote")
      && !/^<(?:[!?]|(?:script|pre|style|textarea)(?:\s|>|$))/i.test(node.value);
    const extra = blankTerminated && markdown.startsWith("\n\n", bom + end) ? 2
      : node.type === "code" || (bare && markdown[bom + start] !== "<") ? 1 : 0;
    ranges.push({ start: start + bom, end: end + bom + extra, image });
  });
  return ranges;
}
