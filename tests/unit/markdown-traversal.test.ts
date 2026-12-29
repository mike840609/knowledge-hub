import type { Element, Root as HastRoot } from "hast";
import type { Root } from "mdast";
import { expect, it, vi } from "vitest";
import { rehypeCodeHighlight, rehypeCodeLines } from "@/components/knowledge/code-highlight";
import { remarkDetailsSubset, remarkHtmlSubset } from "@/shared/markdown/remark-html-subset";

it.each([
  ["reader", remarkHtmlSubset],
  ["editor", remarkDetailsSubset],
] as const)("the %s visits long lists of siblings without searching for each block", (_, plugin) => {
  const tree: Root = {
    type: "root",
    children: Array.from({ length: 400 }, () => ({ type: "paragraph", children: [{ type: "text", value: "Paragraph" }] })),
  };
  const searches = vi.spyOn(tree.children, "indexOf");
  plugin()(tree);
  expect(tree.children).toHaveLength(400);
  expect(searches).not.toHaveBeenCalled();
});

it("finds nested fences without searching the full document for each paragraph", () => {
  const tree: HastRoot = {
    type: "root",
    children: Array.from({ length: 400 }, () => ({ type: "element", tagName: "p", properties: {}, children: [] })),
  };
  const block: Element = { type: "element", tagName: "code", properties: { className: ["language-js"] }, children: [{ type: "text", value: "let one = 1;\n" }] };
  tree.children.push({ type: "element", tagName: "blockquote", properties: {}, children: [
    { type: "element", tagName: "pre", properties: {}, children: [block] },
  ] });
  const searches = vi.spyOn(tree.children, "indexOf");
  rehypeCodeLines()(tree);
  rehypeCodeHighlight()(tree);
  expect(block.properties).toMatchObject({ dataLines: 1, className: ["hljs", "language-js"] });
  expect(searches).not.toHaveBeenCalled();
});
