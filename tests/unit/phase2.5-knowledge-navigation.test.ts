import { describe, expect, it } from "vitest";
import {
  buildKnowledgeTree,
  filterKnowledgeTree,
  findFirstReadableDocument,
  findNearestReadableDocument,
  sortSourcesByName,
} from "@/lib/knowledge-navigation";
import type {
  KnowledgeTreeItem,
  SourceView,
} from "@/modules/knowledge/application/knowledge-query-service";

describe("Phase 2.5 Knowledge navigation", () => {
  it("sorts Sources by name with an id tie-breaker", () => {
    const sources = [
      { id: "b", workspaceId: "w", name: "Wiki", sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0 },
      { id: "c", workspaceId: "w", name: "Architecture", sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0 },
      { id: "a", workspaceId: "w", name: "Wiki", sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0 },
    ] satisfies SourceView[];

    expect(sortSourcesByName(sources).map((source) => source.id))
      .toEqual(["c", "a", "b"]);
  });

  it("finds the first document using Tree position order", () => {
    const items: KnowledgeTreeItem[] = [
      { type: "folder", id: "folder-b", parentId: null, label: "B", position: 1, status: "ACTIVE" },
      { type: "document", id: "doc-node-b", parentId: "folder-b", documentId: "doc-b", label: "B doc", currentRevisionId: "r-b", position: 0, status: "ACTIVE" },
      { type: "folder", id: "folder-a", parentId: null, label: "A", position: 0, status: "ACTIVE" },
      { type: "document", id: "doc-node-a", parentId: "folder-a", documentId: "doc-a", label: "A doc", currentRevisionId: "r-a", position: 0, status: "ACTIVE" },
    ];

    expect(findFirstReadableDocument(items)?.documentId).toBe("doc-a");
  });

  it("finds what stands nearest to a document that was archived", () => {
    const folder = (id: string, position: number, parentId: string | null = null): KnowledgeTreeItem => ({ type: "folder", id, parentId, label: id, position, status: "ACTIVE" });
    const page = (id: string, position: number, parentId: string | null = null, status: "ACTIVE" | "ARCHIVED" = "ACTIVE"): KnowledgeTreeItem => ({ type: "document", id: `node-${id}`, parentId, documentId: id, label: id, currentRevisionId: "r", position, status });
    const near = (items: KnowledgeTreeItem[], id: string) => findNearestReadableDocument(items, id)?.documentId;
    const gone = (id: string, position: number, parentId: string | null = null) => page(id, position, parentId, "ARCHIVED");
    const first = page("first", 0);
    // The one that takes its place in the list, else the one before it, in the same folder.
    expect(near([first, folder("a", 1), page("a1", 0, "a"), gone("a2", 1, "a"), page("a3", 2, "a")], "a2")).toBe("a3");
    expect(near([first, folder("a", 1), page("a0", 0, "a"), page("a1", 1, "a"), gone("a2", 2, "a")], "a2")).toBe("a1");
    // Another archived one is no place to land, and a folder beside it opens at its first page.
    expect(near([first, gone("x", 1), gone("y", 2), folder("b", 3), gone("b1", 0, "b"), page("b2", 1, "b")], "x")).toBe("b2");
    // The folder's last page: what stands nearest to the folder.
    expect(near([first, page("before", 1), folder("a", 2), gone("a1", 0, "a"), page("after", 3)], "a1")).toBe("after");
    // Nothing in an archived folder is offered.
    expect(near([first, gone("x", 1), { ...folder("b", 2), status: "ARCHIVED" }, page("b1", 0, "b")], "x")).toBe("first");
    // Nothing left, and one that is not there: no answer.
    expect(near([gone("x", 0)], "x")).toBeUndefined();
    expect(near([first], "elsewhere")).toBeUndefined();
  });

  it("keeps matching ancestors when filtering", () => {
    const roots = buildKnowledgeTree([
      { type: "folder", id: "architecture", parentId: null, label: "Architecture", position: 0, status: "ACTIVE" },
      { type: "document", id: "auth-node", parentId: "architecture", documentId: "auth", label: "Authentication", currentRevisionId: "r1", position: 0, status: "ACTIVE" },
      { type: "document", id: "db-node", parentId: "architecture", documentId: "db", label: "Database", currentRevisionId: "r2", position: 1, status: "ACTIVE" },
    ]);

    const filtered = filterKnowledgeTree(roots, "auth");

    expect(filtered).toHaveLength(1);
    expect(filtered[0].item.label).toBe("Architecture");
    expect(filtered[0].children.map((node) => node.item.label))
      .toEqual(["Authentication"]);
  });
});
