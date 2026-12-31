import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Fragment, Slice, type Mark, type Node as ProseNode, type NodeType } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { AddMarkStep } from "@milkdown/kit/prose/transform";
import { $inputRule, $node, $prose, $remark } from "@milkdown/kit/utils";
import type { State } from "mdast-util-to-markdown";
import { findWikiLinks, parseWikiLinkParts } from "@/modules/knowledge/domain/document-links";
import { isDocumentWikiTarget } from "@/modules/knowledge/domain/link-resolution";
import { shownText } from "@/modules/knowledge/domain/replace-wiki-links";
import { remarkWikiLinks } from "./remark-wikilinks";

/**
 * A `[[wikilink]]` in the rendered editor: one node that holds the link as it reads (`raw`, brackets
 * included) and writes it back exactly so. As text the editor would write it back escaped
 * (`\[\[x]]`), which is no link — and the link index, the graph and every backlink would lose it
 * the next time the document was saved from here.
 *
 * Only `raw` is stored. What the link points at and what it shows are worked out from it
 * (`parseWikiLinkParts`), so there is no second copy to disagree with it.
 */
const ATTRIBUTE = "data-kh-wiki-raw";

const wikiLinkRemark = $remark("khWikiLink", () => remarkWikiLinks);

export const wikiLinkNode = $node("wiki_link", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  attrs: { raw: { default: "" } },
  parseDOM: [{ tag: `span[${ATTRIBUTE}]`, getAttrs: (dom) => ({ raw: (dom as HTMLElement).getAttribute(ATTRIBUTE) ?? "" }) }],
  toDOM: (node) => {
    const raw = String(node.attrs.raw);
    const parts = parseWikiLinkParts(raw.slice(2, -2));
    const shown = shownText(parts);
    // A page's id says nothing to a reader: a link bound to one is titled by what it shows.
    return ["span", { class: "kh-wikilink", [ATTRIBUTE]: raw, title: isDocumentWikiTarget(parts.target) ? shown : raw }, shown];
  },
  parseMarkdown: {
    match: (node) => node.type === "wikiLink",
    runner: (state, node, type) => {
      state.addNode(type, { raw: String(node.value) });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "wiki_link",
    runner: (state, node) => {
      // A node of our own, written out by the `wikiLink` handler of `configureWikiLinkStringify`, as it holds it.
      state.addNode("wikiLink", undefined, String(node.attrs.raw));
    },
  },
}));

/** A piece of text that is a wikilink (`raw`), or text that is not. */
export type WikiLinkPiece = string | { raw: string };

/**
 * `[[…]]` in plain text — typed, or pasted from somewhere that carries no Markdown structure — cut
 * out of it. The same `findWikiLinks` decides what a link is, except that plain text has no source
 * to consult for escapes, so a backslash right before the brackets stands for the escape: a person
 * who pastes Markdown they wrote as `\[\[x\]\]` meant it as text.
 */
export function splitWikiLinkText(text: string): WikiLinkPiece[] {
  const pieces: WikiLinkPiece[] = [];
  let cursor = 0;
  for (const match of findWikiLinks({ value: text }, "")) {
    if (text[match.index - 1] === "\\") continue;
    if (match.index > cursor) pieces.push(text.slice(cursor, match.index));
    pieces.push({ raw: text.slice(match.index, match.index + match.length) });
    cursor = match.index + match.length;
  }
  if (cursor < text.length) pieces.push(text.slice(cursor));
  return pieces;
}

/** Text that is being shown, or is already inside a link, is not where a wikilink starts. */
export const keepsAsText = (mark: Mark) => mark.type.spec.code === true || mark.type.name === "link";

/** Typing the closing `]]` of `[[…]]` makes it a node. */
const wikiLinkInputRule = $inputRule(
  (ctx) =>
    // U+FFFC represents an inline node. Never replace an image with its placeholder.
    new InputRule(/(?<![!\\])\[\[[^[\]\n\ufffc]+\]\]$/, (state, match, start, end) => {
      const raw = match[0];
      if (findWikiLinks({ value: raw }, "").length !== 1) return null;
      if (state.doc.resolve(start).marks().some(keepsAsText)) return null;
      return state.tr.replaceWith(start, end, wikiLinkNode.type(ctx).create({ raw }));
    }),
);

function convertPasted(fragment: Fragment, link: NodeType, inCode: boolean): Fragment {
  const out: ProseNode[] = [];
  fragment.forEach((node) => {
    if (!node.isText) {
      out.push(node.copy(convertPasted(node.content, link, inCode || node.type.spec.code === true)));
    } else if (inCode || node.marks.some(keepsAsText)) {
      out.push(node);
    } else {
      for (const piece of splitWikiLinkText(node.text ?? "")) {
        out.push(typeof piece === "string" ? node.type.schema.text(piece, node.marks) : link.create({ raw: piece.raw }, null, node.marks));
      }
    }
  });
  return Fragment.fromArray(out);
}

