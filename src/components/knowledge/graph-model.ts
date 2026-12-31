import type { GraphEdge, GraphNode } from "@/modules/knowledge/domain/link-graph";
import { layoutGraph, type GraphLayout } from "@/lib/graph/layout";
import { documentPath } from "./rendered-links";

/** A node as the browser draws it: what it is, where it goes when clicked, and where it sits. */
export type GraphViewNode = GraphNodeView & { x: number; y: number; radius: number };

/** A node before anyone has said where it sits. */
export type GraphNodeView = {
  id: string;
  kind: "DOCUMENT" | "UNRESOLVED";
  title: string;
  /** `null` for a target nothing answers to: there is no page to open. */
  href: string | null;
  /** For a target nothing answers to, where the reader may make the document it names; `null` when they may not, or when no title could be the answer. */
  createHref: string | null;
  sourceId: string | null;
  sourceName: string | null;
  inDegree: number;
  outDegree: number;
};

export function graphDocument(node: GraphNodeView | undefined) {
  return node?.kind === "DOCUMENT" && node.sourceId && node.href
    ? { documentId: node.id, sourceId: node.sourceId, href: node.href }
    : null;
}

/** Only documents get a context trigger. Contiguous runs keep the original
 * drawing, keyboard and table order, including the links to create a page. */
export function graphTargetGroups(nodes: readonly GraphViewNode[]) {
  const groups: { resolved: boolean; nodes: GraphViewNode[]; start: number }[] = [];
  nodes.forEach((node, start) => {
    const resolved = graphDocument(node) !== null;
    const previous = groups.at(-1);
    if (previous?.resolved === resolved) previous.nodes.push(node);
    else groups.push({ resolved, nodes: [node], start });
  });
  return groups;
}

/** Only the button intercepts clicks. Try the opposite end of the card,
 * then the other side of the node, before covering a neighbouring dot. */
export function graphCardPosition(
  anchor: GraphViewNode,
  nodes: readonly GraphViewNode[],
  frame: { x: number; y: number; width: number; height: number; scale: number },
  card: { width: number; height: number; buttonWidth: number; inset: number },
) {
  const { x, y, width, height, scale } = frame;
  const margin = Math.min(width / 2, card.width / 2 + 4);
  const left = Math.min(Math.max(x, margin), width - margin);
  const reach = anchor.radius * scale + 10;
  const preferBelow = y - reach < card.height && y < height / 2;
  const half = card.buttonWidth / 2;
  const offset = card.width / 2 - card.inset - half;
  for (const below of [preferBelow, !preferBelow]) {
    const top = below ? y + reach : y - reach;
    if (below ? top + card.height > height : top < card.height) continue;
    const buttonY = top + (below ? 1 : -1) * card.height / 2;
    for (const reverse of [false, true]) {
      const buttonX = left + (reverse ? -offset : offset);
      const blocked = half && nodes.some(node => {
        const limit = node.radius * scale + half + 2;
        return Math.abs(buttonX - x - (node.x - anchor.x) * scale) < limit &&
          Math.abs(buttonY - y - (node.y - anchor.y) * scale) < limit;
      });
      if (!blocked) return { left, top, below, reverse };
    }
  }
  return { left, top: preferBelow ? y + reach : y - reach, below: preferBelow, reverse: false };
}

export type GraphViewEdge = Pick<GraphEdge, "from" | "to">;

/** A graph that is still to be laid out. */
export type GraphDescription = { nodes: GraphNodeView[]; edges: GraphViewEdge[] };

export type GraphViewData = {
  nodes: GraphViewNode[];
  edges: GraphViewEdge[];
  /** The drawing's extent; also the `viewBox`. */
  width: number;
  height: number;
  /** Where to caption the shelf of unlinked nodes; `null` when there is none. */
  unlinked: { x: number; y: number } | null;
};

type GraphInput = {
  workspaceId: string;
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  sourceNames: ReadonlyMap<string, string>;
  /** Where to make the document an unresolved node names (`createHrefForNode`); absent for someone who cannot write. */
  createHref?: (node: GraphNode) => string | null;
};

/** What the browser needs to know of each node, all but where it sits. */
export function describeGraph(input: GraphInput): GraphDescription {
  return {
    nodes: input.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      href: node.kind === "DOCUMENT" && node.sourceId ? documentPath(input.workspaceId, node.sourceId, node.id) : null,
      createHref: node.kind === "UNRESOLVED" ? input.createHref?.(node) ?? null : null,
      sourceId: node.sourceId,
      sourceName: node.sourceId ? input.sourceNames.get(node.sourceId) ?? null : null,
      inDegree: node.inDegree,
      outDegree: node.outDegree,
    })),
    edges: [...input.edges],
  };
}

/** A described graph, drawn where its layout puts it. */
export function placeGraph(graph: GraphDescription, layout: GraphLayout): GraphViewData {
  const placed = new Map(layout.nodes.map((node) => [node.id, node]));
  const nodes: GraphViewNode[] = graph.nodes.flatMap((node) => {
    const position = placed.get(node.id);
    return position ? [{ ...node, x: position.x, y: position.y, radius: position.radius }] : [];
  });
  return { nodes, edges: graph.edges, width: layout.width, height: layout.height, unlinked: layout.unlinked };
}

