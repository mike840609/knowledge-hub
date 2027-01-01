import { describe, expect, it } from "vitest";
import { adjacency, describeGraph, edgePaths, edgeSegments, estimateLabelWidth, graphCardPosition, graphTargetGroups, LABEL_LIMIT, matchesQuery, nodeLabel, openingHeight, packGraph, placeGraph, QUIET_ABOVE, selectVisibleLabels, toGraphViewData, unpackGraph } from "@/components/knowledge/graph-model";
import { layoutGraph } from "@/lib/graph/layout";
import type { GraphEdge, GraphNode } from "@/modules/knowledge/domain/link-graph";

const doc = (id: string, title: string, sourceId = "s1"): GraphNode => ({ id, kind: "DOCUMENT", title, sourceId, inDegree: 1, outDegree: 1 });
const ghost = (id: string, title: string): GraphNode => ({ id, kind: "UNRESOLVED", title, sourceId: null, inDegree: 1, outDegree: 0 });

describe("toGraphViewData", () => {
  const nodes = [doc("a", "Alpha"), doc("b", "Beta", "s2"), ghost("unresolved:w:x", "Nowhere")];
  const edges: GraphEdge[] = [{ from: "a", to: "b", count: 1 }, { from: "a", to: "unresolved:w:x", count: 2 }];
  const data = toGraphViewData({ workspaceId: "w1", nodes, edges, sourceNames: new Map([["s1", "Notes"], ["s2", "Vault"]]) });

  it("shares a menu across consecutive documents while preserving the order of create links", () => {
    const [a, b, missing] = data.nodes;
    const c = { ...a, id: "c" };
    const groups = graphTargetGroups([a, b, missing, c]);
    expect(groups).toEqual([
      { resolved: true, nodes: [a, b], start: 0 },
      { resolved: false, nodes: [missing], start: 2 },
      { resolved: true, nodes: [c], start: 3 },
    ]);
    expect(graphTargetGroups([])).toEqual([]);
  });

  it("lays every node out and keeps them in the order it was given", () => {
    expect(data.nodes.map((node) => node.id)).toEqual(["a", "b", "unresolved:w:x"]);
    expect(data.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y) && node.radius > 0)).toBe(true);
    expect(data.width).toBeGreaterThan(0);
    expect(data.height).toBeGreaterThan(0);
  });

  it("places the card button away from nearby nodes and inside the drawing", () => {
    const [a, b, c] = data.nodes;
    const anchor = { ...a, x: 0, y: 0, radius: 5 };
    const right = { ...b, x: 78, y: -45, radius: 5 };
    const left = { ...c, x: -78, y: -45, radius: 5 };
    const frame = { x: 200, y: 150, width: 400, height: 300, scale: 1 };
    const card = { width: 200, height: 60, buttonWidth: 24, inset: 10 };
    expect(graphCardPosition(anchor, [anchor], frame, card)).toMatchObject({ below: false, reverse: false });
    expect(graphCardPosition(anchor, [anchor, right], frame, card)).toMatchObject({ below: false, reverse: true });
    expect(graphCardPosition(anchor, [right, left], frame, card)).toMatchObject({ below: true, reverse: false });
    const corner = graphCardPosition(anchor, [anchor], { ...frame, x: 395, y: 15 }, card);
    expect(corner.below).toBe(true);
    expect(corner.left + card.width / 2).toBeLessThanOrEqual(frame.width);
  });

  it("opens a document at its own page, and gives a target that is not there no page at all", () => {
    expect(data.nodes[0].href).toBe("/w/w1/knowledge/s1/a");
    expect(data.nodes[1].href).toBe("/w/w1/knowledge/s2/b");
    expect(data.nodes[2].href).toBeNull();
  });

  it("names the source of a document, and none for an unresolved target", () => {
    expect(data.nodes.map((node) => node.sourceId)).toEqual(["s1", "s2", null]);
    expect(data.nodes.map((node) => node.sourceName)).toEqual(["Notes", "Vault", null]);
  });

  it("passes the edges through untouched", () => {
    expect(data.edges).toEqual(edges);
  });

  it("is the same every time", () => {
    expect(toGraphViewData({ workspaceId: "w1", nodes, edges, sourceNames: new Map() })).toEqual(
      toGraphViewData({ workspaceId: "w1", nodes, edges, sourceNames: new Map() }),
    );
  });
});

