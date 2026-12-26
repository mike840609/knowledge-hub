// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphCanvas } from "@/components/knowledge/graph-canvas";
import { toGraphViewData, type GraphViewData } from "@/components/knowledge/graph-model";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

/** `linked` documents in a tree, and `unlinked` ones on the shelf below it. */
function graph(linked: number, unlinked: number, prefix = "n"): GraphViewData {
  const edges = Array.from({ length: linked - 1 }, (_, i) => ({ from: `${prefix}${i + 1}`, to: `${prefix}${Math.floor(i / 3)}`, count: 1 }));
  const nodes = Array.from({ length: linked + unlinked }, (_, i) => {
    const id = `${prefix}${i}`;
    return {
      id, kind: "DOCUMENT" as const, title: `${i < linked ? "Linked" : "Alone"} ${i}.`, sourceId: "s",
      inDegree: edges.filter((edge) => edge.to === id).length, outDegree: edges.filter((edge) => edge.from === id).length,
    };
  });
  return toGraphViewData({ workspaceId: "w", nodes, edges, sourceNames: new Map([["s", "Source"]]) });
}
const tall = graph(40, 400);
const small = graph(10, 0);

let host: HTMLDivElement;
let root: Root;
const find = <T extends Element>(selector: string) => host.querySelector<T>(selector)!;
const svg = () => find<SVGSVGElement>("svg[role=group]");
const link = (id: string) => find<SVGAElement>(`[data-node-id="${id}"]`);
const overlay = () => host.querySelector("[data-graph-pull]");
const view = () => {
  const [x, y, k] = find("svg[role=group] > g").getAttribute("transform")!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
  return { x, y, k };
};
const at = (data: GraphViewData, id: string) => data.nodes.find((node) => node.id === id)!;
const render = (props: Partial<Parameters<typeof GraphCanvas>[0]> & { data: GraphViewData }) =>
  act(() => root.render(<GraphCanvas ariaLabel="Graph" {...props} />));
const press = (name: string) => act(() => find<HTMLButtonElement>(`button[aria-label="${name}"]`).click());
const pointer = (target: Element, type: string, x: number, y: number, init: PointerEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1, ...init,
    }));
  });
const click = (target: Element, init: MouseEventInit = {}) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...init });
  act(() => { target.dispatchEvent(event); });
  return event;
};
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  push.mockClear();
  // One unit of the drawing is one pixel, from the top left corner.
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("DOMPoint", class {
    constructor(public x = 0, public y = 0) {}
    matrixTransform() { return this; }
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => identity };
  Object.assign(SVGElement.prototype, { getScreenCTM: () => identity, setPointerCapture: () => {} });
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 900, 700));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the opening view", () => {
  const bottom = () => Number(svg().getAttribute("viewBox")!.split(" ")[3]);
  const whole = () => expect(view().y + tall.height * view().k).toBeCloseTo(bottom(), 1);

  it("is the linked part, and a tall shelf runs off below it", () => {
    render({ data: tall });
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
    expect(bottom()).toBeLessThan(tall.height / 2);
    expect(at(tall, "n39").y).toBeLessThan(bottom());
  });

  it("is the whole drawing where the graph is not interactive", () => {
    render({ data: tall, interactive: false });
    expect(bottom()).toBe(tall.height);
  });

  it("shows the whole drawing while a match or the focused document is on the shelf", () => {
    render({ data: tall, query: "Alone 439." });
    whole();
    render({ data: tall, query: "Linked 3." });
    expect(view().k).toBe(1);
    render({ data: tall, focusId: "n439" });
    whole();
  });

  it("shows the whole shelf even when the match is on its first row", () => {
    const first = tall.nodes.find(node => node.y > tall.unlinked!.y && node.y < tall.unlinked!.y + 40)!;
    render({ data: tall, focusId: first.id });
    whole();
    render({ data: tall, query: first.title });
    whole();
  });

  it("leaves the view alone once the reader has moved it, until Reset", () => {
    render({ data: tall });
    press("Zoom in");
    render({ data: tall, query: "Alone 439." });
    expect(view().k).toBeCloseTo(1.3);
    press("Reset view");
    whole();
    render({ data: tall });
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
  });

  it("can be zoomed out until the foot of the shelf is in sight", () => {
    render({ data: tall });
    for (let i = 0; i < 20; i += 1) press("Zoom out");
    expect(view().y + tall.height * view().k).toBeLessThanOrEqual(bottom() + 0.1);
  });

  it("brings a node the keyboard reaches into sight, and stays for one already there", () => {
    render({ data: tall });
    vi.spyOn(Element.prototype, "matches").mockReturnValue(true);
    act(() => link("n1").focus());
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
    act(() => link("n439").focus());
    expect(at(tall, "n439").y + view().y).toBeCloseTo(bottom() / 2, 1);
  });

  it("starts over for another graph or another focus, and keeps the reader's place when the same one is refreshed", () => {
    render({ data: tall });
    for (let i = 0; i < 20; i += 1) press("Zoom out");
    const { k } = view();
    render({ data: graph(40, 400) });
    expect(view().k).toBe(k);
    render({ data: small });
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
    press("Zoom out");
    expect(view().k).toBeLessThan(1);
    render({ data: small, focusId: "n3" });
    expect(view().k).toBe(1);
  });
});

