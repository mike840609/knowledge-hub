import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { diagramHintId, estimateDiagramHeight } from "@/components/knowledge/diagram-estimate";

it("reserves a vertical chain by depth and a horizontal one by breadth", () => {
  const chain = "\n A --> B --> C --> D";
  expect(estimateDiagramHeight("flowchart TD" + chain)).toBeGreaterThan(estimateDiagramHeight("graph LR" + chain));
  expect(estimateDiagramHeight("flowchart LR\nA-->B\nA-->C")).toBeGreaterThan(estimateDiagramHeight("flowchart LR\nA-->B"));
});

it("bounds cycles, unsupported syntax and oversized inputs", () => {
  expect(estimateDiagramHeight("flowchart LR\nA-->B-->A")).toBe(240);
  expect(estimateDiagramHeight("not a diagram")).toBe(240);
  expect(estimateDiagramHeight("gantt\n" + "A : 1d\n".repeat(200))).toBe(640);
  expect(estimateDiagramHeight("x".repeat(10001))).toBe(240);
});

it("increases estimates for messages, tasks and members", () => {
  for (const [header, line] of [["sequenceDiagram", "Alice->>Bob: Hello"], ["gantt", "Work : 1d"], ["classDiagram", "+name"]]) {
    expect(estimateDiagramHeight(header + ("\n" + line).repeat(4))).toBeGreaterThan(estimateDiagramHeight(header));
  }
});

it("sends a content-specific reservation in the initial HTML while preserving source", () => {
  const text = "flowchart TD\nA-->B-->C\n";
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={"```mermaid\n" + text + "```"} />);
  expect(html).toContain("--kh-diagram-" + diagramHintId(text));
  expect(html).toContain(estimateDiagramHeight(text) + "px");
  expect(html).toContain("A--&gt;B--&gt;C");
});