/**
 * Pasted text that holds `[[…]]` gets its links made into nodes. Text that reads as Markdown goes
 * through the parser (`markdown-paste.ts`) and arrives with the node already; any other text pastes
 * as text, and without this a pasted `[[x]]` in it would be written back escaped like any other. Copy and paste inside the editor already carries the node (`parseDOM`).
 */
const wikiLinkPaste = $prose(
  (ctx) =>
    new Plugin({
      props: {
        transformPasted: (slice, view) => {
          // The slice does not say where it lands: text pasted into a code block arrives without a
          // code block around it, so the place of the paste is asked for here.
          // Marks in force at the caret: the stored ones when there are some (the end of a code span is not
          // inside it unless someone turned the mark on), else those of the text it sits in.
          const { $from } = view.state.selection;
          const marks = view.state.storedMarks ?? $from.marks();
          if ($from.parent.type.spec.code === true || marks.some(keepsAsText)) return slice;
          return new Slice(convertPasted(slice.content, wikiLinkNode.type(ctx), false), slice.openStart, slice.openEnd);
        },
      },
    }),
);

/**
 * A link mark is never laid on a wikilink. Linking a selection that holds one (a pasted URL, the toolbar's
 * link field, ⌘K) would otherwise mark the node too, and it would be written `[see [[X]] now](url)`: link
 * text, which the extractor does not count, so the wikilink's edge would be lost on save. Whatever path
 * adds the mark, it is taken off the node again in the same step, so the link covers only the text around
 * it and the wikilink is written back as it was read. A document that already holds such a link is left
 * as written: only marks added now are looked at.
 */
const wikiLinkRefusesLinkMark = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey("khWikiLinkRefusesLinkMark"),
      appendTransaction(transactions, _old, state) {
        const link = state.schema.marks.link;
        if (!link) return null;
        const ranges: [number, number][] = [];
        transactions.forEach((transaction, t) => transaction.steps.forEach((step, index) => {
          if (!(step instanceof AddMarkStep) || step.mark.type !== link) return;
          // Where the step's range is now, after what followed it in this transaction and the later ones.
          const maps = [...transaction.mapping.slice(index + 1).maps, ...transactions.slice(t + 1).flatMap((next) => next.mapping.maps)];
          const from = maps.reduce((pos, map) => map.map(pos, 1), step.from);
          const to = maps.reduce((pos, map) => map.map(pos, -1), step.to);
          if (from < to) ranges.push([from, to]);
        }));
        if (!ranges.length) return null;
        const type = wikiLinkNode.type(ctx);
        const tr = state.tr;
        for (const [from, to] of ranges) {
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type === type && link.isInSet(node.marks)) tr.removeMark(pos, pos + node.nodeSize, link);
          });
        }
        return tr.docChanged ? tr : null;
      },
    }),
);

/** Everything the editor needs to hold a wikilink as a node. `configureWikiLinkStringify` is the other half. */
export const wikiLinkPlugins = [...wikiLinkRemark, wikiLinkNode, wikiLinkInputRule, wikiLinkPaste, wikiLinkRefusesLinkMark];

/**
 * What the serialiser needs besides the node: a `wikiLink` written out as it was held, and Milkdown's
 * `text` handler kept from returning a literal `[[` unescaped.
 *
 * Applied with `ctx.update(remarkStringifyOptionsCtx, …)` while the editor is configured — a remark
 * plugin cannot do it, because `handlers` in the options win over an extension's.
 */
export function configureWikiLinkStringify(ctx: Ctx): void {
  ctx.update(remarkStringifyOptionsCtx, (previous) => {
    const previousText = previous.handlers?.text;
    return {
      ...previous,
      handlers: {
        ...previous.handlers,
        wikiLink: (node: { value: string }, _parent: unknown, state: State) => {
          const value = String(node.value);
          // A pipe in a table cell ends the cell unless it is escaped; the text keeps it plain.
          return state.stack.includes("tableCell") ? value.replace(/\|/g, "\\|") : value;
        },
        text: (node, parent, state, info) => {
          const value = node.value;
          // Milkdown returns text that ends in a space and has no `*`, `_` or `\` as it is, without
          // escaping anything — so a `[[` the author escaped, written before a wikilink, would come
          // back as a link. Escape the text and put the trailing space back as it was.
          if (value.includes("[[") && /\s$/.test(value)) {
            const trimmed = value.replace(/\s+$/, "");
            return state.safe(trimmed, { ...info, encode: [], after: value.charAt(trimmed.length) }) + value.slice(trimmed.length);
          }
          return previousText ? previousText(node, parent, state, info) : state.safe(value, info);
        },
      },
    };
  });
}
