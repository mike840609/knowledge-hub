"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Maximize2, Minus, Plus } from "lucide-react";
import { ActionMenuItems, RowActionsTrigger } from "@/components/actions/action-menu";
import { useReadingActions } from "@/components/actions/document-actions";
import { ContextMenuContent, ContextMenuRoot, ContextMenuTrigger } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { buttonClasses } from "@/components/ui/button";
import { createGraphMotion, pulledAlong, type GraphMotion } from "@/lib/graph/motion";
import { adjacency, edgePaths, edgeSegments, graphCardPosition, graphDocument, graphTargetGroups, LABEL_PX, matchesQuery, nodeLabel, openingHeight, selectVisibleLabels, type GraphViewData, type GraphViewNode } from "./graph-model";

type View = { k: number; x: number; y: number };
const OPENING: View = { k: 1, x: 0, y: 0 };
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 6;
const ZOOM_STEP = 1.3;
/** The motion's step, so it plays at one speed on a 60Hz and a 120Hz screen. */
const STEP_MS = 1000 / 60;
/** In screen pixels: a press that travels less than this is a click on the node, not a pull. */
const PULL_THRESHOLD = 4;
/** The same for a finger or a pen, which roll as they tap. */
const TOUCH_PULL_THRESHOLD = 10;
/** How far outside its dot, in screen pixels, a node swinging home can still be caught. */
const CATCH_REACH = 6;

/** A point on screen, in the drawing's own coordinates. */
function toDrawing(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } {
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}

function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Only the actions button takes pointer events. The rest of the card must
 * leave nearby links and the surface used to pan the graph accessible. */
function NodeCard({ node, left, top, below, reverse, onEnter, onLeave, onActiveChange, onFocusChange, getLink }: ReturnType<typeof graphCardPosition> & {
  node: GraphViewNode;
  onEnter: () => void; onLeave: () => void; onActiveChange: (active: boolean) => void;
  getLink: () => SVGAElement | null | undefined;
  onFocusChange: (id: string | null) => void;
}) {
  const menu = useReadingActions(graphDocument(node));
  const unresolved = node.kind === "UNRESOLVED";
  return (
    <div
      data-graph-card={node.id}
      onMouseEnter={onEnter} onMouseLeave={onLeave}
      onFocus={() => { onEnter(); onFocusChange(node.id); }}
      onBlur={() => { onLeave(); onFocusChange(null); }}
      style={{ left, top }}
      className={`kh-fade-in pointer-events-none absolute z-10 flex w-max max-w-[min(16rem,95%)] items-center gap-2 rounded-lg border border-kh-border bg-kh-bg px-2.5 py-1.5 shadow-popover ${reverse ? "flex-row-reverse" : ""} ${
        below ? "-translate-x-1/2" : "-translate-x-1/2 -translate-y-full"
      }`}
    >
      <div role="tooltip" className="min-w-0">
        <p className="truncate text-body-sm font-medium text-kh-text">{node.title}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-caption tabular-nums text-kh-text-muted">
          {unresolved ? (
            <span>No document yet · linked from {node.inDegree}{node.createHref ? " · Click to create" : ""}</span>
          ) : (
            <>
              {node.sourceName ? <span className="truncate">{node.sourceName}</span> : null}
              {node.sourceName ? <span aria-hidden="true">·</span> : null}
              <span>{node.inDegree} in</span>
              <span aria-hidden="true">·</span>
              <span>{node.outDegree} out</span>
            </>
          )}
        </p>
      </div>
      {menu && <RowActionsTrigger
        actions={menu.actions} onRun={action => menu.onRun(action, getLink() ?? undefined)}
        label={node.title} className="pointer-events-auto shrink-0" onActiveChange={onActiveChange}
      />}
    </div>
  );
}

/**
 * The graph, drawn. Positions arrive finished; this only paints them and lets
 * the reader move around (pan, zoom) and look (hover to see a node's
 * neighbours, type to find one).
 *
 * A node can also be pulled: it takes those near it along, and they swing back
 * to the layout's positions when it is let go (graph motion spec). What moves is
 * drawn on a canvas over this drawing, which stays as it is: repainting SVG for
 * each frame is what a browser cannot do smoothly here.
 *
 * The drawing is quiet on purpose (design language §2: low decoration,
 * restrained colour). At rest it is neutral: small dots and hairlines in the
 * theme's own greys. The one accent means "this, and what it is connected
 * to" — the node under the pointer or the document being read, and its
 * neighbours — and everything else steps back rather than everything shouting.
 * Colour comes from the token layer only, so it follows light and dark.
 *
 * Every node is an anchor, so it is a real link: focusable, reachable by Tab in
 * the order the server sent (best-connected first), openable in a new tab.
 */
