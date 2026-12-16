import type { Nodes, Root } from "mdast";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";

type Span = { source: number; editor: number; length: number };

export function sourceBounds(tree: Root) {
  const bounds: { start: number; end: number }[] = [];
  function visit(node: Nodes) {
    if (["paragraph", "heading", "code", "tableCell"].includes(node.type)) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) bounds.push({ start, end });
    } else if ("children" in node) node.children.forEach(visit);
  }
  visit(tree);
  return bounds;
}

/** Pair inline runs with their spelling in the actual source (which may differ from the
 * serializer's output). Bound searches by paragraph so repeated text and link URLs
 * in earlier blocks cannot capture the caret. Markdown punctuation maps to nearby text. */
export function sourceCaret(doc: ProseNode, markdown: string, bounds: ReturnType<typeof sourceBounds>, from: "source" | "editor", position: number) {
  const blocks: { node: ProseNode; start: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    blocks.push({ node, start: pos + 1 });
    return false;
  });

  const to = from === "source" ? "editor" : "source";
  let nearest = from === "source" ? blocks[0]?.start ?? 0 : 0;
  let distance = Infinity;
  function consider(span: Span) {
    const offset = Math.max(0, Math.min(position - span[from], span.length));
    const gap = Math.abs(position - span[from] - offset);
    if (gap < distance) {
      distance = gap;
      nearest = span[to] + offset;
    }
  }
  // Custom HTML and unpersisted empty paragraphs can make the two trees differ.
  // In that case keep searching in document order without relying on block indices.
  let cursor = 0;
  for (const [index, block] of blocks.entries()) {
    const bound = bounds.length === blocks.length ? bounds[index] : undefined;
    // Delimiters (notably a heading's hashes or a code fence) belong to this
    // block even when another paragraph's visible text happens to be closer.
    const inside = bound && from === "source" && position >= bound.start && position <= bound.end;
    if (inside) distance = Infinity;
    if (bound) cursor = bound.start;
    const end = bound?.end ?? markdown.length;
    const before = cursor;
    block.node.forEach((inline, offset) => {
      const text = inline.text ?? (inline.type.name === "wiki_link" ? String(inline.attrs.raw) : "");
      if (!text) return;
      const at = markdown.slice(cursor, end).indexOf(text);
      if (at < 0) return;
      cursor += at;
      const editor = block.start + offset;
      consider({ source: cursor, editor, length: inline.isText ? text.length : 0 });
      cursor += text.length;
      if (!inline.isText) consider({ source: cursor, editor: editor + inline.nodeSize, length: 0 });
    });
    if (cursor === before) consider({ source: cursor, editor: block.start, length: 0 });
    if (inside || distance === 0) break;
  }
  return nearest;
}
