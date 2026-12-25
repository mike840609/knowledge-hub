import { describe, expect, it } from "vitest";
import { adjacency } from "@/components/knowledge/graph-model";
import { layoutGraph } from "@/lib/graph/layout";
import { createGraphMotion, pulledAlong, PULLED_LIMIT } from "@/lib/graph/motion";

/** A dense, cyclic graph laid out as the server does, and the part of it a pull on its hub moves. */
function sample(size: number) {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const ids = Array.from({ length: size }, (_, index) => `n${String(index).padStart(4, "0")}`);
  const edges = Array.from({ length: size * 2 }, () => ({ from: ids[Math.floor(random() ** 2 * size)], to: ids[Math.floor(random() * size)], count: 1 }));
  const count = (id: string, end: "from" | "to") => edges.filter((edge) => edge[end] === id).length;
  const all = layoutGraph(ids.map((id) => ({ id, inDegree: count(id, "to"), outDegree: count(id, "from") })), edges).nodes;
  const along = pulledAlong(ids[0], adjacency(edges));
  const nodes = all.filter((node) => along.has(node.id));
  return { hub: ids[0], nodes, edges, home: new Map(nodes.map((node) => [node.id, node])) };
}

describe("pulledAlong", () => {
  const chain = adjacency([["a", "b"], ["b", "c"], ["c", "d"], ["a", "e"]].map(([from, to]) => ({ from, to, count: 1 })));
  it("takes the nearest first and stops at the limit", () => {
    expect([...pulledAlong("a", chain)]).toEqual(["a", "b", "e", "c", "d"]);
    expect([...pulledAlong("a", chain, 3)]).toEqual(["a", "b", "e"]);
  });
  it("is the node alone when nothing is linked to it", () => {
    expect([...pulledAlong("z", chain)]).toEqual(["z"]);
  });
  it("stays within the limit on a large graph", () => {
    expect(sample(400).nodes).toHaveLength(PULLED_LIMIT);
  });
});

describe("graph motion", () => {
  it.each([12, 60, 400])("a pulled node stays under the pointer, takes others along, and all of it comes home smoothly (%i nodes)", (size) => {
    const { hub, nodes, edges, home } = sample(size);
    const motion = createGraphMotion(nodes, edges);
    const from = home.get(hub)!;
    const away = (id: string) => Math.hypot(motion.positions.get(id)!.x - home.get(id)!.x, motion.positions.get(id)!.y - home.get(id)!.y);
    for (let tick = 0; tick < 400; tick += 1) {
      motion.hold(hub, from.x + 250, from.y - 40);
      expect(motion.tick()).toBe(true);
    }
    expect(motion.positions.get(hub)).toMatchObject({ x: from.x + 250, y: from.y - 40 });
    expect(nodes.filter((node) => node.id !== hub && away(node.id) > 20).length).toBeGreaterThan(3);

    motion.release();
    let ticks = 0;
    let last = 0;
    do {
      last = Math.max(...nodes.map((node) => away(node.id)));
      ticks += 1;
    } while (motion.tick());
    expect(ticks).toBeLessThan(130);
    // Nothing jumps the last of the way.
    expect(last).toBeLessThan(1);
    for (const node of nodes) expect(motion.positions.get(node.id)).toMatchObject({ x: node.x, y: node.y });
  });

  it("does nothing for an empty graph, a self link, a link to nothing or an unknown id", () => {
    expect(createGraphMotion([], []).tick()).toBe(false);
    const motion = createGraphMotion([{ id: "a", x: 5, y: 6 }], [{ from: "a", to: "a" }, { from: "a", to: "gone" }]);
    motion.hold("gone", 1, 1);
    motion.release();
    expect(motion.tick()).toBe(false);
    expect(motion.positions.get("a")).toMatchObject({ x: 5, y: 6 });
  });
});
