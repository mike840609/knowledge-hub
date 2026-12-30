import { describe, expect, it } from "vitest";
import { placeNodeAtIndex, renumberSiblingPositions } from "@/modules/knowledge/application/internal/tree-transaction";
import type { TreeViewNode } from "@/modules/knowledge/ports/tree-repository";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";
import { SourceTreeDraft } from "@/modules/sources/application/source-tree-draft";

function node(id: string, parentId: string | null, position: number, folder = false): TreeViewNode {
  return {
    id, sourceId: "source", parentId, position, status: "ACTIVE",
    nodeType: folder ? "FOLDER" : "DOCUMENT", name: folder ? id : null, documentId: folder ? null : `document of ${id}`,
    updatedBy: "user", archivedBy: null, archivedAt: null,
    title: null, documentStatus: folder ? null : "ACTIVE", currentRevisionId: null,
  };
}

const placesOf = (nodes: Iterable<TreeViewNode>) => Object.fromEntries([...nodes].map(({ id, parentId, position }) => [id, { parentId, position }]));

/** A Source's tree in a database, changed as the Hub changes its own: one node at a time, through the same functions. */
function hub(nodes: readonly TreeViewNode[]) {
  const rows = new Map(nodes.map((row) => [row.id, { ...row }]));
  const repositories = {
    tree: {
      listChildren: async (_sourceId: string, parentId: string | null) => [...rows.values()].filter((row) => row.parentId === parentId),
      updatePositions: async (updates: readonly { nodeId: string; position: number }[]) => {
        for (const { nodeId, position } of updates) rows.get(nodeId)!.position = position;
      },
    },
  } as unknown as KnowledgeRepositories;
  return {
    rows,
    async add(row: TreeViewNode, index: number) {
      rows.set(row.id, { ...row });
      await placeNodeAtIndex(repositories, "source", row.id, row.parentId, index, "user");
    },
    async move(id: string, parentId: string | null, index: number) {
      const row = rows.get(id)!, previous = row.parentId;
      row.parentId = parentId;
      await placeNodeAtIndex(repositories, "source", id, parentId, index, "user");
      if (previous !== parentId) await renumberSiblingPositions(repositories, "source", previous, "user");
    },
    renumber: (parentId: string | null) => renumberSiblingPositions(repositories, "source", parentId, "user"),
  };
}

describe("a Source's tree, changed in memory", () => {
  it("adds a node at its index, or at the end, in the order the group had: by position, then id", () => {
    const tree = new SourceTreeDraft([node("c", null, 4), node("a", null, 9), node("b", null, 4)]);
    tree.add(node("second", null, 0), 1);
    tree.add(node("last", null, 0));
    tree.add(node("far", null, 0), 99);
    expect(tree.children(null).map((child) => child.id)).toEqual(["b", "second", "c", "a", "last", "far"]);
    expect(tree.children(null).map((child) => child.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("finds a node by its id and by its document, a new one too", () => {
    const tree = new SourceTreeDraft([node("a", null, 0)]);
    tree.add(node("b", null, 0));
    expect(tree.nodes.get("b")?.id).toBe("b");
    expect(tree.nodeOfDocument("document of a")?.id).toBe("a");
    expect(tree.nodeOfDocument("document of b")?.id).toBe("b");
    expect(tree.nodeOfDocument("another")).toBeUndefined();
  });

  it("knows what lies under a folder", () => {
    const tree = new SourceTreeDraft([node("top", null, 0, true), node("inner", "top", 0, true), node("note", "inner", 0), node("beside", null, 1, true)]);
    expect(["top", "inner", "note", "beside"].filter((id) => tree.isWithin(id, "top"))).toEqual(["top", "inner", "note"]);
  });

  it("orders a group again after positions were set by hand", () => {
    const tree = new SourceTreeDraft([node("a", null, 0), node("b", null, 1), node("c", null, 2)]);
    tree.nodes.get("a")!.position = 2;
    tree.renumber(null);
    expect(placesOf(tree.nodes.values())).toEqual({ b: { parentId: null, position: 0 }, a: { parentId: null, position: 1 }, c: { parentId: null, position: 2 } });
  });

  it("names what stands elsewhere than in the database: each node once, and none that came back", () => {
    const tree = new SourceTreeDraft([node("folder", null, 0, true), node("a", null, 1), node("b", null, 2)]);
    expect(tree.changes()).toEqual([]);
    tree.place(tree.nodes.get("a")!, "folder", 0);
    tree.place(tree.nodes.get("a")!, null, 1);
    expect(tree.changes()).toEqual([]);
    tree.place(tree.nodes.get("a")!, "folder", 0);
    tree.place(tree.nodes.get("b")!, "folder", 0);
    expect(tree.changes()).toEqual([{ nodeId: "a", parentId: "folder", position: 1 }, { nodeId: "b", parentId: "folder", position: 0 }]);
  });

  it("names a new node only when it moved after it was stored", () => {
    const tree = new SourceTreeDraft([node("a", null, 0)]);
    const added = node("new", null, 0);
    tree.add(added);
    expect(tree.changes()).toEqual([]);
    tree.markStored([added]);
    expect(tree.changes()).toEqual([]);
    tree.place(added, null, 0);
    expect(tree.changes()).toEqual([{ nodeId: "a", parentId: null, position: 1 }, { nodeId: "new", parentId: null, position: 0 }]);
  });

  it("places nodes as the Hub's own create and move do, whatever the order they come in", async () => {
    let seed = 20261230;
    const pick = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 40; round++) {
      // Positions with gaps and ties, as rows from before the rule may hold.
      const parents: (string | null)[] = [null, "f0", "f1", "f2"];
      const before = [
        ...parents.slice(1).map((id) => node(id!, null, pick(4), true)),
        ...Array.from({ length: 12 }, (_, i) => node(`n${pick(1000)}-${i}`, parents[pick(4)], pick(6))),
      ];
      const tree = new SourceTreeDraft(before.map((row) => ({ ...row })));
      const reference = hub(before);
      const stored = placesOf(before);
      for (let step = 0; step < 25; step++) {
        const parentId = parents[pick(4)], index = pick(8);
        if (pick(3) === 0) {
          const added = node(`new-${pick(1000)}-${step}`, parentId, 0);
          tree.add(added, index);
          tree.markStored([added]);
          stored[added.id] = { parentId, position: added.position };
          await reference.add({ ...added }, index);
        } else {
          const documents = [...tree.nodes.values()].filter((row) => row.nodeType === "DOCUMENT");
          const moved = documents[pick(documents.length)];
          tree.place(moved, parentId, index);
          await reference.move(moved.id, parentId, index);
        }
      }
      for (const parentId of parents) {
        tree.renumber(parentId);
        await reference.renumber(parentId);
      }
      expect(placesOf(tree.nodes.values())).toEqual(placesOf(reference.rows.values()));
      // What is written brings the stored rows to the same place.
      for (const { nodeId, parentId, position } of tree.changes()) stored[nodeId] = { parentId, position };
      expect(stored).toEqual(placesOf(reference.rows.values()));
    }
  });
});
