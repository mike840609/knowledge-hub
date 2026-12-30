"use client";

import { useEffect, useState } from "react";
import { layoutGraphInSlices } from "@/lib/graph/layout";
import { GraphCanvas } from "./graph-canvas";
import { placeGraph, unpackGraph, type GraphViewData, type PackedGraph } from "./graph-model";

/**
 * The neighbourhood in the document panel, laid out here when the panel shows
 * it. Every document page used to have it laid out on the server, for a tab
 * that most readers never open; this module, like the canvas, is loaded with
 * that tab.
 */
export function LocalGraphCanvas({ graph, focusId }: { graph: PackedGraph; focusId: string }) {
  const [drawing, setDrawing] = useState<{ data: GraphViewData; focusId: string } | null>(null);
  useEffect(() => {
    const wanted = new AbortController();
    const described = unpackGraph(graph);
    void layoutGraphInSlices(described.nodes, described.edges, wanted.signal).then((layout) => {
      if (layout) setDrawing({ data: placeGraph(described, layout), focusId });
    });
    return () => wanted.abort();
  }, [graph, focusId]);
  // The last drawing stays until the next is ready, as when the reader asks for a second link.
  return drawing
    ? <GraphCanvas data={drawing.data} focusId={drawing.focusId} interactive={false} ariaLabel={`Local graph, ${drawing.data.nodes.length} documents`} />
    : null;
}
