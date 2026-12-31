// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * A document's page draws with scripts no other page needs. On a desktop no document is prefetched until the pointer
 * rests on its link, so nothing brings them there and the first click would wait for them: the shell fetches them on
 * their own while the browser is idle. A touch screen's links are prefetched as they come into view, scripts included.
 */
const fetched: string[] = [];
const modules = ["editable-document", "owner-review-panel", "editor/rendered-editor"];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  fetched.length = 0;
  // Registered again for every test: a mock is made once and then kept, so a second test would not hear of it.
  for (const name of modules) vi.doMock(`@/components/knowledge/${name}`, () => { fetched.push(name); return {}; });
  vi.doMock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));
  vi.doMock("@/components/ui/toast", () => ({ useToast: () => () => {} }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

async function shown(element: ReactElement) {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(element));
  return () => act(async () => root.unmount());
}
/** Everything asked for so far has come: an import is answered within a few turns of the event loop. */
const settled = () => new Promise(resolve => setTimeout(resolve, 100));

it.each([
  ["a desktop", true, ["editable-document", "owner-review-panel"]],
  ["a touch screen", false, []],
])("on %s, once the browser is idle", async (_device, desktop, expected) => {
  vi.stubGlobal("matchMedia", () => ({ matches: desktop, addEventListener() {}, removeEventListener() {} }));
  const { NotePrefetchProvider } = await import("@/components/knowledge/document-row-link");
  vi.useFakeTimers();
  const leave = await shown(<NotePrefetchProvider>page</NotePrefetchProvider>);
  expect(fetched).toEqual([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  vi.useRealTimers();
  await settled();
  expect([...fetched].sort()).toEqual(expected);
  await leave();
});

it("with the editor, while a document is being created: its page is the next one, whatever the screen", async () => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  const { NewNoteStarter } = await import("@/components/knowledge/new-note-starter");
  const leave = await shown(<NewNoteStarter workspaceId="ws" userId="me" folderId={null} seedTitle={null} composeHref="/new?compose=" />);
  await settled();
  expect([...fetched].sort()).toEqual(["editable-document", "editor/rendered-editor", "owner-review-panel"]);
  await leave();
});
