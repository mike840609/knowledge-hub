import { sanitizeLinkHref } from "@milkdown/kit/preset/commonmark";
import { Fragment, Slice, type Mark, type Node as ProseNode, type Schema } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { withoutImageWidth } from "@/lib/image-sizes";
import { isSharedOrEmbeddedImage } from "@/lib/note-images";
import { imagePolicyCtx, pastedImageSource } from "./paste-images";

/**
 * A pasted link keeps its address only if the editor draws it: an address with no scheme (a path, a document
 * `.md` link, `#anchor`) or one of `http:`, `https:`, `mailto:`, `tel:`, `ftp:` — an allowlist, Milkdown's
 * `sanitizeLinkHref`, the rule its own link view applies. Any other link (`javascript:`, `data:`, `vbscript:`, and
 * app schemes such as `obsidian://`) keeps its text and loses the link: the editor shows it with no address, so the
 * person pasting never sees what it holds, the reader opens none of them either, and the saved Markdown is what
 * exports, agents and other readers are given (links-and-paste spec, decision 5). Only pasted content: a link
 * written in the Markdown source is kept as written.
 */
export function sanitizePastedLinks(fragment: Fragment, schema: Schema, intoCode = false) {
  let rejectedImage = false;
  const link = schema.marks.link;
  const unsafe = (mark: Mark) => {
    const href = sanitizeLinkHref(mark.attrs.href);
    if (!href) return true;
    // A copied thumbnail may wrap the image in a link to the same grant.
    try {
      if (!isSharedOrEmbeddedImage(new URL(href, window.location.origin))) return false;
    } catch {
      // Non-URL document links still follow the editor's link policy.
      return false;
    }
    rejectedImage = true;
    return true;
  };
  const visit = (content: Fragment, parentIsCode = intoCode): Fragment => {
    let changed = false;
    const nodes: ProseNode[] = [];
    content.forEach((node) => {
      const mark = link?.isInSet(node.marks);
      let next = mark && unsafe(mark) ? node.mark(mark.removeFromSet(node.marks)) : node;
      // An image's address copied from a page can name the size on screen. The document gets the image.
      const kept = link?.isInSet(next.marks);
      const href = kept && withoutImageWidth(String(kept.attrs.href));
      if (kept && href !== kept.attrs.href) next = next.mark(kept.type.create({ ...kept.attrs, href }).addToSet(next.marks));
      if (next.isText && !parentIsCode && !next.marks.some(({ type }) => type.spec.code || type.name === "inlineCode")) {
        const text = withoutImageWidth(next.text!);
        if (text !== next.text) next = schema.text(text, next.marks);
      }
      // Markdown pastes (including worker-parsed documents) skip the HTML
      // image rule. Inspect actual nodes so code examples stay untouched.
      if (next.type === schema.nodes.image) {
        const src = pastedImageSource(String(next.attrs.src ?? ""));
        if (src === null) {
          rejectedImage = true;
          changed = true;
          return;
        }
        if (src !== next.attrs.src) next = next.type.create({ ...next.attrs, src }, null, next.marks);
      }
      if (next.content.size) {
        const inner = visit(next.content, next.type.spec.code);
        if (inner !== next.content) next = next.copy(inner);
      }
      if (next !== node) changed = true;
      nodes.push(next);
    });
    return changed ? Fragment.fromArray(nodes) : content;
  };
  const content = visit(fragment);
  return { content, rejectedImage };
}

/** Applied to every paste and drop ProseMirror parses, and to the pastes this editor builds that run these hooks. */
export const pasteLinks = $prose(ctx => new Plugin({
  props: {
    transformPasted: (slice, view) => {
      // Internal drags pass the existing slice through this clipboard hook too.
      // Earlier transforms rebuild the slice. Require identical nodes, marks and attributes.
      if (view.dragging?.slice.eq(slice)) return slice;
      const { content, rejectedImage } = sanitizePastedLinks(slice.content, view.state.schema, view.state.selection.$from.parent.type.spec.code);
      if (rejectedImage) ctx.get(imagePolicyCtx.key).onImageRejected?.();
      return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
    },
  },
}));
