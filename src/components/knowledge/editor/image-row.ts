import type { Fragment, Node as ProseNode } from "@milkdown/kit/prose/model";
import type { MarkdownNode, NodeSchema, SerializerState } from "@milkdown/kit/transformer";
import { IMAGE_ROW_MARKER, imageRowSize, type ImageRowSize } from "@/shared/markdown/image-row";

/**
 * A row of pictures (image rows spec) is an ordinary paragraph that carries `imageRow`, so links to it, comments,
 * Turn into, moves, lists and quotes treat it as one. This file is what the schema needs: telling a row, and its
 * DOM and Markdown. Editing around a row is `image-row-editing.ts`.
 */
const ATTRIBUTE = "data-kh-image-row";

/** A space, or a line end of the source, which Milkdown keeps as a hard break it marks as inline. */
export const isRowSpace = (node: ProseNode) =>
  node.isText ? /^[ \t\r\n]*$/.test(node.text!) : node.type.name === "hardbreak" && node.attrs.isInline === true;

/** The row these nodes would make: two or three pictures, a link each at most, and nothing else but space. `remarkImageRow`'s own test. */
export function rowSize(content: Fragment | readonly ProseNode[]): ImageRowSize | null {
  let pictures = 0;
  let fits = true;
  content.forEach((node: ProseNode) => {
    const image = node.type.name === "image";
    fits &&= image ? node.marks.every(mark => mark.type.name === "link") : isRowSpace(node) && !node.marks.length;
    if (image) pictures++;
  });
  return fits ? imageRowSize(pictures) : null;
}

export const isImageRow = (node: ProseNode | null | undefined): boolean => !!node?.attrs.imageRow && rowSize(node.content) !== null;

/** The pictures of the row at `pos`, each with its own position. */
export function rowPictures(row: ProseNode, pos: number) {
  const pictures: { node: ProseNode; pos: number }[] = [];
  row.forEach((node, offset) => { if (node.type.name === "image") pictures.push({ node, pos: pos + 1 + offset }); });
  return pictures;
}

/** What ends the paragraph in Markdown, and only while it still is a row: a stale attribute marks nothing. */
export function closeRow(state: SerializerState, node: ProseNode) {
  if (isImageRow(node)) state.addNode("html", undefined, IMAGE_ROW_MARKER);
}

/** The pictures `remarkImageRow` gathered in this paragraph, with the attributes they give it. */
export function parsedRow(node: MarkdownNode): { attrs: { imageRow: ImageRowSize }; children: MarkdownNode[] } | null {
  const row = node.children?.[0];
  if (row?.type !== "imageRow" || !row.children) return null;
  const pictures = row.children.filter(child => child.type !== "text" && child.type !== "break").length;
  // Two links side by side to one address would be drawn, and written back, as one link round both pictures.
  const children = row.children.flatMap((child, index, all) => {
    const before = all[index - 1];
    const same = child.type === "link" && before?.type === "link" && child.url === before.url && child.title === before.title;
    return same ? [{ type: "text", value: " " }, child] : [child];
  });
  return { attrs: { imageRow: pictures as ImageRowSize }, children };
}

export function imageRowParagraph(spec: NodeSchema): NodeSchema {
  return {
    ...spec,
    attrs: { ...spec.attrs, imageRow: { default: null } },
    parseDOM: spec.parseDOM?.map(rule => ({
      ...rule, getAttrs: (dom: HTMLElement) => ({ imageRow: imageRowSize(Number(dom.getAttribute(ATTRIBUTE))) }),
    })) as NodeSchema["parseDOM"],
    toDOM: node => {
      const drawn = spec.toDOM!(node) as [string, Record<string, unknown>, 0];
      return isImageRow(node) ? [drawn[0], { ...drawn[1], [ATTRIBUTE]: String(node.attrs.imageRow) }, 0] : drawn;
    },
    toMarkdown: {
      ...spec.toMarkdown,
      runner: (state, node) => {
        if (!isImageRow(node)) return spec.toMarkdown.runner(state, node);
        state.openNode("paragraph").next(node.content);
        closeRow(state, node);
        state.closeNode();
      },
    },
  };
}
