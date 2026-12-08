import type { Mark, Node as ProseNode, NodeType, Schema } from "@milkdown/kit/prose/model";
import { Fragment } from "@milkdown/kit/prose/model";
import { summaryHrefAllowed } from "@/shared/markdown/summary-html";

/**
 * The marks a summary may keep: `link` only, and only an href the summary
 * writer can write (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md,
 * decisions 6 and 8). Every other textblock keeps its own allowed marks.
 */
export function summaryAllowedMarks(type: NodeType, marks: readonly Mark[]): readonly Mark[] {
  const allowed = type.allowedMarks(marks);
  if (type.name !== "details_summary") return allowed;
  return allowed.filter((mark) => mark.type.name !== "link" || summaryHrefAllowed(String(mark.attrs.href ?? "")));
}

/** `content` with every node's marks filtered to what `type` allows (and a summary allows a representable link). */
export function marksAs(content: Fragment, type: NodeType): Fragment {
  let out = Fragment.empty;
  content.forEach((node) => { out = out.addToEnd(node.mark(summaryAllowedMarks(type, node.marks))); });
  return out;
}

/**
 * The one normalizer for every path that builds a summary from another block's
 * inline content (decision 8): text with its marks filtered to `link`, a hard
 * break as a space, a `wiki_link` as its raw `[[…]]` text (never a node), an
 * image as its alt text, and anything else as its text content.
 */
export function summaryFromInline(content: Fragment, schema: Schema): Fragment {
  const type = schema.nodes.details_summary;
  const out: ProseNode[] = [];
  const push = (value: string) => { if (value) out.push(schema.text(value)); };
  content.forEach((node) => {
    if (node.isText) out.push(schema.text(node.text!, summaryAllowedMarks(type, node.marks)));
    else if (node.type.name === "hardbreak") push(" ");
    else if (node.type.name === "wiki_link") push(String(node.attrs.raw ?? ""));
    else if (node.type.name === "image") push(String(node.attrs.alt ?? ""));
    else push(node.textContent);
  });
  return Fragment.fromArray(out);
}
