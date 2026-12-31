// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ReadRevisionMarker } from "@/components/knowledge/read-revision-marker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("says a revision was opened to be read only for the one the page opened with", async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const root = createRoot(document.createElement("div"));
  const show = (revisionId: string) => act(async () => root.render(createElement(ReadRevisionMarker, { workspaceId: "w", documentId: "d", revisionId, opened: "r-1" })));
  await show("r-1");
  await show("r-2");
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body as string))).toEqual([{ revisionId: "r-1", opened: "yes" }, { revisionId: "r-2" }]);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("marks a version saved while writing only once it has stood ten seconds, and the one the page opened with at once", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const marked = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  const root = createRoot(document.createElement("div"));
  const show = (revisionId: string) => act(async () => root.render(createElement(ReadRevisionMarker, { workspaceId: "w", documentId: "d", revisionId, opened: "r-1", writing: true })));
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await show("r-1");
    expect(marked()).toEqual([{ revisionId: "r-1", opened: "yes" }]);
    await show("r-2");
    await wait(9_000);
    await show("r-3");
    await wait(9_999);
    expect(marked()).toHaveLength(1);
    await wait(1);
    expect(marked().slice(1)).toEqual([{ revisionId: "r-3" }]);
    await show("r-4");
    await act(async () => root.unmount());
    await wait(20_000);
    expect(marked()).toHaveLength(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
