import { forceLink, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";

type MotionNode = { id: string; x: number; y: number };
type Body = SimulationNodeDatum & { id: string; x: number; y: number; vx: number; vy: number; homeX: number; homeY: number };
type Spring = SimulationLinkDatum<Body> & { length: number };

/** As many nodes as a pull moves: what keeps it smooth on a graph of any size. */
export const PULLED_LIMIT = 60;
/** How firmly a node is held to its place, against a link's pull: weak, so a pulled node takes its neighbours along. */
const HOME_STRENGTH = 0.05;
/** Below d3's 0.4, so a node let go overshoots a little and swings back rather than easing in. */
const FRICTION = 0.28;
/** In the drawing's units: nodes this close to their places, and this slow, are at rest. */
const REST = 0.3;
/** The longest it runs after a release: a backstop. */
const MAX_TICKS = 300;
/**
 * Once the node is let go, links slacken over this many steps and only the
 * pull home is left. A link knows its length and not its direction, so a node
 * could otherwise settle folded to the wrong side of its neighbour.
 */
const SLACKENS_IN = 40;

/** The node and those nearest it by links, nearest first, up to `limit`. */
export function pulledAlong(id: string, neighbours: ReadonlyMap<string, ReadonlySet<string>>, limit = PULLED_LIMIT): Set<string> {
  const reached = new Set([id]);
  for (const from of reached) {
    for (const next of neighbours.get(from) ?? []) {
      if (reached.size >= limit) return reached;
      reached.add(next);
    }
  }
  return reached;
}

/**
 * A few nodes as springs whose resting state is where the server put them: a
 * link's natural length is the distance the layout gave it, and every node is
 * drawn to its own place. It knows nothing of the DOM or of time; whoever
 * drives it calls `tick`.
 */
export function createGraphMotion(nodes: readonly MotionNode[], edges: readonly { from: string; to: string }[]) {
  const bodies: Body[] = nodes.map(({ id, x, y }) => ({ id, x, y, vx: 0, vy: 0, homeX: x, homeY: y }));
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const springs: Spring[] = [];
  const degree = new Map<unknown, number>();
  for (const { from, to } of edges) {
    const source = byId.get(from), target = byId.get(to);
    if (!source || !target || source === target) continue;
    springs.push({ source, target, length: Math.hypot(source.x - target.x, source.y - target.y) });
    for (const end of [source, target]) degree.set(end, (degree.get(end) ?? 0) + 1);
  }
  // d3's own link strength: a leaf is held to its hub firmly, and a hub is not dragged about by each of them.
  const firmness = (spring: Spring) => 1 / Math.min(degree.get(spring.source)!, degree.get(spring.target)!);
  const link = forceLink<Body, Spring>(springs).distance((spring) => spring.length);
  const simulation = forceSimulation(bodies)
    // Rest is decided by distance below, not by cooling: cooled forces would stop short of home.
    .alphaDecay(0)
    .velocityDecay(FRICTION)
    .force("link", link)
    .force("x", forceX<Body>((body) => body.homeX).strength(HOME_STRENGTH))
    .force("y", forceY<Body>((body) => body.homeY).strength(HOME_STRENGTH))
    .stop();
  let ticks = 0;
  let held: Body | null = null;

  return {
    /** Where every node is now, by id. The same objects throughout: read them after a `tick`. */
    positions: byId as ReadonlyMap<string, { x: number; y: number }>,
    /** Holds a node at a point; its neighbours follow. */
    hold(id: string, x: number, y: number) {
      const body = byId.get(id);
      if (!body) return;
      if (held && held !== body) held.fx = held.fy = null;
      held = body;
      body.fx = x;
      body.fy = y;
      ticks = 0;
    },
    release() {
      if (held) held.fx = held.fy = null;
      held = null;
      ticks = 0;
    },
    /** One step. `false` once everything is home, exactly. */
    tick(): boolean {
      const grip = held ? 1 : Math.max(0, 1 - ticks / SLACKENS_IN);
      link.strength((spring) => grip * firmness(spring));
      simulation.tick();
      ticks += 1;
      if (held) return true;
      const resting = bodies.every((body) =>
        Math.abs(body.x - body.homeX) < REST && Math.abs(body.y - body.homeY) < REST && Math.abs(body.vx) < REST && Math.abs(body.vy) < REST);
      if (!resting && ticks < MAX_TICKS) return true;
      for (const body of bodies) {
        body.x = body.homeX;
        body.y = body.homeY;
        body.vx = body.vy = 0;
      }
      return false;
    },
  };
}

export type GraphMotion = ReturnType<typeof createGraphMotion>;
