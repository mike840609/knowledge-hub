import { afterEach, expect, it, vi } from "vitest";
import { createPreviewCache } from "@/components/search/preview-cache";

afterEach(() => vi.unstubAllGlobals());

const result = { ok: true, json: async () => ({ title: "Note", markdown: "Text" }) };

it("promotes a pending read and does not cache a stale response after a reset", async () => {
  const cache = createPreviewCache();
  const fetch = vi.fn(async () => result);
  vi.stubGlobal("fetch", fetch);
  const first = cache.read("doc");
  expect(cache.read("doc")).toBe(first);
  cache.reset();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect(cache.get("doc")).toBeUndefined();
  await cache.read("doc");
  expect(cache.get("doc")?.markdown).toBe("Text");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("aborts unrelated work and bounds the number of cached previews", async () => {
  const cache = createPreviewCache();
  vi.stubGlobal("fetch", async () => result);
  const abandoned = cache.read("stale");
  cache.stopUnless("active");
  await expect(abandoned).rejects.toMatchObject({ name: "AbortError" });
  for (let i = 0; i < 13; i++) await cache.read(String(i));
  expect(cache.get("0")).toBeUndefined();
  expect(cache.get("1")?.title).toBe("Note");
  expect(cache.get("12")?.title).toBe("Note");
});

it("plans compact tables in the worker and keeps their continuation headers on a cache hit", async () => {
  const markdown = "| Name |\n| --- |\n" + "| A |\n".repeat(60);
  const plan = { offsets: [0, 161, 305], tableHeaders: { 161: [0, 17], 305: [0, 17] } };
  const send = vi.fn();
  vi.stubGlobal("Worker", class {
    onmessage?: (event: unknown) => void;
    postMessage(job: { id: number }) {
      send(job);
      this.onmessage?.({ data: { id: job.id, result: plan } });
    }
    terminate() {}
  });
  vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ title: "Notes", markdown }) }));
  const cache = createPreviewCache();
  await cache.read("compact");
  expect(await cache.read("compact")).toMatchObject(plan);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "preview", markdown }));
});
