import type { Nodes, Root } from "mdast";
import type {} from "mdast-util-to-hast";

export type ImageLayout = { width: number | null; align: "left" | "center" | "right" };
export const MIN_IMAGE_WIDTH = 25;

export function parseImageLayout(value: unknown): ImageLayout | null {
  if (typeof value !== "string") return null;
  const match = /^width=(auto|[1-9]\d%|100%) align=(left|center|right)$/.exec(value);
  if (!match) return null;
  const width = match[1] === "auto" ? null : Number.parseInt(match[1], 10);
  if (width !== null && width < MIN_IMAGE_WIDTH) return null;
  return { width, align: match[2] as ImageLayout["align"] };
}

export function imageLayoutValue({ width, align }: ImageLayout) {
  return "width=" + (width === null ? "auto" : width + "%") + " align=" + align;
}

export function imageLayoutStyle({ width, align }: ImageLayout) {
  return {
    display: "block",
    width: width === null ? "fit-content" : width + "%",
    marginLeft: align === "left" ? "0" : "auto",
    marginRight: align === "right" ? "0" : "auto",
  };
}

const prefix = "<!-- kh-image ";
const suffix = " -->";

export const imageLayoutComment = (layout: ImageLayout) => prefix + imageLayoutValue(layout) + suffix;

export function imageLayoutAfter(node: Nodes | undefined) {
  if (node?.type !== "html" || !node.value.startsWith(prefix) || !node.value.endsWith(suffix)) return null;
  return parseImageLayout(node.value.slice(prefix.length, -suffix.length));
}

/** Keep the original destination and title. Only an immediately adjacent,
 * fully recognised comment travels with the image, including its source span. */
export function applyImageLayouts(tree: Root) {
  function walk(parent: Nodes) {
    if (!("children" in parent)) return;
    const children = parent.children;
    let write = 0;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type === "image" || child.type === "imageReference") {
        const next = children[i + 1];
        const layout = imageLayoutAfter(next);
        if (layout) {
          child.data = { ...child.data, hProperties: { ...child.data?.hProperties, "data-kh-layout": imageLayoutValue(layout) } };
          if (child.position && next.position) child.position.end = next.position.end;
          i++;
        }
      } else if ("children" in child) walk(child);
      if (write < i) children[write] = child;
      write++;
    }
    if (write < children.length) children.length = write;
  }
  walk(tree);
}

export const remarkImageLayout = () => applyImageLayouts;