/**
 * Lays a small graph out and attaches what the browser needs to draw it, in one go. The graph
 * page's is laid out on the server (`graphViewFrom`), the document panel's where it is shown
 * (`LocalGraphCanvas`).
 */
export function toGraphViewData(input: GraphInput): GraphViewData {
  const graph = describeGraph(input);
  return placeGraph(graph, layoutGraph(graph.nodes, graph.edges));
}

/**
 * A graph on its way to the browser: `edges` holds, for each edge in turn, the
 * places of its two ends in `nodes`. A large graph has several edges to a node,
 * and written with ids they are most of what the page sends.
 */
export type PackedGraph<Graph extends GraphDescription = GraphDescription> = Omit<Graph, "edges"> & { edges: number[] };

export function packGraph<Graph extends GraphDescription>(graph: Graph): PackedGraph<Graph> {
  const places = new Map(graph.nodes.map((node, place) => [node.id, place]));
  // Both ends of an edge are always among the nodes: a graph that is cut short drops the edges it cuts.
  return { ...graph, edges: graph.edges.flatMap((edge) => [places.get(edge.from)!, places.get(edge.to)!]) };
}

export function unpackGraph<Packed extends PackedGraph>(packed: Packed): Omit<Packed, "edges"> & { edges: GraphViewEdge[] } {
  const { nodes, edges: ends } = packed;
  const edges: GraphViewEdge[] = [];
  for (let i = 0; i < ends.length; i += 2) edges.push({ from: nodes[ends[i]].id, to: nodes[ends[i + 1]].id });
  return { ...packed, edges };
}

/** Who each node is linked to, in either direction. */
export function adjacency(edges: readonly GraphViewEdge[]): Map<string, Set<string>> {
  const neighbours = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const set = neighbours.get(from);
    if (set) set.add(to);
    else neighbours.set(from, new Set([to]));
  };
  for (const edge of edges) {
    add(edge.from, edge.to);
    add(edge.to, edge.from);
  }
  return neighbours;
}

/** How far below its caption the opening view reaches: the caption and the shelf's first row, which say there is more. */
const BELOW_CAPTION = 40;
/** A shelf that adds less than this to the drawing's height is simply shown. */
const TALL_SHELF = 1.25;

/**
 * How much of the drawing's height the graph opens on. A tall shelf of unlinked
 * nodes would shrink the linked ones to make itself fit, so the view stops just
 * under its caption. The whole drawing where there is no such shelf.
 */
export function openingHeight(data: Pick<GraphViewData, "height" | "unlinked"> & { nodes: readonly Pick<GraphViewNode, "y">[] }): number {
  const caption = data.unlinked;
  if (!caption || !data.nodes.some((node) => node.y < caption.y)) return data.height;
  const opening = caption.y + BELOW_CAPTION;
  return data.height > opening * TALL_SHELF ? opening : data.height;
}

/** How a title is shortened where it labels a node. */
export function nodeLabel(title: string, max = 28): string {
  const points = Array.from(title);
  return points.length <= max ? title : `${points.slice(0, max - 1).join("").trimEnd()}…`;
}

/** Whether a node answers to what was typed in the find box. */
export function matchesQuery(node: Pick<GraphViewNode, "title">, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === "" || node.title.toLowerCase().includes(needle);
}

/** Labels are drawn at this screen size whatever the zoom, so they stay readable and do not swell with the drawing. */
export const LABEL_PX = 11;
/** More labels than this stops helping anyone find anything. */
export const LABEL_LIMIT = 140;
/** Up to this many nodes, a graph names whatever it has room for at any zoom. */
export const QUIET_ABOVE = 60;
/** The links a node needs to be named in a large graph seen whole, and how many such nodes make that worth asking. */
const HUB_LINKS = 3;
const ENOUGH_HUBS = 5;
/** From these zooms on, every linked node may be named, then every node. */
const LINKED_FROM = 1.5;
const ALL_FROM = 2;

/**
 * How wide a label will be at `px`, without measuring it: a full-width
 * character (CJK, kana, Hangul, full-width forms) is one em and everything
 * else about 0.56. An estimate is enough because it only decides which
 * labels share room, and it errs a little wide so that two chosen labels do
 * not touch.
 */
export function estimateLabelWidth(text: string, px: number): number {
  let em = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    em += code >= 0x2e80 && code <= 0xffef ? 1 : 0.58;
  }
  return em * px;
}

type LabelNode = Pick<GraphViewNode, "id" | "title" | "x" | "y" | "radius" | "inDegree" | "outDegree">;

/**
 * How many links a node needs before it is named unasked. Room alone would
 * fill the space the hubs leave with notes that link to nothing. Asks for less
 * where the graph has too few hubs, so that no graph opens without names.
 */
