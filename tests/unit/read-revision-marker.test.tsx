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
