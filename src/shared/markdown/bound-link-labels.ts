import type { Nodes } from "mdast";
import { toString } from "mdast-util-to-string";

/** Page picks bind duplicate titles by id. A table escapes the separator in Markdown. */
export function boundLinkLabels(text: string): string {
  return text.replace(/(?<!!)\[\[kh:doc:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:#[^\]|\n]{0,512})?\\?\|([^\]\n]{1,512})\]\]/gi, "$1");
}

/** Keep literal examples and existing Markdown links intact. Slugs continue to use the original heading. */
export function headingLabel(node: Nodes, html?: (value: string) => string): string {
  if (node.type === "text") return boundLinkLabels(node.value);
  if (node.type === "html" && html) return html(node.value);
  if (node.type === "link" || node.type === "linkReference" || !("children" in node)) return toString(node);
  return node.children.map(child => headingLabel(child, html)).join("");
}
