import type { LinkKind } from "./document-links";
import {
  buildLinkResolver,
  normalizeLinkKey,
  type CatalogDocument,
  type LinkResolution,
  type LinkResolver,
} from "./link-resolution";
import type { IndexedDocumentLinks, IndexedLink } from "../ports/document-link-repository";

/** Bounds of a graph a browser can draw and a person can read (spec §10). */
export const GRAPH_NODE_LIMIT = 1000;
export const LOCAL_GRAPH_NODE_LIMIT = 60;

/**
 * The key under which a link's resolution is looked up by whoever renders the
 * document. WIKI names compare the way the resolver does; a relative path is
 * kept as written, because what it resolves to depends on the document it is
 * written in, and the lookup is per document.
 */
export function linkLookupKey(kind: LinkKind, target: string): string {
  return kind === "WIKI" ? `WIKI:${normalizeLinkKey(target.replace(/\.(?:md|markdown)$/i, ""))}` : `PATH:${target}`;
}

export type ResolvedEdge = {
  from: string;
  link: IndexedLink;
  resolution: LinkResolution;
};

/** Resolves every stored edge of the Workspace's documents. Edges of documents outside the catalog are dropped. */
export function resolveEdges(
  catalog: readonly CatalogDocument[],
  indexed: readonly IndexedDocumentLinks[],
  resolver: LinkResolver = buildLinkResolver(catalog),
): ResolvedEdge[] {
  const origins = new Map(catalog.map((document) => [document.documentId, document]));
  const edges: ResolvedEdge[] = [];
  for (const { documentId, links } of indexed) {
    const origin = origins.get(documentId);
    if (!origin) continue;
    for (const link of links) edges.push({ from: documentId, link, resolution: resolver.resolve(link, origin) });
  }
  return edges;
}

export type GraphNode = {
  /** A document id, or `unresolved:<key>` for a target nothing in the Workspace answers to. */
  id: string;
  kind: "DOCUMENT" | "UNRESOLVED";
  title: string;
  sourceId: string | null;
  inDegree: number;
  outDegree: number;
};

export type GraphEdge = { from: string; to: string; count: number };

export type LinkGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

export type WorkspaceGraph = LinkGraph & {
  /** Before any filter: the whole Workspace. */
  total: { documents: number; edges: number };
  /** Set when more nodes qualified than fit. */
  truncated: { shown: number; total: number } | null;
};

export type GraphOptions = {
  sourceId?: string | null;
  includeUnresolved?: boolean;
  includeOrphans?: boolean;
  limit?: number;
};

function unresolvedKey(link: IndexedLink): string {
  return `unresolved:${linkLookupKey(link.kind, link.target)}`;
}

