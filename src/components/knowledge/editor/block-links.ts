import { blockquoteSchema, codeBlockSchema, paragraphSchema } from "@milkdown/kit/preset/commonmark";
import { extendListItemSchemaForTask } from "@milkdown/kit/preset/gfm";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import type { NodeSchema, MarkdownNode } from "@milkdown/kit/transformer";
import { blockLinkMarker, isBlockId } from "@/shared/markdown/remark-block-links";
import { closeRow, imageRowParagraph, parsedRow } from "./image-row";

function markdownId(node: MarkdownNode): string | null {
  const id = (node.data as { hProperties?: { id?: unknown } } | undefined)?.hProperties?.id;
  return isBlockId(id) ? id : null;
}

function anchoredBlock(spec: NodeSchema, parse: NodeSchema["parseMarkdown"]["runner"]): NodeSchema {
  return {
    ...spec,
    attrs: { ...spec.attrs, blockId: { default: null } },
    parseMarkdown: { ...spec.parseMarkdown, runner: parse },
    toMarkdown: {
      ...spec.toMarkdown,
      runner: (state, node) => {
        if (isBlockId(node.attrs.blockId)) state.addNode("html", undefined, blockLinkMarker(node.attrs.blockId));
        spec.toMarkdown.runner(state, node);
      },
    },
  };
}

export const linkedQuote = blockquoteSchema.extendSchema(previous => ctx =>
  anchoredBlock(previous(ctx), (state, node, type) => {
    state.openNode(type, { blockId: markdownId(node) }).next(node.children).closeNode();
  }));

export function linkedTable(spec: NodeSchema): NodeSchema {
  return anchoredBlock(spec, (state, node, type) => {
    const blockId = markdownId(node);
    if (!blockId) return spec.parseMarkdown.runner(state, node, type);
    // Match the GFM table schema's propagation of column alignment and header row.
    const rows = (node.children as MarkdownNode[]).map((row, index) => ({
      ...row, align: node.align, isHeader: index === 0,
    }));
    state.openNode(type, { blockId }).next(rows).closeNode();
  });
}

export const linkedParagraph = paragraphSchema.extendSchema(previous => ctx => {
  const spec = imageRowParagraph(previous(ctx));
  return anchoredBlock(spec, (state, node, type) => {
    const blockId = markdownId(node);
    const row = parsedRow(node);
    if (!blockId && !row) return spec.parseMarkdown.runner(state, node, type);
    state.openNode(type, { blockId, ...row?.attrs }).next(row?.children ?? node.children).closeNode();
  });
});

export const linkedCodeBlock = codeBlockSchema.extendSchema(previous => ctx => {
  const spec = previous(ctx);
  return anchoredBlock(spec, (state, node, type) => {
    const blockId = markdownId(node);
    if (!blockId) return spec.parseMarkdown.runner(state, node, type);
    state.openNode(type, { blockId, language: node.lang ?? "" });
    if (typeof node.value === "string" && node.value) state.addText(node.value);
    state.closeNode();
  });
});

export const linkedListItem = extendListItemSchemaForTask.extendSchema(previous => ctx => {
  const spec = previous(ctx);
  return {
    ...spec,
    attrs: { ...spec.attrs, blockId: { default: null } },
    parseMarkdown: {
      ...spec.parseMarkdown,
      runner(state, node, type) {
        const blockId = markdownId(node);
        if (!blockId) return spec.parseMarkdown.runner(state, node, type);
        const label = node.label != null ? `${node.label}.` : "•";
        const listType = node.label != null ? "ordered" : "bullet";
        const checked = node.checked == null ? null : Boolean(node.checked);
        // The same defaults as the runners this extends: task items are loose unless stated, and every
        // other item keeps the base schema's tight default.
        const spread = checked === null ? node.spread ?? false : node.spread ?? true;
        state.openNode(type, { blockId, label, listType, checked, spread }).next(node.children).closeNode();
      },
    },
    toMarkdown: {
      ...spec.toMarkdown,
      runner(state, node) {
        const { blockId, label, listType, spread, checked } = node.attrs;
        if (!isBlockId(blockId)) return spec.toMarkdown.runner(state, node);
        const paragraph = node.firstChild!;
        const trailingBreak = paragraph.lastChild?.type.name === "hardbreak" ? paragraph.lastChild.nodeSize : 0;
        const content = paragraph.content.cut(0, paragraph.content.size - trailingBreak);
        state.openNode("listItem", undefined, { label, listType, spread, checked });
        state.openNode("paragraph");
        if (content.size) state.next(content);
        else state.addNode("html", undefined, "<br />");
        closeRow(state, paragraph);
        state.addNode("html", undefined, blockLinkMarker(blockId)).closeNode();
        state.next(node.content.cut(paragraph.nodeSize)).closeNode();
      },
    },
  };
});

// The transaction and the view both need these positions. A ProseMirror
// document is immutable, so a selection change can reuse the same walk.
type BlockTarget = { id: string; from: number; to: number };
const targets = new WeakMap<ProseNode, BlockTarget[]>();

function blockTargets(doc: ProseNode) {
  const cached = targets.get(doc);
  if (cached) return cached;
  const result: BlockTarget[] = [];
  doc.descendants((node, from) => {
    const id = node.attrs.blockId;
    if (isBlockId(id)) result.push({ id, from, to: from + node.nodeSize });
    return !node.isTextblock;
  });
  targets.set(doc, result);
  return result;
}

export const blockLinkPlugin = $prose(() => new Plugin({
  props: {
    decorations(state) {
      const blocks = blockTargets(state.doc);
      if (!blocks.length) return null;
      return DecorationSet.create(state.doc, blocks.map(({ id, from, to }) => Decoration.node(from, to, { id })));
    },
  },
  // ProseMirror can carry attrs to both sides of a split. Keep the existing target, using the
  // previous node start to distinguish it from any newly generated fragment.
  appendTransaction(transactions, previous, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const blocks = blockTargets(state.doc);
    if (blocks.length < 2) return null;
    const links = new Map<string, number[]>();
    for (const { id, from } of blocks) {
      const positions = links.get(id) ?? [];
      positions.push(from);
      links.set(id, positions);
    }
    const duplicates = [...links].filter(([, positions]) => positions.length > 1);
    if (!duplicates.length) return null;
    const originals = new Map<string, number>();
    for (const { id, from } of blockTargets(previous.doc)) {
      originals.set(id, transactions.reduce((at, tr) => tr.mapping.map(at), from));
    }
    const tr = state.tr;
    for (const [id, positions] of duplicates) {
      const original = originals.get(id);
      const keep = original !== undefined && positions.includes(original) ? original : positions[0];
      for (const pos of positions) if (pos !== keep) {
        const node = tr.doc.nodeAt(pos)!;
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: null });
      }
    }
    return tr;
  },
}));