function linksToBeNamed(nodes: readonly LabelNode[], zoom: number): number {
  if (nodes.length <= QUIET_ABOVE || zoom >= ALL_FROM) return 0;
  const withLinks = (least: number) => nodes.filter((node) => node.inDegree + node.outDegree >= least).length;
  if (zoom < LINKED_FROM && withLinks(HUB_LINKS) >= ENOUGH_HUBS) return HUB_LINKS;
  return withLinks(1) > 0 ? 1 : 0;
}

/**
 * Which nodes get a label at this zoom (spec §10.3).
 *
 * Labelling all of them makes a dense graph unreadable, and labelling none of
 * them makes it unusable, so labels are given out in priority order — the ones
 * being looked at first (`forced`, shown wherever they fall), then those worth
 * looking at (`boosted`), then the best connected — and a label that would land
 * on one already given, or on another node's dot, waits. Zooming in shrinks
 * every label's footprint in the drawing's own units, so more of them find
 * room: the drawing shows what a reader can act on at this scale and reveals
 * the rest as they come closer.
 *
 * `pxPerUnit` is screen pixels per unit of the drawing, zoom included. `zoom` is
 * the reader's own, 1 being the graph seen whole; without it, room alone
 * decides. `caption` is a line of text already in the drawing (centred on `x`,
 * baseline at `y`) that only a forced label may cover. Pure
 * and order-independent: the same nodes and scale always give the same set.
 */
export function selectVisibleLabels(
  nodes: readonly LabelNode[],
  options: { pxPerUnit: number; forced?: ReadonlySet<string>; boosted?: ReadonlySet<string>; limit?: number; labelPx?: number; zoom?: number; caption?: { x: number; y: number; text: string } | null },
): Set<string> {
  const { pxPerUnit, forced = new Set<string>(), boosted = new Set<string>(), limit = LABEL_LIMIT, labelPx = LABEL_PX, zoom = Infinity, caption = null } = options;
  if (!(pxPerUnit > 0)) return new Set();
  const unit = 1 / pxPerUnit;
  const height = labelPx * 1.3 * unit;
  const gap = 2 * unit;
  const margin = 3 * unit;
  const obstacles = nodes.length <= 400;
  const least = linksToBeNamed(nodes, zoom);

  const ordered = [...nodes].sort((left, right) => {
    const force = Number(forced.has(right.id)) - Number(forced.has(left.id));
    if (force !== 0) return force;
    // Boosted ones — a hovered node's neighbours, the matches of a search — go
    // first among the rest, but still yield to a label already placed.
    const boost = Number(boosted.has(right.id)) - Number(boosted.has(left.id));
    if (boost !== 0) return boost;
    const degree = right.inDegree + right.outDegree - (left.inDegree + left.outDegree);
    if (degree !== 0) return degree;
    const title = left.title.localeCompare(right.title);
    if (title !== 0) return title;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });

  type Box = { left: number; right: number; top: number; bottom: number };
  const placed: Box[] = [];
  if (caption) {
    const half = (estimateLabelWidth(caption.text, labelPx) * unit) / 2 + margin;
    placed.push({ left: caption.x - half, right: caption.x + half, top: caption.y - labelPx * unit, bottom: caption.y + labelPx * 0.3 * unit });
  }
  const shown = new Set<string>();
  for (const node of ordered) {
    if (shown.size >= limit && !forced.has(node.id)) break;
    if (node.inDegree + node.outDegree < least && !forced.has(node.id) && !boosted.has(node.id)) continue;
    const width = estimateLabelWidth(nodeLabel(node.title), labelPx) * unit;
    const box: Box = {
      left: node.x - width / 2 - margin,
      right: node.x + width / 2 + margin,
      top: node.y + node.radius + gap,
      bottom: node.y + node.radius + gap + height,
    };
    const clash =
      placed.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top) ||
      (obstacles &&
        !forced.has(node.id) &&
        nodes.some(
          (other) =>
            other.id !== node.id &&
            other.x + other.radius > box.left &&
            other.x - other.radius < box.right &&
            other.y + other.radius > box.top &&
            other.y - other.radius < box.bottom,
        ));
    if (clash && !forced.has(node.id)) continue;
    placed.push(box);
    shown.add(node.id);
  }
  return shown;
}

type EdgeSegment = { from: string; to: string; path: string };

/** Geometry changes with the data, independently of hover, search and viewport. */
export function edgeSegments(edges: readonly GraphViewEdge[], at: ReadonlyMap<string, Pick<GraphViewNode, "x" | "y">>) {
  const segments: EdgeSegment[] = [];
  for (const edge of edges) {
    const from = at.get(edge.from);
    const to = at.get(edge.to);
    if (from && to) segments.push({ from: edge.from, to: edge.to, path: `M${from.x} ${from.y}L${to.x} ${to.y}` });
  }
  return segments;
}

/** Partition in one pass, even if search highlights every edge. */
export function edgePaths(segments: readonly EdgeSegment[], focus: string | null, matches: ReadonlySet<string> | null) {
  const lit: string[] = [];
  const rest: string[] = [];
  for (const { from, to, path } of segments) {
    if (from === focus || to === focus || (matches?.has(from) && matches.has(to))) lit.push(path);
    else rest.push(path);
  }
  return { litPath: lit.join(""), restPath: rest.join("") };
}