function compareNodes(left: GraphNode, right: GraphNode): number {
  const degree = right.inDegree + right.outDegree - (left.inDegree + left.outDegree);
  if (degree !== 0) return degree;
  const title = left.title.localeCompare(right.title);
  if (title !== 0) return title;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function compareEdges(left: GraphEdge, right: GraphEdge): number {
  if (left.from !== right.from) return left.from < right.from ? -1 : 1;
  return left.to < right.to ? -1 : left.to > right.to ? 1 : 0;
}

/** Keep degrees for ranking without computing totals or sorting the entire Workspace. */
function collectGraph(catalog: readonly CatalogDocument[], edges: readonly ResolvedEdge[], options: GraphOptions) {
  const nodes = new Map<string, GraphNode>();
  for (const document of catalog) {
    if (options.sourceId != null && document.sourceId !== options.sourceId) continue;
    nodes.set(document.documentId, { id: document.documentId, kind: "DOCUMENT", title: document.title, sourceId: document.sourceId, inDegree: 0, outDegree: 0 });
  }

  // By one end, then the other: joining the two ids into a key for every link cost more than the graph did.
  const byFrom = new Map<string, Map<string, GraphEdge>>();
  const graphEdges: GraphEdge[] = [];
  const bump = (from: string, to: string) => {
    nodes.get(from)!.outDegree += 1;
    nodes.get(to)!.inDegree += 1;
    let targets = byFrom.get(from);
    if (!targets) byFrom.set(from, targets = new Map());
    let edge = targets.get(to);
    if (!edge) {
      targets.set(to, edge = { from, to, count: 0 });
      graphEdges.push(edge);
    }
    edge.count += 1;
  };

  for (const edge of edges) {
    if (!nodes.has(edge.from)) continue;
    if (edge.resolution.status === "RESOLVED") {
      const to = edge.resolution.documentId;
      if (to !== edge.from && nodes.has(to)) bump(edge.from, to);
    } else if (options.includeUnresolved) {
      const id = unresolvedKey(edge.link);
      if (!nodes.has(id)) nodes.set(id, { id, kind: "UNRESOLVED", title: edge.link.target, sourceId: null, inDegree: 0, outDegree: 0 });
      bump(edge.from, id);
    }
  }

  return { nodes, graphEdges };
}

/** Recount only the links that will actually be drawn after trimming a graph. */
function recount(nodes: Map<string, GraphNode>, edges: readonly GraphEdge[]) {
  for (const node of nodes.values()) {
    node.inDegree = 0;
    node.outDegree = 0;
  }
  for (const edge of edges) {
    nodes.get(edge.from)!.outDegree += edge.count;
    nodes.get(edge.to)!.inDegree += edge.count;
  }
}

/**
 * The Workspace's link graph (spec §8.3, §10.1). Pure: the same catalog and
 * edges always give the same nodes, in the same order, so a layout computed
 * from it is reproducible.
 */
export function buildWorkspaceGraph(
  catalog: readonly CatalogDocument[],
  edges: readonly ResolvedEdge[],
  options: GraphOptions = {},
): WorkspaceGraph {
  const limit = options.limit ?? GRAPH_NODE_LIMIT;
  const includeOrphans = options.includeOrphans ?? true;

  // Whole-Workspace figures, before any filter.
  const wholePairs = new Set<string>();
  for (const edge of edges) {
    if (edge.resolution.status === "RESOLVED" && edge.resolution.documentId !== edge.from) wholePairs.add(`${edge.from}\0${edge.resolution.documentId}`);
  }
  const total = { documents: catalog.length, edges: wholePairs.size };

  const graph = collectGraph(catalog, edges, options);
  const { nodes } = graph;
  let { graphEdges } = graph;
  if (!includeOrphans) {
    for (const [id, node] of nodes) {
      if (node.kind === "DOCUMENT" && node.inDegree + node.outDegree === 0) nodes.delete(id);
    }
  }

  let truncated: WorkspaceGraph["truncated"] = null;
  let kept = [...nodes.values()].sort(compareNodes);
  if (kept.length > limit) {
    truncated = { shown: limit, total: kept.length };
    kept = kept.slice(0, limit);
    const keptIds = new Set(kept.map((node) => node.id));
    for (const id of nodes.keys()) if (!keptIds.has(id)) nodes.delete(id);
    graphEdges = graphEdges.filter((edge) => keptIds.has(edge.from) && keptIds.has(edge.to));
    recount(nodes, graphEdges);
    kept = [...nodes.values()].sort(compareNodes);
  }

  graphEdges.sort(compareEdges);
  return { nodes: kept, edges: graphEdges, total, truncated };
}

/** For a document view only the selected neighbourhood needs sorted edges. */
export function buildDocumentGraph(
  catalog: readonly CatalogDocument[], edges: readonly ResolvedEdge[], focusId: string, depth: 1 | 2,
): LinkGraph {
  const { nodes, graphEdges } = collectGraph(catalog, edges, { includeUnresolved: true });
  const local = neighbourhood(nodes, graphEdges, focusId, depth, LOCAL_GRAPH_NODE_LIMIT);
  local.edges.sort(compareEdges);
  return local;
}

/**
 * The neighbourhood of one node: everything within `depth` links of it,
 * following links in either direction, nearest first when there are more than
 * `limit`. The focus node is always kept and is first.
 */
export function buildLocalGraph(graph: LinkGraph, focusId: string, depth: 1 | 2 = 1, limit = LOCAL_GRAPH_NODE_LIMIT): LinkGraph {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  return neighbourhood(byId, graph.edges, focusId, depth, limit);
}

/** The picker needs the order and the local cap, without drawing the graph.
 * Count every link for ranking, including repeats. Only the frontier needs
 * distinct neighbours. A missing target can bridge two notes at depth two. */
export function selectNeighbourhood(
  catalog: readonly CatalogDocument[], indexed: readonly IndexedDocumentLinks[], focusId: string, depth: 1 | 2,
): Pick<GraphNode, "id" | "kind">[] {
  type Node = GraphNode & { adjacent: string[]; origin: CatalogDocument | null };
  const nodes = new Map<string, Node>();
  for (const doc of catalog) {
    nodes.set(doc.documentId, {
      id: doc.documentId, kind: "DOCUMENT", title: doc.title, sourceId: doc.sourceId,
      inDegree: 0, outDegree: 0, adjacent: [], origin: doc,
    });
  }
  if (!nodes.has(focusId)) return [];
  const resolver = buildLinkResolver(catalog);
  const resolve = (link: IndexedLink, origin: CatalogDocument): Node => {
    const result = resolver.resolve(link, origin);
    if (result.status === "RESOLVED") return nodes.get(result.documentId)!;
    const id = unresolvedKey(link);
    let missing = nodes.get(id);
    if (!missing) {
      missing = { id, kind: "UNRESOLVED", title: link.target, sourceId: null, inDegree: 0, outDegree: 0, adjacent: [], origin: null };
      nodes.set(id, missing);
    }
    return missing;
  };

  // Only identical wiki spellings in the same source share a resolution.
  // A relative path always depends on the file it was written in.
  const wikiTargets = new Map<string, Map<string, Node>>();
  for (const { documentId, links } of indexed) {
    const from = nodes.get(documentId);
    if (!from?.origin) continue;
    const source = from.origin.sourceId;
    let targets = wikiTargets.get(source);
    if (!targets) {
      targets = new Map();
      wikiTargets.set(source, targets);
    }
    for (const link of links) {
      let to = link.kind === "WIKI" ? targets.get(link.target) : undefined;
      if (!to) {
        to = resolve(link, from.origin);
        if (link.kind === "WIKI") targets.set(link.target, to);
      }
      if (from === to) continue;
      from.outDegree += 1;
      to.inDegree += 1;
      from.adjacent.push(to.id);
      to.adjacent.push(from.id);
    }
  }
  const selected = orderedNeighbourhood(nodes, focusId, depth, LOCAL_GRAPH_NODE_LIMIT, (layer, add) => {
    for (const id of layer) for (const adjacent of nodes.get(id)!.adjacent) add(adjacent);
  });
  return selected.map(({ id, kind }) => ({ id, kind }));
}

function orderedNeighbourhood(
  byId: ReadonlyMap<string, GraphNode>, focusId: string, depth: 1 | 2, limit: number,
  expand: (layer: ReadonlySet<string>, add: (id: string) => void) => void,
): GraphNode[] {
  const focus = byId.get(focusId);
  if (!focus) return [];

  const included = [focus];
  const seen = new Set([focusId]);
  let layer = new Set([focusId]);
  for (let distance = 1; distance <= depth && included.length < limit && layer.size > 0; distance += 1) {
    const next = new Set<string>();
    expand(layer, id => { if (!seen.has(id)) next.add(id); });
    const ordered = [...next].map((id) => byId.get(id)!).filter(Boolean).sort(compareNodes);
    layer = new Set();
    for (const node of ordered) {
      if (included.length >= limit) break;
      seen.add(node.id);
      layer.add(node.id);
      included.push(node);
    }
  }

  return included;
}

function neighbourhood(
  byId: ReadonlyMap<string, GraphNode>, graphEdges: readonly GraphEdge[], focusId: string, depth: 1 | 2, limit: number,
): LinkGraph {
  const included = orderedNeighbourhood(byId, focusId, depth, limit, (layer, add) => {
    for (const { from, to } of graphEdges) {
      if (layer.has(from)) add(to);
      if (layer.has(to)) add(from);
    }
  });
  if (!included.length) return { nodes: [], edges: [] };
  const seen = new Set(included.map(node => node.id));
  const edges = graphEdges.filter((edge) => seen.has(edge.from) && seen.has(edge.to));
  const local = included.map((node) => ({ ...node }));
  recount(new Map(local.map((node) => [node.id, node])), edges);
  return { nodes: local, edges };
}

export type Backlink = {
  documentId: string;
  /** How many links in that document point here. */
  count: number;
  /** The first of them, for showing where it sits. */
  firstLine: number;
};

/** The documents that link to `documentId`, excluding itself, in title order. */
export function backlinksTo(documentId: string, catalog: readonly CatalogDocument[], edges: readonly ResolvedEdge[]): Backlink[] {
  const titles = new Map(catalog.map((document) => [document.documentId, document.title]));
  const found = new Map<string, Backlink>();
  for (const edge of edges) {
    if (edge.resolution.status !== "RESOLVED" || edge.resolution.documentId !== documentId || edge.from === documentId) continue;
    const existing = found.get(edge.from);
    if (existing) {
      existing.count += 1;
      existing.firstLine = Math.min(existing.firstLine, edge.link.line);
    } else {
      found.set(edge.from, { documentId: edge.from, count: 1, firstLine: edge.link.line });
    }
  }
  return [...found.values()].sort((left, right) => {
    const title = (titles.get(left.documentId) ?? "").localeCompare(titles.get(right.documentId) ?? "");
    if (title !== 0) return title;
    return left.documentId < right.documentId ? -1 : 1;
  });
}

export type { LinkResolver };