export function GraphCanvas({
  data,
  focusId = null,
  query = "",
  interactive = true,
  ariaLabel,
}: {
  data: GraphViewData;
  /** The document being read: drawn as the one to look at. */
  focusId?: string | null;
  query?: string;
  /** Pan, zoom, pulling a node, and the controls. Off for the small graph in the inspector. */
  interactive?: boolean;
  ariaLabel: string;
}) {
  const router = useRouter();
  const frameRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  /** Where the reader has moved the graph to; `null` until they do, and after Reset. */
  const [moved, setMoved] = useState<View | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [cardMenuId, setCardMenuId] = useState<string | null>(null);
  const [focusedCard, setFocusedCard] = useState<string | null>(null);
  const [contextId, setContextId] = useState<string | null>(null);
  const contextLink = useRef<SVGAElement | null>(null);
  const hovered = cardMenuId ?? focusedCard ?? pointed;
  // Bridge the gap between the node and its card without masking other nodes.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showCard = useCallback((id: string) => {
    clearTimeout(leaveTimer.current);
    setPointed(id);
  }, []);
  const leaveCard = useCallback(() => {
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setPointed(null), 250);
  }, []);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const [pxPerUnit, setPxPerUnit] = useState<number | null>(null);
  const [card, setCard] = useState<ReturnType<typeof graphCardPosition> | null>(null);
  const drag = useRef<{ pointerId: number; last: { x: number; y: number } } | null>(null);
  const pull = useRef<{ pointerId: number; id: string; x: number; y: number; started: boolean } | null>(null);
  const pulled = useRef(false);
  /** The node pressed while it was swinging home. It is on the canvas, so the click that may follow lands on no link. */
  const caught = useRef<string | null>(null);
  const motion = useRef<GraphMotion | null>(null);
  const frame = useRef(0);
  const litRef = useRef<SVGPathElement>(null);
  const motionHeld = useRef<string | null>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  /** The nodes a pull has in motion, until they are home again; drawn over the graph rather than in it. */
  const [moving, setMoving] = useState<ReadonlySet<string> | null>(null);
  /** The node in hand. It stays the emphasised one until everything is home, so the graph beneath has nothing to repaint. */
  const [held, setHeld] = useState<string | null>(null);

  const positions = useMemo(() => new Map(data.nodes.map((node) => [node.id, node])), [data.nodes]);
  const neighbours = useMemo(() => adjacency(data.edges), [data.edges]);
  const searching = query.trim() !== "";
  const matches = useMemo(() => new Set(data.nodes.filter((node) => matchesQuery(node, query)).map((node) => node.id)), [data.nodes, query]);
  const emphasised = held ?? hovered ?? focusId;
  const emphasisedSet = useMemo(
    () => (emphasised ? new Set([emphasised, ...(neighbours.get(emphasised) ?? [])]) : null),
    [emphasised, neighbours],
  );
  const unlinkedCount = useMemo(() => data.nodes.filter((node) => node.kind === "DOCUMENT" && node.inDegree + node.outDegree === 0).length, [data.nodes]);
  const hasUnresolved = useMemo(() => data.nodes.some((node) => node.kind === "UNRESOLVED"), [data.nodes]);

  // The graph opens on its linked part, with a tall shelf of unlinked nodes running
  // off below it. What the reader asked for is never left out of sight: a focused or
  // found node on the shelf opens the whole drawing instead.
  const height = useMemo(() => (interactive ? openingHeight(data) : data.height), [interactive, data]);
  const wholeZoom = height / data.height;
  const soughtBelow = useMemo(
    () => height < data.height && data.nodes.some((node) => node.inDegree + node.outDegree === 0 && (node.id === focusId || (searching && matches.has(node.id)))),
    [height, data, focusId, searching, matches],
  );
  const home = useMemo(
    (): View => (soughtBelow ? { k: wholeZoom, x: ((1 - wholeZoom) * data.width) / 2, y: 0 } : OPENING),
    [soughtBelow, wholeZoom, data.width],
  );
  // The reader's place belongs to the drawing it was chosen in, and to what they were
  // looking for: a refresh keeps it; a filter that changes the drawing, or a new focus, starts over.
  const drawing = useMemo(() => [focusId, data.width, data.height, ...data.nodes.map((node) => node.id)].join(" "), [data, focusId]);
  const [movedIn, setMovedIn] = useState(drawing);
  if (movedIn !== drawing) {
    setMovedIn(drawing);
    setMoved(null);
    // Filtering can unmount the card while its menu is open. In that case
    // the menu never gets a close callback to release its keyboard target.
    setCardMenuId(null);
    setFocusedCard(null);
    setPointed(null);
    setContextId(null);
  }
  const view = moved ?? home;
  // Zooming out keeps the middle in place, so it takes half the zoom that fits the whole drawing to bring in its foot.
  const minZoom = Math.min(MIN_ZOOM, wholeZoom / 2);

  // How many screen pixels one unit of the drawing is, for label size. Measured
  // after mount, so the server render has no labels rather than wrong-sized ones.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setPxPerUnit(Math.min(rect.width / data.width, rect.height / height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [data.width, height]);

  const zoomAt = useCallback((clientX: number | null, clientY: number | null, factor: number) => {
    const svg = svgRef.current;
    setMoved((from) => {
      const current = from ?? home;
      const k = Math.min(MAX_ZOOM, Math.max(minZoom, current.k * factor));
      if (!svg || k === current.k) return from;
      const centre = clientX === null || clientY === null
        ? { x: data.width / 2, y: height / 2 }
        : toDrawing(svg, clientX, clientY);
      // Keep the point under the cursor where it is.
      return { k, x: centre.x - (centre.x - current.x) * (k / current.k), y: centre.y - (centre.y - current.y) * (k / current.k) };
    });
  }, [data.width, height, home, minZoom]);

  // Tab reaches nodes that are out of sight, which SVG does not scroll to: bring one in when focus lands on it.
  const reveal = useCallback((node: GraphViewNode) => {
    const matrix = svgRef.current?.getScreenCTM();
    const box = svgRef.current?.getBoundingClientRect();
    if (!matrix || !box) return;
    setMoved((from) => {
      const { k, x, y } = from ?? home;
      const at = new DOMPoint(node.x * k + x, node.y * k + y).matrixTransform(matrix);
      if (at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom) return from;
      return { k, x: data.width / 2 - node.x * k, y: height / 2 - node.y * k };
    });
  }, [data.width, height, home]);

  // A wheel listener has to be non-passive to stop the page scrolling under it.
  useEffect(() => {
    const svg = svgRef.current;
    if (!interactive || !svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [interactive, zoomAt]);

  const movingEdges = useMemo(() => (moving ? data.edges.filter((edge) => moving.has(edge.from) || moving.has(edge.to)) : []), [data.edges, moving]);
  // Read once for a pull, from the drawing itself, so the canvas has its colours in either theme and declares none.
  const inks = useRef<{ edge: string; nodes: Map<string, { fill: string; stroke: string; alpha: number }>; label: { fill: string; halo: string; font: string } | null } | null>(null);
  const paint = useCallback(() => {
    const canvas = overlayRef.current, svg = svgRef.current, ink = inks.current;
    const at = motion.current?.positions;
    const matrix = svg?.getScreenCTM();
    const context = canvas?.getContext("2d");
    if (!canvas || !matrix || !context || !at || !ink) return;
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(box.width * ratio), height = Math.round(box.height * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const zoom = matrix.a * view.k;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, box.width, box.height);
    // In screen pixels, so that lines keep their width at any zoom, as the drawing's do.
    const place = (point: { x: number; y: number }) => ({
      x: (point.x * view.k + view.x) * matrix.a + matrix.e - box.left,
      y: (point.y * view.k + view.y) * matrix.d + matrix.f - box.top,
    });
    context.lineWidth = 1.25;
    context.strokeStyle = ink.edge;
    context.globalAlpha = 0.4;
    context.beginPath();
    for (const { from, to } of movingEdges) {
      const start = at.get(from) ?? positions.get(from), end = at.get(to) ?? positions.get(to);
      if (!start || !end) continue;
      const a = place(start), b = place(end);
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
    }
    context.stroke();
    for (const [id, { fill, stroke, alpha }] of ink.nodes) {
      const node = positions.get(id), now = at.get(id);
      if (!node || !now) continue;
      const { x, y } = place(now);
      context.globalAlpha = alpha;
      context.beginPath();
      context.arc(x, y, node.radius * zoom, 0, 2 * Math.PI);
      context.fillStyle = fill;
      context.fill();
      if (node.kind !== "UNRESOLVED") continue;
      context.setLineDash([2, 1.5]);
      context.strokeStyle = stroke;
      context.stroke();
      context.setLineDash([]);
    }
    context.globalAlpha = 1;
    const node = held ? positions.get(held) : undefined, now = held ? at.get(held) : undefined;
    if (!node || !now || !ink.label) return;
    const { x, y } = place(now);
    context.font = ink.label.font;
    context.textAlign = "center";
    context.lineJoin = "round";
    context.lineWidth = LABEL_PX * 0.4;
    context.strokeStyle = ink.label.halo;
    context.fillStyle = ink.label.fill;
    const baseline = y + node.radius * zoom + 2 + LABEL_PX * 0.95;
    context.strokeText(nodeLabel(node.title), x, baseline);
    context.fillText(nodeLabel(node.title), x, baseline);
  }, [positions, movingEdges, held, view]);
  const latestPaint = useRef(paint);
  useLayoutEffect(() => {
    latestPaint.current = paint;
  }, [paint]);
  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    motion.current = null;
    setMoving(null);
    setHeld(null);
  }, []);
  // Drives the motion for as long as anything is in it.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!moving || !svg) return;
    const nodes = new Map<string, { fill: string; stroke: string; alpha: number }>();
    for (const element of svg.querySelectorAll("[data-node-id]")) {
      const id = element.getAttribute("data-node-id") ?? "";
      const dot = moving.has(id) ? element.querySelector("[data-dot]") : null;
      if (!dot) continue;
      const { fill, stroke, fillOpacity } = getComputedStyle(dot);
      nodes.set(id, { fill, stroke, alpha: Number(fillOpacity || 1) });
    }
    const text = svg.querySelector(`[data-node-id="${CSS.escape(motionHeld.current ?? "")}"] text`);
    const type = text ? getComputedStyle(text) : null;
    inks.current = {
      edge: litRef.current ? getComputedStyle(litRef.current).stroke : "",
      nodes,
      label: type ? { fill: type.fill, halo: type.stroke, font: `${type.fontWeight} ${LABEL_PX}px ${type.fontFamily}` } : null,
    };
    latestPaint.current();
    let last = performance.now();
    let owed = 0;
    const step = (now: number) => {
      // At most three steps a frame: a slow frame slows the motion rather than jumping it.
      owed = Math.min(owed + Math.max(0, now - last), 3 * STEP_MS);
      last = now;
      for (; owed >= STEP_MS; owed -= STEP_MS) {
        if (!motion.current?.tick()) {
          stop();
          return;
        }
      }
      latestPaint.current();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [moving, stop]);
  // Another graph (a filter, another page): what was in motion is not in it.
  useEffect(() => () => {
    pull.current = null;
    caught.current = null;
    stop();
  }, [data, stop]);

  // A press below the threshold has no explicit capture. It can end outside
  // the SVG, and must then stop reserving the next pointer.
  useEffect(() => {
    if (!interactive) return;
    const release = (event: PointerEvent) => {
      if (pull.current?.pointerId === event.pointerId && !pull.current.started) pull.current = null;
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [interactive]);

  const pullTo = (event: ReactPointerEvent<SVGSVGElement>) => {
    const active = pull.current;
    const svg = svgRef.current;
    if (!active || !svg || active.pointerId !== event.pointerId) return;
    // Let go outside the drawing, before it was a pull.
    if (event.buttons === 0) {
      endDrag(event);
      return;
    }
    if (!active.started) {
      if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < (event.pointerType === "mouse" ? PULL_THRESHOLD : TOUCH_PULL_THRESHOLD)) return;
      active.started = true;
      caught.current = null;
      // Only now: capturing at the press would take the click away from the link.
      svg.setPointerCapture(event.pointerId);
      setHeld(active.id);
      motionHeld.current = active.id;
      // Caught on its way home, it goes on from where it is.
      if (!motion.current?.positions.has(active.id)) {
        const along = pulledAlong(active.id, neighbours);
        motion.current = createGraphMotion(data.nodes.filter((node) => along.has(node.id)), data.edges);
        setMoving(along);
      }
    }
    const point = toDrawing(svg, event.clientX, event.clientY);
    motion.current?.hold(active.id, (point.x - view.x) / view.k, (point.y - view.y) / view.k);
  };

  /** The node in motion under a point on screen; the drawing beneath does not have it. */
  const movingAt = (clientX: number, clientY: number): string | undefined => {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix || !motion.current) return undefined;
    let nearest: string | undefined;
    let within = Infinity;
    for (const [id, now] of motion.current.positions) {
      const at = new DOMPoint(now.x * view.k + view.x, now.y * view.k + view.y).matrixTransform(matrix);
      const outside = Math.hypot(at.x - clientX, at.y - clientY) - (positions.get(id)?.radius ?? 0) * view.k * matrix.a;
      if (outside <= CATCH_REACH && outside < within) [nearest, within] = [id, outside];
    }
    return nearest;
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    setFocusedCard(null);
    // One pointer at a time: a second finger neither takes a pull over nor pans the graph under it.
    const busy = pull.current ?? drag.current;
    if (busy && busy.pointerId !== event.pointerId) return;
    pulled.current = false;
    caught.current = null;
    pull.current = null;
    if (!interactive || event.button !== 0) return;
    const inPlace = (event.target as Element).closest("[data-node-id]")?.getAttribute("data-node-id");
    const id = inPlace ?? movingAt(event.clientX, event.clientY);
    if (id) {
      if (!inPlace) caught.current = id;
      pull.current = { pointerId: event.pointerId, id, x: event.clientX, y: event.clientY, started: false };
      return;
    }
    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, last: toDrawing(svg, event.clientX, event.clientY) };
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    pullTo(event);
    const active = drag.current;
    const svg = svgRef.current;
    if (!active || !svg || active.pointerId !== event.pointerId) return;
    const point = toDrawing(svg, event.clientX, event.clientY);
    const dx = point.x - active.last.x;
    const dy = point.y - active.last.y;
    active.last = point;
    setMoved((from) => {
      const current = from ?? home;
      return { ...current, x: current.x + dx, y: current.y + dy };
    });
  };
  const endDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
    if (pull.current?.pointerId !== event.pointerId) return;
    pulled.current = pull.current.started;
    pull.current = null;
    if (!pulled.current) return;
    // Following the pointer is the reader's own movement; swinging back is not, so it is what reduced motion leaves out.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) stop();
    else motion.current?.release();
  };
  // The click that ends a pull is not a click on the node. One from the keyboard (`detail` 0) always is.
  const onClickCapture = (event: MouseEvent) => {
    const id = caught.current;
    if (id && event.detail !== 0) {
      caught.current = null;
      event.preventDefault();
      event.stopPropagation();
      const { ctrlKey, metaKey, shiftKey, altKey } = event;
      svgRef.current?.querySelector(`[data-node-id="${CSS.escape(id)}"]`)
        ?.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey, altKey }));
      return;
    }
    if (!pulled.current || event.detail === 0) return;
    pulled.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  // The same three keys the controls advertise; the container hears them from
  // whichever node or button inside it has focus.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || cardMenuId) return;
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target) || event.metaKey || event.ctrlKey || event.altKey) return;
    // The card is painted outside the SVG. Put it immediately after its
    // document in the Tab order without inserting HTML into the drawing.
    if (event.key === "Tab" || event.key === "Escape") {
      const nodeLink = target.closest<SVGAElement>("a[data-node-id]");
      const card = target.closest<HTMLElement>("[data-graph-card]");
      let next: HTMLElement | SVGAElement | undefined | null;
      if (nodeLink && event.key === "Tab" && !event.shiftKey) {
        const id = nodeLink.getAttribute("data-node-id")!;
        next = event.currentTarget.querySelector<HTMLButtonElement>(`[data-graph-card="${CSS.escape(id)}"] button`);
      } else if (card && svgRef.current) {
        const links = Array.from(svgRef.current.querySelectorAll<SVGAElement>("a[data-node-id]"));
        const index = links.findIndex(link => link.dataset.nodeId === card.dataset.graphCard);
        if (index !== -1) next = links[index + (event.shiftKey || event.key === "Escape" ? 0 : 1)];
      }
      if (next) {
        event.preventDefault();
        next.focus({ preventScroll: true });
      }
      return;
    }
    if (!interactive) return;
    if (event.key === "+" || event.key === "=") zoomAt(null, null, ZOOM_STEP);
    else if (event.key === "-" || event.key === "_") zoomAt(null, null, 1 / ZOOM_STEP);
    else if (event.key === "0") setMoved(null);
    else return;
    event.preventDefault();
  };

  const scale = pxPerUnit === null ? null : pxPerUnit * view.k;

  const shelf = data.unlinked;
  const shelfCaption = useMemo(() => (unlinkedCount > 0 && shelf ? { ...shelf, text: `Not linked · ${unlinkedCount}` } : null), [unlinkedCount, shelf]);

  // Which nodes are named at this zoom (graph-model.selectVisibleLabels).
  const visibleLabels = useMemo(() => {
    if (scale === null) return new Set<string>();
    const forced = new Set<string>();
    if (focusId) forced.add(focusId);
    if (held ?? hovered) forced.add((held ?? hovered)!);
    const boosted = new Set<string>();
    if (emphasisedSet) for (const id of emphasisedSet) boosted.add(id);
    if (searching) for (const id of matches) boosted.add(id);
    return selectVisibleLabels(data.nodes, { pxPerUnit: scale, forced, boosted, zoom: interactive ? view.k : undefined, caption: shelfCaption });
  }, [scale, interactive, view.k, shelfCaption, data.nodes, focusId, held, hovered, emphasisedSet, searching, matches]);

  // Where the card goes: on screen, beside the hovered node, wherever pan and
  // zoom have put it. Read from the DOM after layout, so it is never a frame behind.
  // None during a pull: the node is not where it would point.
  const cardMounted = card !== null;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const svg = svgRef.current;
    const node = hovered && !moving ? positions.get(hovered) : undefined;
    if (!frame || !svg || !node || scale === null) {
      setCard(null);
      return;
    }
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(node.x * view.k + view.x, node.y * view.k + view.y).matrixTransform(matrix);
    const box = frame.getBoundingClientRect();
    // Once mounted, measure the actual card and button before the first paint.
    const panel = cardMounted ? frame.querySelector<HTMLElement>("[data-graph-card]") : null;
    const button = panel?.querySelector("button");
    setCard(graphCardPosition(node, data.nodes, {
      x: point.x - box.left, y: point.y - box.top, width: box.width, height: box.height, scale,
    }, {
      width: panel?.offsetWidth ?? 0, height: panel?.offsetHeight ?? 0,
      buttonWidth: button?.offsetWidth ?? 0,
      inset: panel ? panel.clientLeft + parseFloat(getComputedStyle(panel).paddingRight) : 0,
    }));
  }, [cardMounted, hovered, moving, positions, view, scale, data.nodes]);

  const segments = useMemo(() => edgeSegments(moving ? data.edges.filter((edge) => !moving.has(edge.from) && !moving.has(edge.to)) : data.edges, positions), [data.edges, positions, moving]);
  const { restPath, litPath } = useMemo(
    () => edgePaths(segments, emphasised, searching ? matches : null),
    [segments, emphasised, searching, matches],
  );
  const stepBack = emphasisedSet !== null || searching;

  const labelSize = scale === null ? null : LABEL_PX / scale;
  // Translation and hover-card measurement do not change node markup.
  const nodeElements = useMemo(() => data.nodes.map((node) => {
    const isFocus = node.id === focusId;
    const isEmphasised = node.id === emphasised;
    const inEmphasis = emphasisedSet !== null && emphasisedSet.has(node.id);
    const found = searching && matches.has(node.id);
    const dim = (emphasisedSet !== null && !inEmphasis && !found) || (searching && !found && !inEmphasis);
    const unresolved = node.kind === "UNRESOLVED";
    // Where a click goes: the page, or for a target nothing answers to, the form that makes it (when the reader may).
    const destination = node.href ?? node.createHref;
    const summary = `${node.title}${unresolved ? (node.createHref ? " (unresolved; click to create it)" : " (unresolved)") : ""}, ${node.inDegree} incoming, ${node.outDegree} outgoing`;
    const accent = !unresolved && (inEmphasis || found);
    const body = (
      <>
        {isFocus && !unresolved ? <circle cx={node.x} cy={node.y} r={node.radius + 6} className="fill-kh-highlight" /> : null}
        <circle
          cx={node.x}
          cy={node.y}
          r={node.radius + 3.5}
          fill="none"
          vectorEffect="non-scaling-stroke"
          strokeWidth={1.5}
          className={`stroke-kh-focus transition-opacity duration-120 ${isEmphasised ? "opacity-100" : "opacity-0 group-focus-visible:opacity-100"}`}
        />
        <circle
          cx={node.x}
          cy={node.y}
          r={node.radius}
          data-dot
          strokeDasharray={unresolved ? "2 1.5" : undefined}
          vectorEffect="non-scaling-stroke"
          strokeWidth={unresolved ? 1.25 : 0}
          className={`transition-colors duration-120 ${
            unresolved ? "fill-kh-bg stroke-kh-text-muted" : accent ? "fill-kh-primary" : "fill-kh-border-strong"
          }`}
        />
        {labelSize !== null && visibleLabels.has(node.id) ? (
          <text
            x={node.x}
            y={node.y + node.radius + 2 * (1 / (scale ?? 1)) + labelSize * 0.95}
            textAnchor="middle"
            fontSize={labelSize}
            letterSpacing="-0.01em"
            paintOrder="stroke"
            strokeWidth={labelSize * 0.4}
            strokeLinejoin="round"
            className={`pointer-events-none stroke-kh-bg ${isEmphasised || isFocus ? "fill-kh-text font-medium" : inEmphasis || found ? "fill-kh-text" : "fill-kh-text-secondary"}`}
          >
            {nodeLabel(node.title)}
          </text>
        ) : null}
      </>
    );
    const className = `group outline-none ${destination ? "cursor-pointer" : "cursor-default"}`;
    // Dimmed by paint, at once, rather than by a fading `opacity` on the link: each of those is a layer of its own
    // to the browser, and a thousand of them held a hover at 6 frames a second.
    const paintAlpha = dim ? 0.25 : undefined;
    // Hidden by an attribute, so that a link being pulled keeps its focus.
    const inPlace = <g data-dim={dim ? "" : undefined} fillOpacity={paintAlpha} strokeOpacity={paintAlpha} display={moving?.has(node.id) ? "none" : undefined}>{body}</g>;
    return destination ? (
      <a
        key={node.id}
        data-node-id={node.id}
        href={destination}
        aria-label={summary}
        className={className}
        onMouseEnter={() => showCard(node.id)}
        onMouseLeave={leaveCard}
        onFocus={(event) => {
          showCard(node.id);
          if (event.currentTarget.matches(":focus-visible")) {
            setFocusedCard(node.id);
            if (interactive) reveal(node);
          }
        }}
        onBlur={() => { setFocusedCard(null); leaveCard(); }}
        onClick={(event) => {
          if (!plainClick(event)) return;
          event.preventDefault();
          router.push(destination);
        }}
      >
        {inPlace}
      </a>
    ) : (
      // Not a link — there is no page — but still something in the graph
      // that a screen reader must be able to say is there.
      <g
        key={node.id}
        data-node-id={node.id}
        role="img"
        aria-label={summary}
        className={className}
        onMouseEnter={() => showCard(node.id)}
        onMouseLeave={leaveCard}
      >
        {inPlace}
      </g>
    );
  }), [data.nodes, focusId, emphasised, emphasisedSet, searching, matches, visibleLabels, labelSize, scale, router, moving, interactive, reveal, showCard, leaveCard]);

  const groups = useMemo(() => graphTargetGroups(data.nodes), [data.nodes]);
  const contextMenu = useReadingActions(graphDocument(contextId ? positions.get(contextId) : undefined));

  const cardNode = hovered ? positions.get(hovered) : undefined;

  return (
    <div ref={frameRef} className="relative h-full w-full" onKeyDown={onKeyDown}>
      <ContextMenuRoot open={contextMenu !== null} onOpenChange={(open, details) => {
        if (open) {
          // The graph measures radial movement. A diagonal pull can start
          // before either axis trips the context trigger's long-press limit.
          if (pull.current?.started || drag.current) return details.cancel();
          const target = details.event.target;
          const link = target instanceof Element ? target.closest<SVGAElement>("a[data-node-id]") : null;
          const id = link?.getAttribute("data-node-id");
          if (!id || !positions.has(id)) return details.cancel();
          contextLink.current = link;
          setContextId(id);
        } else {
          setContextId(null);
          if (details.reason === "escape-key") {
            const link = contextLink.current;
            requestAnimationFrame(() => link?.focus({ preventScroll: true }));
          }
        }
      }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${data.width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label={ariaLabel}
        className={`h-full w-full select-none ${interactive ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={event => {
          // A touch starts with implicit capture on the child. Its loss bubbles
          // during transfer to the SVG and must not end the pull we just began.
          if (event.target === event.currentTarget) endDrag(event);
        }}
        onClickCapture={onClickCapture}
        // The browser's own link drag would take the pointer away from a pull.
        onDragStart={interactive ? (event) => event.preventDefault() : undefined}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <path
            d={restPath}
            fill="none"
            vectorEffect="non-scaling-stroke"
            strokeWidth={1}
            className={`stroke-kh-border-strong transition-opacity duration-120 ${stepBack ? "opacity-10" : "opacity-40"}`}
          />
          <path ref={litRef} d={litPath} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={1.25} className="stroke-kh-primary opacity-80 transition-opacity duration-120" />

          {shelfCaption && labelSize !== null ? (
            <text
              x={shelfCaption.x}
              y={shelfCaption.y}
              textAnchor="middle"
              fontSize={labelSize}
              letterSpacing="0"
              className="pointer-events-none fill-kh-text-muted font-medium"
            >
              {shelfCaption.text}
            </text>
          ) : null}

          {groups.map(({ resolved, start, nodes }) => {
            const elements = nodeElements.slice(start, start + nodes.length);
            return resolved
              ? <ContextMenuTrigger key={start} render={<g />}>{elements}</ContextMenuTrigger>
              : <Fragment key={start}>{elements}</Fragment>;
          })}
        </g>
      </svg>
      <ContextMenuContent>
        {contextMenu && <ActionMenuItems actions={contextMenu.actions} onRun={action => contextMenu.onRun(action, contextLink.current ?? undefined)} />}
      </ContextMenuContent>
      </ContextMenuRoot>

      {moving ? <canvas ref={overlayRef} aria-hidden="true" data-graph-pull className="pointer-events-none absolute inset-0 h-full w-full" /> : null}

      {cardNode && card ? <NodeCard
        node={cardNode} {...card} onEnter={() => showCard(cardNode.id)} onLeave={leaveCard}
        onFocusChange={setFocusedCard}
        onActiveChange={active => {
          setCardMenuId(active ? cardNode.id : null);
          if (!active) {
            showCard(cardNode.id);
            leaveCard();
          }
        }}
        getLink={() => svgRef.current?.querySelector<SVGAElement>(`a[data-node-id="${CSS.escape(cardNode.id)}"]`)}
      /> : null}

      {interactive ? (
        <>
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 text-caption text-kh-text-muted">
            <span className="flex items-center gap-1.5">
              <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="3.5" className="fill-kh-border-strong" /></svg>
              Document
            </span>
            {hasUnresolved ? (
              <span className="flex items-center gap-1.5">
                <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="3" strokeDasharray="2 1.5" strokeWidth="1.25" className="fill-kh-bg stroke-kh-text-muted" /></svg>
                Unresolved
              </span>
            ) : null}
            <span className="hidden text-kh-text-muted sm:[@media(hover:hover)]:inline">Scroll to zoom · drag to pan or pull a node</span>
          </div>
          <div role="group" aria-label="Zoom" className="absolute bottom-3 right-3 flex items-center rounded-md border border-kh-border bg-kh-bg">
            <Tooltip label="Zoom out" keys="−" side="top"><button type="button" aria-label="Zoom out" onClick={() => zoomAt(null, null, 1 / ZOOM_STEP)} className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}>
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button></Tooltip>
            <span aria-live="polite" className="w-10 text-center text-caption tabular-nums text-kh-text-muted">{Math.round(view.k * 100)}%</span>
            <Tooltip label="Zoom in" keys="+" side="top"><button type="button" aria-label="Zoom in" onClick={() => zoomAt(null, null, ZOOM_STEP)} className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button></Tooltip>
            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-kh-border" />
            <Tooltip label="Reset view" keys="0" side="top"><button type="button" aria-label="Reset view" onClick={() => setMoved(null)} className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}>
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button></Tooltip>
          </div>
        </>
      ) : null}
    </div>
  );
}
