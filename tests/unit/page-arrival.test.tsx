// @vitest-environment jsdom
import { startTransition, Suspense, use, type ReactNode } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * React ends a loading screen with a timer: one it has shown stays for 300 ms, however soon the page arrives. Here no
 * such timer runs out unless a test says so, so whatever appears did not wait for it.
 */
const holds = vi.hoisted(() => {
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const waiting = new Map<unknown, () => void>();
  globalThis.setTimeout = ((run: () => void, wait = 0) => {
    if (wait <= 100) return real.set(run, wait);
    const id = {};
    waiting.set(id, run);
    return id;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: Parameters<typeof clearTimeout>[0]) => { if (!waiting.delete(id)) real.clear(id); }) as typeof clearTimeout;
  const end = () => {
    const runs = [...waiting.values()];
    waiting.clear();
    for (const run of runs) run();
  };
  return { waiting, end, restore: () => { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; } };
});

import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToReadableStream } from "react-dom/server";
import { KnowledgeLayout } from "@/components/knowledge/knowledge-layout";
import { PageArrival } from "@/components/shell/page-arrival";

vi.mock("next/navigation", () => ({ usePathname: () => "/w/workspace/knowledge/source/document" }));

/** What stands for a page the server is still working on. */
function answer() {
  let arrive!: (page: ReactNode) => void;
  const promise = new Promise<ReactNode>(resolve => { arrive = resolve; });
  const Answer = () => use(promise);
  return { page: <Answer />, arrive };
}

const later = () => new Promise<void>(resolve => { setTimeout(resolve, 30); });
const shows = (text: string) => vi.waitFor(() => expect(host.textContent).toBe(text));

/** The router's own loading screen around a page, and the page put in its place as the router does it: in a transition. */
const Route = ({ children }: { children: ReactNode }) => <Suspense fallback={<p>Loading the route</p>}>{children}</Suspense>;
const navigate = (page: ReactNode) => startTransition(() => root.render(<Route>{page}</Route>));

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  root.unmount();
  await later();
  host.remove();
  holds.waiting.clear();
});
afterAll(() => holds.restore());

it("is needed because React keeps a loading screen it has shown, though the page is here", async () => {
  const { page, arrive } = answer();
  navigate(page);
  await shows("Loading the route");
  arrive(<h1>The page</h1>);
  await later();
  expect(host.textContent).toBe("Loading the route");
  holds.end();
  await shows("The page");
});

it("shows the page in place of its loading screen as soon as it is here", async () => {
  const { page, arrive } = answer();
  navigate(<PageArrival loading={<p>Loading the page</p>}>{page}</PageArrival>);
  await shows("Loading the page");
  arrive(<h1>The page</h1>);
  await shows("The page");
});

it("does so too when the router's own loading screen was there before it", async () => {
  root.render(<Route>{answer().page}</Route>);
  await shows("Loading the route");
  const { page, arrive } = answer();
  navigate(<PageArrival loading={<p>Loading the page</p>}>{page}</PageArrival>);
  await shows("Loading the page");
  arrive(<h1>The page</h1>);
  await shows("The page");
});

it("draws no loading screen for a page that is already here, as on the way back to it", async () => {
  const drawn = vi.fn(() => <p>Loading the page</p>);
  const Loading = drawn as unknown as () => ReactNode;
  navigate(<PageArrival loading={<Loading />}><h1>The page</h1></PageArrival>);
  await shows("The page");
  await later();
  expect(drawn).not.toHaveBeenCalled();
});

it("keeps the page it has while the next answer for it is on its way", async () => {
  const first = answer();
  navigate(<PageArrival loading={<p>Loading the page</p>}>{first.page}</PageArrival>);
  await shows("Loading the page");
  first.arrive(<h1>The page</h1>);
  await shows("The page");
  const next = answer();
  navigate(<PageArrival loading={<p>Loading the page</p>}>{next.page}</PageArrival>);
  await later();
  expect(host.textContent).toBe("The page");
  next.arrive(<h1>The page, refreshed</h1>);
  await shows("The page, refreshed");
});

it("leaves a page alone that React has shown by itself, when its own turn comes only later", async () => {
  // Another change to the screen that is still under way holds back every transition after it.
  let finish!: () => void;
  startTransition(async () => { await new Promise<void>(resolve => { finish = resolve; }); });
  const { page, arrive } = answer();
  root.render(<Route><PageArrival loading={<p>Loading the page</p>}>{page}</PageArrival></Route>);
  await shows("Loading the page");
  arrive(<input aria-label="Title" defaultValue="" />);
  await later();
  holds.end();
  const field = await vi.waitFor(() => host.querySelector("input") ?? Promise.reject(new Error("not here yet")));
  field.value = "Typed meanwhile";
  finish();
  await later();
  expect(host.querySelector("input")).toBe(field);
});

it("ends the loading screen of a source's pane the same way, drawn while the scripts of its page are on their way", async () => {
  const { page, arrive } = answer();
  navigate(<KnowledgeLayout>{page}</KnowledgeLayout>);
  await shows("Loading document");
  arrive(<h1>The page</h1>);
  await shows("The page");
});

it("adds nothing to the server's HTML, which it takes over as it stands", async () => {
  const { page, arrive } = answer();
  const tree = <PageArrival loading={<p>Loading the page</p>}>{page}</PageArrival>;
  const html = renderToReadableStream(tree).then(stream => new Response(stream).text());
  arrive(<h1>The page</h1>);
  expect(await html).toBe("<h1>The page</h1>");

  const server = document.createElement("div");
  server.innerHTML = await html;
  const heading = server.querySelector("h1");
  const refused = vi.fn();
  const hydrated = hydrateRoot(server, tree, { onRecoverableError: refused });
  await later();
  expect(refused).not.toHaveBeenCalled();
  expect(server.querySelector("h1")).toBe(heading);
  expect(server.innerHTML).toBe("<h1>The page</h1>");
  hydrated.unmount();
});
