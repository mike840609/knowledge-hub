import { expect, it, vi } from "vitest";
import { createDiagramQueue, type DiagramDeps } from "@/components/knowledge/mermaid-queue";
import { diagramCache, type CachedDiagram } from "@/components/knowledge/diagram-cache";

const picture = { svg: '<svg viewBox="0 0 12 34"></svg>', width: 12, height: 34, type: "flowchart-v2" };
function browser() {
  const stored = new Map<string, CachedDiagram>();
  const load = vi.fn(async () => ({
    inspect: async () => ({ type: picture.type }),
    render: async () => ({ diagramType: picture.type, svg: picture.svg }),
  }));
  const deps: DiagramDeps = {
    load, theme: () => "light",
    cache: {
      scope: () => "user/workspace",
      read: async key => stored.get(key),
      write: async (key, value) => { stored.set(key, value); },
    },
    toUrl: () => "blob:new", revoke: vi.fn(), decodes: async () => true, pause: async () => {},
  };
  const draw = (source = "flow") => createDiagramQueue(deps).draw({}, 0, source);
  return { deps, stored, draw, load };
}

it("reuses decoded drawings across queues without loading Mermaid and partitions by scope, source and theme", async () => {
  const { deps, draw, load, stored } = browser();
  await draw();
  expect(await draw()).toHaveProperty("drawn.url", "blob:new");
  expect(load).toHaveBeenCalledTimes(1);
  await draw("changed");
  deps.theme = () => "dark";
  await draw();
  deps.cache!.scope = () => "other/workspace";
  await draw();
  deps.cache!.scope = () => "other/another";
  await draw();
  expect(stored.size).toBe(5);
  deps.cache!.scope = () => undefined;
  await draw();
  expect(stored.size).toBe(5);
  expect(load).toHaveBeenCalledTimes(6);
});

it.each([{ type: "unknown" }, { height: 90 }, { svg: '<svg viewBox="0 0 12 34"><foreignObject /></svg>' }])("replaces corrupt stored data %j", async patch => {
  const { stored, draw, load } = browser();
  await draw();
  const id = [...stored.keys()][0];
  stored.set(id, { ...picture, ...patch });
  await draw();
  expect(stored.get(id)).toEqual(picture);
  expect(load).toHaveBeenCalledTimes(2);
});

it("retries a damaged cached image once and never stores a failed decode", async () => {
  const { deps, draw, load, stored } = browser();
  deps.decodes = async () => false;
  await draw();
  expect(stored.size).toBe(0);
  deps.decodes = async () => true;
  await draw();
  deps.decodes = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect(await draw()).toHaveProperty("drawn");
  expect(load).toHaveBeenCalledTimes(3);
});

it("falls back without IndexedDB", async () => {
  await diagramCache.write("key", picture);
  expect(await diagramCache.read("key")).toBeUndefined();
});
