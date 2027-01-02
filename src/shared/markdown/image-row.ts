import type { Nodes, Paragraph, Parent, PhrasingContent, Root } from "mdast";
import type {} from "mdast-util-to-hast";

/** Two or three pictures side by side. It ends the paragraph that holds them, and says nothing else. */
export const IMAGE_ROW_MARKER = "<!-- kh-image-row -->";

export type ImageRowSize = 2 | 3;
export const imageRowSize = (pictures: number): ImageRowSize | null => pictures === 2 || pictures === 3 ? pictures : null;

/** The pictures of one row, in place of the paragraph's own children. */
export interface ImageRow extends Parent { type: "imageRow"; children: PhrasingContent[] }

declare module "mdast" {
  interface PhrasingContentMap { imageRow: ImageRow }
  interface RootContentMap { imageRow: ImageRow }
}

const isPicture = (node: Nodes) => node.type === "image" || node.type === "imageReference";

/** A space or a line end. Milkdown reads a line end as a `break` it marks `isInline`. */
function isSpace(node: Nodes) {
  if (node.type === "text") return /^[ \t\r\n]*$/.test(node.value);
  return node.type === "break" && !!(node.data as { isInline?: boolean } | undefined)?.isInline;
}

function sizeOf(children: PhrasingContent[]): ImageRowSize | null {
  let pictures = 0;
  for (const child of children) {
    if (isSpace(child)) continue;
    const linked = child.type === "link" || child.type === "linkReference";
    if (!isPicture(linked && child.children.length === 1 ? child.children[0] : child)) return null;
    pictures++;
  }
  return imageRowSize(pictures);
}

/** The pictures a paragraph puts side by side, or null where its comment is missing or does not fit. */
export function imageRowIn(paragraph: Paragraph) {
  const last = paragraph.children.at(-1);
  if (last?.type !== "html" || last.value !== IMAGE_ROW_MARKER) return null;
  const children = paragraph.children.slice(0, -1);
  const size = sizeOf(children);
  return size && { size, children };
}

/** Tells a picture how many share its row, so that the reader can load a size that fits. It is not written into the page. */
export const ROW_PROPERTY = "data-kh-row";

/**
 * Put the pictures of a marked paragraph in an element of their own. The paragraph cannot carry the
 * mark itself: a tight list has no `<p>`, and a to-do's checkbox is drawn inside it.
 * Run it after block links, which end a list item, and after image layouts, which follow a picture.
 */
export function applyImageRows(tree: Root) {
  function walk(node: Nodes) {
    if (!("children" in node)) return;
    if (node.type !== "paragraph") return node.children.forEach(walk);
    const row = imageRowIn(node);
    if (!row) return;
    for (const child of row.children) {
      const picture = child.type === "link" || child.type === "linkReference" ? child.children[0] : child;
      if (isPicture(picture)) picture.data = { ...picture.data, hProperties: { ...picture.data?.hProperties, [ROW_PROPERTY]: String(row.size) } };
    }
    node.children = [{ type: "imageRow", children: row.children, data: { hName: "span", hProperties: { "data-kh-image-row": String(row.size) } } }];
  }
  walk(tree);
}

export const remarkImageRow = () => applyImageRows;
