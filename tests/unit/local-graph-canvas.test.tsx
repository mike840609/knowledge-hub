// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphExplorer } from "@/components/knowledge/graph-explorer";
import { describeGraph, packGraph, toGraphViewData } from "@/components/knowledge/graph-model";
import { LocalGraphCanvas } from "@/components/knowledge/local-graph-canvas";
import type { GraphNode } from "@/modules/knowledge/domain/link-graph";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => "/graph" }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { workspace: { id: "w", lifecycleState: "ACTIVE" }, actions: { canImport: true, canWrite: true } } }),
}));

const node = (id: string, inDegree: number, outDegree: number): GraphNode => ({ id, kind: "DOCUMENT", title: `Title ${id}`, sourceId: "s", inDegree, outDegree });
const input = {
  workspaceId: "w",
  nodes: [node("a", 1, 2), node("b", 1, 1), node("c", 1, 0)],
  edges: [{ from: "a", to: "b", count: 1 }, { from: "a", to: "c", count: 1 }, { from: "b", to: "a", count: 1 }],
  sourceNames: new Map([["s", "Source"]]),
};
/** The whole of what either canvas draws: every dot at its place, and every line between two of them. */
const drawn = () => ({
  dots: [...host.querySelectorAll("[data-node-id]")].map((element) => {
    const dot = element.querySelector("[data-dot]")!;
    return [element.getAttribute("data-node-id"), Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy")), Number(dot.getAttribute("r"))];
  }),
  lines: [...host.querySelectorAll("svg[role=group] path[d]")].flatMap((path) => path.getAttribute("d")!.match(/M[^M]+/g) ?? []).sort(),
});
const laidOut = toGraphViewData(input);
const expected = {
  dots: laidOut.nodes.map((entry) => [entry.id, entry.x, entry.y, entry.radius]),
  lines: input.edges.map(({ from, to }) => {
    const at = (id: string) => laidOut.nodes.find((entry) => entry.id === id)!;
    return `M${at(from).x} ${at(from).y}L${at(to).x} ${at(to).y}`;
  }).sort(),
};

/** Gives the page time, a little at a time, until the drawing with this name is there. */
async function until(name: string) {
  for (let turn = 0; turn < 400 && !host.querySelector(`svg[role=group][aria-label="${name}"]`); turn += 1) {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
  }
  expect(host.querySelector("svg[role=group]")?.getAttribute("aria-label")).toBe(name);
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a graph sent with its edges as places", () => {
  it("is laid out in the panel, with every document in its place and every link between two of them", async () => {
    act(() => root.render(<LocalGraphCanvas graph={packGraph(describeGraph(input))} focusId="a" />));
    expect(host.innerHTML, "the panel is not kept waiting for the layout").toBe("");
    await until("Local graph, 3 documents");
    expect(drawn()).toEqual(expected);
  });

  it("keeps the last drawing in the panel until the next one is ready", async () => {
    act(() => root.render(<LocalGraphCanvas graph={packGraph(describeGraph(input))} focusId="a" />));
    await until("Local graph, 3 documents");
    const pair = { ...input, nodes: [node("a", 0, 1), node("b", 1, 0)], edges: [input.edges[0]] };
    act(() => root.render(<LocalGraphCanvas graph={packGraph(describeGraph(pair))} focusId="a" />));
    expect(drawn()).toEqual(expected);
    await until("Local graph, 2 documents");
    expect(drawn().dots).toEqual(toGraphViewData(pair).nodes.map((entry) => [entry.id, entry.x, entry.y, entry.radius]));
  });

  it("is drawn on the graph page as the server laid it out", () => {
    act(() => root.render(
      <GraphExplorer
        workspaceId="w" data={packGraph(laidOut)} sources={[]} total={{ documents: 3, edges: 3 }} truncated={null} staleDocuments={0}
        filters={{ sourceId: null, orphans: true, unresolved: false, view: "graph", focusId: null }}
      />,
    ));
    expect(drawn()).toEqual(expected);
    expect(host.querySelector("svg[role=group]")!.getAttribute("aria-label")).toBe("Knowledge graph, 3 nodes, 3 links");
  });
});