describe("pulling a node", () => {
  const node = at(small, "n0");
  const pull = (init: PointerEventInit = {}) => {
    pointer(link("n0"), "pointerdown", node.x, node.y, init);
    pointer(svg(), "pointermove", node.x + 60, node.y, init);
    // A few frames, for the node to be where the pointer is.
    wait(50);
  };
  beforeEach(() => render({ data: small }));

  it("comes home when let go, and the click that ends it opens nothing", () => {
    pull();
    expect(overlay()).not.toBeNull();
    pointer(svg(), "pointerup", node.x + 60, node.y);
    click(link("n0"));
    expect(push).not.toHaveBeenCalled();
    wait(6000);
    expect(overlay()).toBeNull();
  });

  it.each(["pointercancel", "lostpointercapture"])("comes home on %s", (type) => {
    pull();
    pointer(svg(), type, node.x + 60, node.y);
    wait(6000);
    expect(overlay()).toBeNull();
  });

  it("keeps pulling when implicit touch capture transfers from the node to the SVG", () => {
    const touch = { pointerType: "touch" };
    pull(touch);
    pointer(link("n0"), "lostpointercapture", node.x + 60, node.y, touch);
    pointer(svg(), "pointermove", node.x + 90, node.y, touch);
    wait(6000);
    expect(overlay()).not.toBeNull();
    pointer(svg(), "pointerup", node.x + 90, node.y, touch);
    wait(6000);
    expect(overlay()).toBeNull();
  });

  it("reserves the first finger before the pull threshold", () => {
    const touch = { pointerType: "touch" };
    pointer(link("n0"), "pointerdown", node.x, node.y, touch);
    pointer(svg(), "pointerdown", 10, 10, { ...touch, pointerId: 2 });
    pointer(svg(), "pointermove", node.x + 60, node.y, touch);
    wait(50);
    expect(overlay()).not.toBeNull();
  });

  it("allows another pointer after an uncaptured press ends outside the graph", () => {
    pointer(link("n0"), "pointerdown", node.x, node.y);
    pointer(document.body, "pointerup", 0, 0);
    pull({ pointerType: "touch", pointerId: 2 });
    expect(overlay()).not.toBeNull();
  });

  it("is not taken over by a second finger, on a node or beside one", () => {
    for (const target of [() => link("n5"), svg]) {
      pull({ pointerType: "touch" });
      const second = { pointerId: 2, pointerType: "touch" };
      pointer(target(), "pointerdown", at(small, "n5").x, at(small, "n5").y, second);
      pointer(svg(), "pointermove", 5, 5, second);
      expect(view()).toEqual({ x: 0, y: 0, k: 1 });
      pointer(svg(), "pointerup", node.x + 60, node.y, { pointerType: "touch" });
      pointer(svg(), "pointerup", 5, 5, second);
      wait(6000);
      expect(overlay()).toBeNull();
    }
  });

  it("can be caught on its way home, without moving the graph", () => {
    pull();
    pointer(svg(), "pointerup", node.x + 60, node.y);
    // No frame has passed: it is still where it was let go.
    pointer(svg(), "pointerdown", node.x + 60, node.y);
    pointer(svg(), "pointermove", node.x + 90, node.y);
    wait(6000);
    expect(overlay()).not.toBeNull();
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
    pointer(svg(), "pointerup", node.x + 90, node.y);
    wait(6000);
    expect(overlay()).toBeNull();
  });

  it("opens when clicked on its way home", () => {
    pull();
    pointer(svg(), "pointerup", node.x + 60, node.y);
    pointer(svg(), "pointerdown", node.x + 60, node.y);
    pointer(svg(), "pointerup", node.x + 60, node.y);
    click(svg());
    expect(push).toHaveBeenCalledExactlyOnceWith(node.href);
  });

  it("can still be pulled when the press outlasts the way home", () => {
    pull();
    pointer(svg(), "pointerup", node.x + 60, node.y);
    pointer(svg(), "pointerdown", node.x + 60, node.y);
    wait(6000);
    expect(overlay()).toBeNull();
    pointer(svg(), "pointermove", node.x + 90, node.y);
    expect(overlay()).not.toBeNull();
  });

  it("ends when another graph takes this one's place", () => {
    pull();
    render({ data: graph(10, 0, "m") });
    expect(overlay()).toBeNull();
  });

  it("asks more travel of a finger than of a mouse before a tap becomes a pull", () => {
    for (const [pointerType, moves] of [["touch", false], ["mouse", true]] as const) {
      pointer(link("n0"), "pointerdown", node.x, node.y, { pointerType });
      pointer(svg(), "pointermove", node.x + 7, node.y, { pointerType });
      expect(overlay() !== null).toBe(moves);
      pointer(svg(), "pointerup", node.x + 7, node.y, { pointerType });
    }
  });

  it("leaves the browser's own link drag to the graph that has no pulling", () => {
    const drag = () => {
      const event = new Event("dragstart", { bubbles: true, cancelable: true });
      act(() => { link("n0").dispatchEvent(event); });
      return event.defaultPrevented;
    };
    expect(drag()).toBe(true);
    render({ data: small, interactive: false });
    expect(drag()).toBe(false);
  });
});
