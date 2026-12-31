import { afterEach, expect, it, vi } from "vitest";
import { analyze, savedLinks } from "@/components/knowledge/editor/document-analysis";

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const long = "[[Page]]" + " ".repeat(12000);

it("routes concurrent results by request and discards cancelled work", async () => {
  vi.useFakeTimers();
  const sent: { id: number }[] = [];
  const mock = { terminate: vi.fn(), postMessage: (job: { id: number }) => sent.push(job), onmessage: vi.fn() };
  vi.stubGlobal("Worker", class { constructor() { return mock; } });
  const controller = new AbortController();
  const obsolete = analyze("review", long, controller.signal);
  const active = analyze("links", long);
  controller.abort();
  mock.onmessage({ data: { id: sent[0].id, result: "stale" } });
  mock.onmessage({ data: { id: sent[1].id, result: "current" } });
  expect(await obsolete).toBeUndefined();
  expect(await active).toBe("current");
  vi.advanceTimersByTime(60000);
  expect(mock.terminate).toHaveBeenCalledOnce();
});

it("keeps link detection when workers are unavailable and skips short text", async () => {
  vi.useFakeTimers();
  const signal = new AbortController().signal;
  const fail = vi.fn();
  vi.stubGlobal("Worker", class { constructor() { fail(); throw new Error("blocked"); } });
  const short = await savedLinks("[[Page]]", signal);
  expect(fail).not.toHaveBeenCalled();
  expect(short).toContain("Page");
  expect(await savedLinks(long, signal)).toEqual(short);
  expect(fail).toHaveBeenCalledOnce();
});

it("falls back in time for paragraph actions when worker startup stalls", async () => {
  vi.useFakeTimers();
  const terminate = vi.fn();
  vi.stubGlobal("Worker", class { terminate = terminate; postMessage() {} });
  const job = savedLinks(long, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(3000);
  expect(await job).toContain("Page");
  expect(terminate).toHaveBeenCalledOnce();
});

it("keeps the editor link signature for mixed entity and percent encoded extensions", async () => {
  vi.useFakeTimers();
  const signal = new AbortController().signal;
  const plain = await savedLinks("[other](notes/b.md#top)", signal);
  expect(plain).toContain("notes/b.md");
  expect(await savedLinks("[other](notes/b&#37;2Emd#top)", signal)).toEqual(plain);
  expect(await savedLinks("[other](notes/b%&#50;Emd#top)", signal)).toEqual(plain);
});
