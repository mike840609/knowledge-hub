import { UNTITLED, contentOwnsTitle } from "@/lib/authored-title";
import { parseMarkdown } from "@/shared/markdown/parse";
import { toMarkdown } from "mdast-util-to-markdown";
import { visit } from "unist-util-visit";

const SUFFIX = " copy";
const MAX_TITLE = 512;

/**
 * The title a duplicate is saved under. A copy must be distinguishable in the
 * tree at a glance, so it says so; a title long enough to fill the column gives
 * up characters rather than the suffix, because the suffix is the point.
 */
export function duplicateTitle(title: string): string {
  const base = title.trim();
  // A page nobody named has no name to make a copy of; "Untitled copy" would be a name somebody typed.
  if (!base || base === UNTITLED) return UNTITLED;
  if (base.length + SUFFIX.length <= MAX_TITLE) return `${base}${SUFFIX}`;
  return `${base.slice(0, MAX_TITLE - SUFFIX.length).trimEnd()}${SUFFIX}`;
}

/**
 * When the page's title is the H1 it opens with, the title field cannot name
 * the copy — the H1 would keep showing the original. Renaming that line keeps
 * the tree, the header and the content saying the same thing. An H1 that is
 * not the title is content, and stays. The copy keeps real images below the new title.
 */
export function duplicateMarkdown(original: { title: string; markdown: string }, title: string): string {
  const { markdown } = original;
  if (!contentOwnsTitle(original)) return markdown;
  const lines = markdown.split(/\r?\n/);
  const index = lines.findIndex((line) => line.trim() !== "");
  if (index === -1) return markdown;
  const match = /^(\s{0,3}#\s+).*$/.exec(lines[index]);
  if (!match) return markdown;
  const images: string[] = [];
  if (lines[index].includes("![")) {
    const body = markdown.replace(/^\uFEFF/, "");
    const heading = parseMarkdown(body).children[0];
    if (heading?.type === "heading") visit(heading, (node, _, parent) => {
      if (node.type !== "image" && node.type !== "imageReference") return;
      const linked = (parent?.type === "link" || parent?.type === "linkReference") && parent.children.length === 1;
      const position = (linked ? parent : node).position;
      if (position) images.push(body.slice(position.start.offset, position.end.offset));
    });
  }
  // The title has already lost its Markdown delimiters. Treat it as text
  // so a code example in the original heading cannot become a live image.
  lines[index] = toMarkdown({
    type: "heading", depth: 1,
    children: [{ type: "text", value: title.replace(/[\r\n]+/g, " ") }],
  }).trimEnd().replace(/^# /, match[1]);
  if (images.length) {
    if (lines[index + 1]?.trim()) lines.splice(index + 1, 0, "");
    lines.splice(index + 1, 0, "", images.join(" "));
  }
  return lines.join("\n");
}
