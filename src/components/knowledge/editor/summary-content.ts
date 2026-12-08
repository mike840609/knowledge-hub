import type { Mark, Node as ProseNode, NodeType, Schema } from "@milkdown/kit/prose/model";
import { Fragment } from "@milkdown/kit/prose/model";
import type { Transaction } from "@milkdown/kit/prose/state";
import { summaryHrefAllowed } from "@/shared/markdown/summary-html";

/**
 * The link mark a summary may hold: its href exactly as held, with no `title`
 * and no other attribute, or null when the writer cannot write it
 * (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md,
 * decisions 4 and 6).
 */
export function summaryLinkMark(mark: Mark): Mark | null {
  if (mark.type.name !== "link") return null;
  const href = String(mark.attrs.href ?? "");
  return summaryHrefAllowed(href) ? mark.type.create({ href }) : null;
}

/**
 * The marks a summary may keep: `link` only, through `summaryLinkMark`; every
 * other textblock keeps its own allowed marks.
 */
export function summaryAllowedMarks(type: NodeType, marks: readonly Mark[]): readonly Mark[] {
  const allowed = type.allowedMarks(marks);
  if (type.name !== "details_summary") return allowed;
  const out: Mark[] = [];
  for (const mark of allowed) {
    if (mark.type.name !== "link") { out.push(mark); continue; }
    const link = summaryLinkMark(mark);
    if (link) out.push(link);
  }
  return out;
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

/**
 * Normalizes every link mark in every toggle list's title: a link the writer
 * cannot write is taken off (its words stay) and every link is rebuilt without
 * a `title`, through `summaryLinkMark`. Runs in the details plugin's
 * `appendTransaction` after a non-history change, the one after-the-fact door
 * for clipboard HTML, a Markdown paste, a drop or a command (decision 6).
 * Answers whether it changed the document.
 */
export function normalizeSummaryLinks(tr: Transaction): boolean {
  const changes: { from: number; to: number; mark: Mark; normalized: Mark | null }[] = [];
  tr.doc.descendants((node, pos) => {
    if (node.type.name !== "details_summary") return true;
    node.descendants((child, offset) => {
      if (!child.isText) return true;
      const link = child.marks.find((mark) => mark.type.name === "link");
      if (!link) return true;
      const normalized = summaryLinkMark(link);
      if (!normalized || !normalized.eq(link)) changes.push({ from: pos + 1 + offset, to: pos + 1 + offset + child.nodeSize, mark: link, normalized });
      return true;
    });
    return false;
  });
  for (const { from, to, mark, normalized } of changes) {
    tr.removeMark(from, to, mark.type);
    if (normalized) tr.addMark(from, to, normalized);
  }
  return changes.length > 0;
}
