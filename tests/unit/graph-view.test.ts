import { describe, expect, it } from "vitest";
import { layoutGraph, settleTicks, type LayoutEdgeInput, type LayoutNodeInput } from "@/lib/graph/layout";
import { sharedLayout } from "@/server/graph-view";
import { turnsDuring } from "../fixtures/turns";

/** A ring of its own for each `name`, so that no test finds the layout of another. */
function ring(name: string, count: number): { nodes: LayoutNodeInput[]; edges: LayoutEdgeInput[] } {
  const nodes = Array.from({ length: count }, (_, index) => ({ id: `${name}-${String(index).padStart(4, "0")}`, inDegree: 1, outDegree: 1 }));
  return { nodes, edges: nodes.map((node, index) => ({ from: node.id, to: nodes[(index + 1) % count].id })) };
}
const copy = ({ nodes, edges }: ReturnType<typeof ring>) => [nodes.map((node) => ({ ...node })), edges.map((edge) => ({ ...edge }))] as const;

/** The graph page's layout on the server (graph design §10.2; list read batching design, "One thread for everybody"). */
describe("sharedLayout", () => {
  it.each([40, 250])("puts %i nodes where layoutGraph puts them", async (count) => {
    const { nodes, edges } = ring("same", count);
    expect(await sharedLayout(nodes, edges)).toEqual(layoutGraph(nodes, edges));
  });

  it("lets everybody else in after each tick: a thousand notes take seconds", async () => {
    const { nodes, edges } = ring("turns", 60);
    expect(await turnsDuring(() => sharedLayout(nodes, edges))).toBeGreaterThanOrEqual(settleTicks(60));
  });

  it("works a large graph out once for everyone who asks, also while it is at it", async () => {
    const graph = ring("once", 250);
    const [first, second] = await Promise.all([sharedLayout(graph.nodes, graph.edges), sharedLayout(...copy(graph))]);
    expect(second).toBe(first);
    expect(await sharedLayout(...copy(graph))).toBe(first);
  });

  it("works it out again when anything it depends on changes", async () => {
    const { nodes, edges } = ring("changed", 250);
    const first = await sharedLayout(nodes, edges);
    const withLink = await sharedLayout(nodes, [...edges, { from: nodes[0].id, to: nodes[100].id }]);
    expect(withLink).not.toBe(first);
    expect(withLink).not.toEqual(first);
    expect(await sharedLayout(nodes.map((node, index) => (index === 0 ? { ...node, inDegree: 9 } : node)), edges)).not.toBe(first);
  });
});
