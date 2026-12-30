import type { Root } from "mdast";
import { parseMarkdown } from "./parse";

/**
 * `parseMarkdown` for one piece of work that reads the same text more than once: a save reads it for its headings and
 * for its links. All of its readers share one tree, so one that changes the tree works on a copy, as
 * `extractDocumentLinks` does.
 */
export function parseOnce(): typeof parseMarkdown {
  const trees = new Map<string, Root>();
  return (markdown) => {
    const kept = trees.get(markdown);
    if (kept) return kept;
    const tree = parseMarkdown(markdown);
    trees.set(markdown, tree);
    return tree;
  };
}
