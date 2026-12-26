import { sanitizeLinkHref } from "@milkdown/kit/preset/commonmark";
import { Fragment, Slice, type Mark, type Node as ProseNode, type Schema } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";

/**
 * A pasted link keeps its address only if the editor draws it: an address with no scheme (a path, a document
 * `.md` link, `#anchor`) or one of `http:`, `https:`, `mailto:`, `tel:`, `ftp:` — an allowlist, Milkdown's
 * `sanitizeLinkHref`, the rule its own link view applies. Any other link (`javascript:`, `data:`, `vbscript:`, and
 * app schemes such as `obsidian://`) keeps its text and loses the link: the editor shows it with no address, so the
 * person pasting never sees what it holds, the reader opens none of them either, and the saved Markdown is what
 * exports, agents and other readers are given (links-and-paste spec, decision 5). Only pasted content: a link
 * written in the Markdown source is kept as written.
 */
export function dropUnsafeLinks(fragment: Fragment, schema: Schema): Fragment {
  const link = schema.marks.link;
  if (!link) return fragment;
  const unsafe = (mark: Mark) => mark.type === link && sanitizeLinkHref(mark.attrs.href) === "";
  const visit = (content: Fragment): Fragment => {
    let changed = false;
    const nodes: ProseNode[] = [];
    content.forEach((node) => {
      let next = node.marks.some(unsafe) ? node.mark(node.marks.filter((mark) => !unsafe(mark))) : node;
      if (next.content.size) {
        const inner = visit(next.content);
        if (inner !== next.content) next = next.copy(inner);
      }
      if (next !== node) changed = true;
      nodes.push(next);
    });
    return changed ? Fragment.fromArray(nodes) : content;
  };
  return visit(fragment);
}

/** Applied to every paste and drop ProseMirror parses, and to the pastes this editor builds that run these hooks. */
export const pasteLinks = $prose(() => new Plugin({
  props: {
    transformPasted: (slice, view) => {
      // Internal drags pass the existing slice through this clipboard hook too.
      // Earlier transforms rebuild the slice. Require identical nodes, marks and attributes.
      if (view.dragging?.slice.eq(slice)) return slice;
      const content = dropUnsafeLinks(slice.content, view.state.schema);
      return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
    },
  },
}));