describe("a graph on its way to the browser", () => {
  const nodes = [doc("a", "Alpha"), doc("b", "Beta", "s2"), ghost("unresolved:w:x", "Nowhere")];
  const edges: GraphEdge[] = [{ from: "b", to: "a", count: 1 }, { from: "a", to: "unresolved:w:x", count: 2 }, { from: "a", to: "b", count: 1 }];
  const input = { workspaceId: "w1", nodes, edges, sourceNames: new Map([["s1", "Notes"], ["s2", "Vault"]]) };

  it("writes an edge as the places of its ends among the nodes, not as two ids", () => {
    // b→a, a→x, a→b, with a, b and x in places 0, 1 and 2.
    expect(packGraph(toGraphViewData(input)).edges).toEqual([1, 0, 0, 2, 0, 1]);
  });

  it("is the same drawing once it is there", () => {
    const sent = JSON.parse(JSON.stringify(packGraph(toGraphViewData(input))));
    const { edges: ends, ...rest } = unpackGraph(sent);
    const { edges: before, ...restBefore } = toGraphViewData(input);
    expect(rest).toEqual(restBefore);
    expect(ends).toEqual(before.map(({ from, to }) => ({ from, to })));
  });

  it("can be described first and laid out later, and is then the same drawing", () => {
    const described = describeGraph(input);
    expect(described.nodes[0]).toEqual({
      id: "a", kind: "DOCUMENT", title: "Alpha", href: "/w/w1/knowledge/s1/a", createHref: null, sourceId: "s1", sourceName: "Notes", inDegree: 1, outDegree: 1,
    });
    expect(placeGraph(described, layoutGraph(described.nodes, described.edges))).toEqual(toGraphViewData(input));
  });
});

describe("toGraphViewData: making the document an unresolved target names", () => {
  const nodes = [doc("a", "Alpha"), ghost("unresolved:WIKI:nowhere", "Nowhere"), ghost("unresolved:PATH:x.md", "x.md")];
  const edges: GraphEdge[] = [{ from: "a", to: "unresolved:WIKI:nowhere", count: 1 }, { from: "a", to: "unresolved:PATH:x.md", count: 1 }];
  const sourceNames = new Map([["s1", "Notes"]]);

  it("has no way in unless it is told where to", () => {
    const data = toGraphViewData({ workspaceId: "w1", nodes, edges, sourceNames });
    expect(data.nodes.map((node) => node.createHref)).toEqual([null, null, null]);
  });

  it("gives an unresolved node the address it is told, and never a document", () => {
    const data = toGraphViewData({
      workspaceId: "w1",
      nodes,
      edges,
      sourceNames,
      createHref: (node) => (node.id === "unresolved:WIKI:nowhere" ? `/make/${node.title}` : `/should-not-be-asked-for-${node.id}`),
    });
    expect(data.nodes.map((node) => node.createHref)).toEqual([null, "/make/Nowhere", "/should-not-be-asked-for-unresolved:PATH:x.md"]);
    // A page to open is still only a document's.
    expect(data.nodes.map((node) => node.href)).toEqual(["/w/w1/knowledge/s1/a", null, null]);
  });
});

describe("adjacency", () => {
  it("links both ways", () => {
    const neighbours = adjacency([{ from: "a", to: "b" }, { from: "c", to: "a" }]);
    expect([...neighbours.get("a")!].sort()).toEqual(["b", "c"]);
    expect([...neighbours.get("b")!]).toEqual(["a"]);
    expect(neighbours.get("z")).toBeUndefined();
  });
});

describe("nodeLabel", () => {
  it("leaves a short title alone and shortens a long one on a code point", () => {
    expect(nodeLabel("Short")).toBe("Short");
    const shortened = nodeLabel("😀".repeat(40), 10);
    expect(Array.from(shortened)).toHaveLength(10);
    expect(shortened.endsWith("…")).toBe(true);
  });
});

describe("matchesQuery", () => {
  it("matches a title case-insensitively, and everything for an empty query", () => {
    expect(matchesQuery({ title: "Query Master" }, "master")).toBe(true);
    expect(matchesQuery({ title: "Query Master" }, "  QUERY ")).toBe(true);
    expect(matchesQuery({ title: "Query Master" }, "other")).toBe(false);
    expect(matchesQuery({ title: "Anything" }, "")).toBe(true);
    expect(matchesQuery({ title: "請假流程" }, "請假")).toBe(true);
  });
});

describe("estimateLabelWidth", () => {
  it("counts a full-width character as an em and the rest as less", () => {
    expect(estimateLabelWidth("請假流程", 10)).toBe(40);
    expect(estimateLabelWidth("abcd", 10)).toBeCloseTo(23.2, 5);
    expect(estimateLabelWidth("請假 ab", 10)).toBeGreaterThan(estimateLabelWidth("ab", 10));
    expect(estimateLabelWidth("", 10)).toBe(0);
  });
});

