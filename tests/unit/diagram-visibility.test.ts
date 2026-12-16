// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createDiagramQueue, nearViewport } from "@/components/knowledge/mermaid-queue";

afterEach(() => { vi.unstubAllGlobals(); });

it("defers off-screen work without holding visible diagrams and reuses only matching drawings", async () => {
  const enter = new Map<Element, () => void>();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(key: Element) {
      enter.set(key, () => this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
    }
    disconnect() {}
  });
  const render = vi.fn(async () => ({ svg: '<svg viewBox="0 0 12 18"></svg>', diagramType: "flowchart-v2" }));
  const revoke = vi.fn();
  let theme = "light", id = 0;
  const queue = nearViewport(createDiagramQueue({
    theme: () => theme,
    load: async () => ({ inspect: async () => ({ type: "flowchart-v2" }), render }),
    toUrl: () => "blob:" + ++id, revoke, decodes: async () => true, pause: async () => {},
  }));
  const off = document.createElement("figure"), visible = document.createElement("figure");
  const waiting = queue.draw(off, 0, "offscreen");
  async function display() {
    const result = queue.draw(visible, 1, "visible");
    enter.get(visible)!();
    return result;
  }
  expect(await display()).toMatchObject({ drawn: { url: "blob:1" } });
  queue.forget(visible);
  expect(revoke).toHaveBeenCalledWith("blob:1");
  expect(await display()).toMatchObject({ drawn: { url: "blob:2" } });
  expect(render).toHaveBeenCalledTimes(1);
  theme = "dark";
  await display();
  expect(render).toHaveBeenCalledTimes(2);
  queue.forget(off);
  enter.get(off)!();
  await waiting;
  expect(render).toHaveBeenCalledTimes(2);
});
