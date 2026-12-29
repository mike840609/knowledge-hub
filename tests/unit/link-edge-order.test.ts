import { expect, it, vi } from "vitest";
import { MariaDbDocumentLinkRepository } from "@/infrastructure/database/mariadb/repositories/document-links";
import type { QueryConnection } from "@/infrastructure/database/mariadb/repositories/shared";
import { buildWorkspaceGraph, resolveEdges } from "@/modules/knowledge/domain/link-graph";

it("keeps the first spelling of missing targets even when MariaDB returns interleaved links", async () => {
  const catalog = ["a", "b"].map(documentId => ({ documentId, title: documentId, sourceId: "s", sourcePath: null, createdAt: new Date(0) }));
  const row = (id: string, ordinal: number, spelling: string) =>
    ({ document_id: id, ordinal, target_text: spelling, link_kind: "WIKI", line_no: ordinal + 1 });
  const query = vi.fn(async () => [row("b", 0, "GUIDE"), row("a", 1, "guide"), row("a", 0, "Guide")]);
  const repository = new MariaDbDocumentLinkRepository({ query } as unknown as QueryConnection);
  const indexed = await repository.loadValidEdges("workspace");
  expect(indexed.map(entry => [entry.documentId, entry.links.map(link => link.target)])).toEqual([
    ["a", ["Guide", "guide"]], ["b", ["GUIDE"]],
  ]);
  const graph = buildWorkspaceGraph(catalog, resolveEdges(catalog, indexed), { includeUnresolved: true });
  expect(graph.nodes.find(node => node.kind === "UNRESOLVED")).toMatchObject({ title: "Guide", inDegree: 3 });
});
