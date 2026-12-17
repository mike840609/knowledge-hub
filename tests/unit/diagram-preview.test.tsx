import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";

function html(language: string, nodes: number) {
  const graph = "flowchart LR\n" + Array.from({ length: nodes }, (_, i) => "N" + i).join(" --> ");
  return renderToStaticMarkup(<MarkdownRenderer markdown={["```" + language, graph, "```"].join("\n")} />);
}

it("marks only large diagram code in server markup so space is reserved before hydration", () => {
  expect(html("mermaid", 32)).toContain('data-large-diagram="true"');
  expect(html("mermaid", 32)).toContain('data-diagram-window="pending"');
  expect(html("mermaid", 4)).not.toContain("data-diagram-window");
  expect(html("mermaid", 4)).not.toContain("data-large-diagram");
  expect(html("text", 32)).not.toContain("data-large-diagram");
});
