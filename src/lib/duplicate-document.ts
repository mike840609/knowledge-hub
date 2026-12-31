import { contentOwnsTitle } from "@/lib/authored-title";
import { UNTITLED } from "@/lib/untitled";
import { findWikiLinks } from "@/modules/knowledge/domain/document-links";
import { parseMarkdown } from "@/shared/markdown/parse";
import { toMarkdown } from "mdast-util-to-markdown";
import { SKIP, visit } from "unist-util-visit";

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
 * not the title is content, and stays.
 */
export function duplicateMarkdown(original: { title: string; markdown: string }, title: string): string {
  const { markdown } = original;
  if (title === original.title.trim() || !contentOwnsTitle(original)) return markdown;
  const lines = markdown.split(/\r?\n/);
  const index = lines.findIndex((line) => line.trim() !== "");
  if (index === -1) return markdown;
  const match = /^(\s{0,3}#\s+).*$/.exec(lines[index]);
  if (!match) return markdown;
  // A bound wikilink projects only its alias into the title. Keep the
  // original markup, including the distinction between links and examples.
  const hasWiki = lines[index].includes("[[");
  if (hasWiki && title === original.title.trim() + SUFFIX) {
    lines[index] = lines[index].trimEnd().replace(/[ \t]+#+$/, "") + SUFFIX;
    return lines.join("\n");
  }
  // At the title limit a cut can fall inside a link. Keep whole references
  // below the renamed heading, just as we keep its pictures.
  const retained: string[] = [];
  if (hasWiki || lines[index].includes("![")) {
    const body = markdown.replace(/^\uFEFF/, "");
    const heading = parseMarkdown(body).children[0];
    if (heading?.type === "heading") visit(heading, node => {
      if (node.type === "text") {
        for (const { index, length } of findWikiLinks(node, body)) {
          const value = node.value.slice(index + 2, index + length - 2);
          const label = toMarkdown({ type: "paragraph", children: [{ type: "text", value }] }).trimEnd();
          retained.push(`[[${label}]]`);
        }
      }
      if (node.type !== "image" && node.type !== "imageReference" && node.type !== "link" && node.type !== "linkReference") return;
      const { position } = node;
      if (position) retained.push(body.slice(position.start.offset, position.end.offset));
      return SKIP;
    });
  }
  // The title has already lost its Markdown delimiters. Treat it as text
  // so a code example in the original heading cannot become a live image.
  lines[index] = toMarkdown({
    type: "heading", depth: 1,
    children: [{ type: "text", value: title.replace(/[\r\n]+/g, " ") }],
  }).trimEnd().replace(/^# /, match[1]);
  if (retained.length) {
    if (lines[index + 1]?.trim()) lines.splice(index + 1, 0, "");
    lines.splice(index + 1, 0, "", retained.join(" "));
  }
  return lines.join("\n");
}
