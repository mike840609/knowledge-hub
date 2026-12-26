import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { HeadingSlugger } from "@/shared/markdown/heading-slug";
import { headingText } from "./block-actions";

/** /toc lists top-level headings. Nested headings still count toward duplicate anchor suffixes. */
export function sections(doc: ProseNode) {
  const slugger = new HeadingSlugger();
  const result: { slug: string; text: string; depth: number }[] = [];
  doc.descendants((node, _pos, parent) => {
    if (node.type.name !== "heading") return;
    const text = headingText(node);
    const slug = slugger.slug(text);
    if (parent === doc) result.push({ slug, text: text.includes("[[") ? headingText(node, true) : text, depth: Number(node.attrs.level) });
  });
  return result;
}
