import { setImmediate as othersFirst } from "node:timers/promises";
import { describeGraph, placeGraph, type GraphViewData } from "@/components/knowledge/graph-model";
import { layoutSteps, type GraphLayout, type LayoutEdgeInput, type LayoutNodeInput } from "@/lib/graph/layout";
import type { WorkspaceGraphView } from "@/modules/knowledge/application/knowledge-link-service";
import type { GraphNode } from "@/modules/knowledge/domain/link-graph";

/** The graph page's drawing, laid out here (graph design D7), so its client receives finished coordinates. */
export async function graphViewFrom(
  workspaceId: string,
  view: Pick<WorkspaceGraphView, "nodes" | "edges" | "sources">,
  createHref?: (node: GraphNode) => string | null,
): Promise<GraphViewData> {
  const graph = describeGraph({
    workspaceId,
    nodes: view.nodes,
    edges: view.edges,
    sourceNames: new Map(view.sources.map((source) => [source.id, source.name])),
    createHref,
  });
  return placeGraph(graph, await sharedLayout(graph.nodes, graph.edges));
}

/** Below this many nodes a layout is cheap enough to work out again (`settleTicks`' first band). */
const SHARED_FROM = 200;
const LAYOUTS_KEPT = 8;
/** Kept from the moment one is begun. Whoever is given one only reads it. */
const layouts = new Map<string, Promise<GraphLayout>>();

/**
 * `layoutGraph`, for a server that answers others meanwhile: a thousand nodes take seconds, so
 * whoever waits for the thread gets it after each tick, and a large graph is worked out once.
 */
export function sharedLayout(nodes: readonly LayoutNodeInput[], edges: readonly LayoutEdgeInput[]): Promise<GraphLayout> {
  // Small graphs settle in a few ms; keeping them would only push out the large ones.
  if (nodes.length < SHARED_FROM) return layoutBetweenOthers(nodes, edges);
  // The layout is a pure function of these fields, so an identical input may share a result.
  // JSON, not a joined string: an unresolved node's id carries link text, which may hold any separator.
  const key = JSON.stringify([nodes.map((node) => [node.id, node.inDegree, node.outDegree]), edges.map((edge) => [edge.from, edge.to])]);
  const layout = layouts.get(key) ?? layoutBetweenOthers(nodes, edges);
  layouts.delete(key);
  layouts.set(key, layout);
  // ponytail: in-process LRU by full key (a few hundred KB each at thousands of nodes); a shared cache if the app runs many replicas.
  if (layouts.size > LAYOUTS_KEPT) layouts.delete(layouts.keys().next().value!);
  return layout;
}

async function layoutBetweenOthers(nodes: readonly LayoutNodeInput[], edges: readonly LayoutEdgeInput[]): Promise<GraphLayout> {
  const steps = layoutSteps(nodes, edges);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await othersFirst();
  }
}