describe("openingHeight", () => {
  const linked = [{ y: 100 }, { y: 500 }];
  const shelf = (last: number) => [{ y: 564 }, { y: last }];

  it("stops just under the caption of a tall shelf, with its first row in view", () => {
    const opening = openingHeight({ nodes: [...linked, ...shelf(1960)], height: 2000, unlinked: { x: 0, y: 542 } });
    expect(opening).toBeGreaterThan(564);
    expect(opening).toBeLessThan(600);
  });

  it("shows the whole drawing when the shelf is short, absent, or all there is", () => {
    expect(openingHeight({ nodes: [...linked, ...shelf(598)], height: 640, unlinked: { x: 0, y: 542 } })).toBe(640);
    expect(openingHeight({ nodes: linked, height: 540, unlinked: null })).toBe(540);
    expect(openingHeight({ nodes: shelf(1960), height: 2000, unlinked: { x: 0, y: 542 } })).toBe(2000);
    expect(openingHeight({ nodes: [], height: 80, unlinked: null })).toBe(80);
  });
});

describe("selectVisibleLabels", () => {
  type N = Parameters<typeof selectVisibleLabels>[0][number];
  const node = (id: string, x: number, y: number, degree = 1, title = id): N => ({ id, title, x, y, radius: 4, inDegree: degree, outDegree: 0 });

  it("labels every node when there is room", () => {
    const nodes = [node("a", 0, 0), node("b", 300, 0), node("c", 0, 300)];
    expect([...selectVisibleLabels(nodes, { pxPerUnit: 1 })].sort()).toEqual(["a", "b", "c"]);
  });

  it("lets the better connected of two colliding labels have the room", () => {
    const nodes = [node("quiet", 0, 0, 1, "Quiet note"), node("hub", 6, 0, 9, "Hub note")];
    expect([...selectVisibleLabels(nodes, { pxPerUnit: 1 })]).toEqual(["hub"]);
  });

  it("does not let a label land on another node's dot", () => {
    // `b` sits right where a's label would be.
    const nodes = [node("a", 0, 0, 5, "A long enough label"), node("b", 0, 12, 1, "B")];
    expect(selectVisibleLabels(nodes, { pxPerUnit: 1 }).has("a")).toBe(false);
    expect(selectVisibleLabels(nodes, { pxPerUnit: 1 }).has("b")).toBe(true);
  });

  it("gives more labels as the reader zooms in, because each takes less of the drawing", () => {
    const nodes = Array.from({ length: 20 }, (_, index) => node(`n${index}`, (index % 5) * 40, Math.floor(index / 5) * 40, 20 - index, `Document ${index}`));
    const far = selectVisibleLabels(nodes, { pxPerUnit: 1 }).size;
    const near = selectVisibleLabels(nodes, { pxPerUnit: 4 }).size;
    expect(near).toBeGreaterThan(far);
    expect(near).toBe(20);
  });

  it("always shows the ones being looked at, even where they collide", () => {
    const nodes = [node("hub", 0, 0, 9, "Hub note"), node("looked-at", 6, 0, 0, "Looked at")];
    const shown = selectVisibleLabels(nodes, { pxPerUnit: 1, forced: new Set(["looked-at"]) });
    expect(shown.has("looked-at")).toBe(true);
    // The forced one took the room first, so the hub yields to it rather than the reverse.
    expect(shown.has("hub")).toBe(false);
  });

  it("gives boosted nodes the room before better-connected ones, without overriding a forced label", () => {
    const nodes = [node("hub", 0, 0, 9, "Hub note"), node("match", 6, 0, 0, "Match")];
    expect([...selectVisibleLabels(nodes, { pxPerUnit: 1, boosted: new Set(["match"]) })]).toEqual(["match"]);
    expect([...selectVisibleLabels(nodes, { pxPerUnit: 1, forced: new Set(["hub"]), boosted: new Set(["match"]) })]).toEqual(["hub"]);
  });

  it("stops at its limit, counting the forced ones in it", () => {
    const nodes = Array.from({ length: 30 }, (_, index) => node(`n${index}`, index * 500, 0, 30 - index));
    const shown = selectVisibleLabels(nodes, { pxPerUnit: 1, limit: 10, forced: new Set(["n29"]) });
    expect(shown.size).toBe(10);
    expect(shown.has("n29")).toBe(true);
    expect(LABEL_LIMIT).toBeGreaterThan(50);
  });

  it("never drops a forced label to keep to the limit", () => {
    const nodes = Array.from({ length: 12 }, (_, index) => node(`n${index}`, index * 500, 0));
    const forced = new Set(nodes.map((n) => n.id));
    expect(selectVisibleLabels(nodes, { pxPerUnit: 1, limit: 5, forced }).size).toBe(12);
  });

  it("gives the same answer whatever order the nodes arrive in", () => {
    const nodes = Array.from({ length: 25 }, (_, index) => node(`n${index}`, (index * 37) % 200, (index * 53) % 200, index % 4, `Note ${index}`));
    expect([...selectVisibleLabels([...nodes].reverse(), { pxPerUnit: 1.5 })].sort()).toEqual([...selectVisibleLabels(nodes, { pxPerUnit: 1.5 })].sort());
  });

  describe("in a large graph", () => {
    // Far enough apart that there is room for every label: only the links decide.
    const graph = (degrees: number[]) => degrees.map((degree, index) => node(`n${index}`, index * 500, 0, degree));
    const fill = (count: number, degree: number) => Array.from({ length: count }, () => degree);
    const named = (nodes: N[], zoom?: number) => selectVisibleLabels(nodes, { pxPerUnit: 1, zoom }).size;
    const large = graph([...fill(6, 3), ...fill(10, 2), ...fill(10, 1), ...fill(60, 0)]);

    it("names the hubs when seen whole, the linked ones closer in, and then everything", () => {
      expect([0.3, 1, 1.49].map((zoom) => named(large, zoom))).toEqual([6, 6, 6]);
      expect([1.5, 1.99].map((zoom) => named(large, zoom))).toEqual([26, 26]);
      expect([2, 6].map((zoom) => named(large, zoom))).toEqual([86, 86]);
      expect(named(large)).toBe(86);
    });

    it("still names what is looked at or searched for", () => {
      const shown = selectVisibleLabels(large, { pxPerUnit: 1, zoom: 1, forced: new Set(["n80"]), boosted: new Set(["n20", "n81"]) });
      expect(["n80", "n20", "n81"].every((id) => shown.has(id))).toBe(true);
      expect(shown.size).toBe(9);
    });

    it("never opens without names for want of hubs", () => {
      expect(named(graph([...fill(4, 3), ...fill(5, 1), ...fill(60, 0)]), 1)).toBe(9);
      expect(named(graph(fill(70, 0)), 1)).toBe(70);
    });

    it("leaves a small graph as it was", () => {
      expect(named(graph([...fill(6, 3), ...fill(QUIET_ABOVE - 6, 0)]), 1)).toBe(QUIET_ABOVE);
      expect(named(graph([...fill(6, 3), ...fill(QUIET_ABOVE - 5, 0)]), 1)).toBe(6);
    });
  });

  it("keeps labels off the caption, except one being looked at", () => {
    const nodes = [node("over", 0, 0, 9, "Over it"), node("clear", 300, 0, 1, "Clear")];
    const caption = { x: 0, y: 16, text: "Not linked · 3" };
    expect([...selectVisibleLabels(nodes, { pxPerUnit: 1, caption })]).toEqual(["clear"]);
    expect(selectVisibleLabels(nodes, { pxPerUnit: 1, caption, forced: new Set(["over"]) }).has("over")).toBe(true);
    expect(selectVisibleLabels(nodes, { pxPerUnit: 1, caption: null }).size).toBe(2);
  });

  it("shows nothing at a scale that is not a scale, and nothing for no nodes", () => {
    expect(selectVisibleLabels([node("a", 0, 0)], { pxPerUnit: 0 }).size).toBe(0);
    expect(selectVisibleLabels([], { pxPerUnit: 1 }).size).toBe(0);
  });
});

it("partitions visible edges once across focus and search without duplicating overlaps", () => {
  const positions = new Map(["a", "b", "c", "d"].map((key, x) => [key, { x, y: 0 }]));
  const edges = ["ab", "bc", "cd", "de"].map(([from, to]) => ({ from, to, count: 1 }));
  const segments = edgeSegments(edges, positions);
  expect(edgePaths(segments, null, null)).toEqual({ litPath: "", restPath: "M0 0L1 0M1 0L2 0M2 0L3 0" });
  expect(edgePaths(segments, "a", new Set(["a", "b", "c"]))).toEqual({ litPath: "M0 0L1 0M1 0L2 0", restPath: "M2 0L3 0" });
  expect(edgePaths(segments, "b", new Set(positions.keys())).restPath).toBe("");
});
