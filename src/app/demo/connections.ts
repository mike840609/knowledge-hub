import { nodeLabel, toGraphViewData } from "@/components/knowledge/graph-model";
import type { RenderedLinks } from "@/components/knowledge/rendered-links";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { buildWorkspaceGraph, linkLookupKey, resolveEdges } from "@/modules/knowledge/domain/link-graph";
import type { Note } from "./workspace";

// Use the reader's resolver, but never produce an authenticated URL or a preview API lookup.
export function connections(notes: Note[]) {
  const catalog = notes.map((note, id) => ({
    documentId: String(id), sourceId: "demo", sourcePath: null, title: note.title, createdAt: new Date(id),
  }));
  const edges = resolveEdges(catalog, notes.map((note, id) => ({
    documentId: String(id), links: extractDocumentLinks(note.body),
  })));
  const links: RenderedLinks[] = notes.map(() => ({}));
  const backlinks = notes.map(() => new Set<number>());
  for (const { from, link, resolution } of edges) {
    if (resolution.status !== "RESOLVED") continue;
    const target = Number(resolution.documentId);
    links[Number(from)][linkLookupKey(link.kind, link.target)] = {
      status: "RESOLVED", title: notes[target].title, basePath: `#doc-${target}`, ambiguousWith: resolution.ambiguousWith,
    };
    if (target !== Number(from)) backlinks[target].add(Number(from));
  }
  const graph = toGraphViewData({
    workspaceId: "demo", sourceNames: new Map(), ...buildWorkspaceGraph(catalog, edges),
  });
  for (const node of graph.nodes) node.href = `#doc-${node.id}`;
  // The narrow rail has less room for labels than the full canvas.
  const preview = { ...graph, nodes: graph.nodes.map((node) => ({ ...node, title: nodeLabel(node.title, 13) })) };
  return { graph, preview, links, backlinks };
}
