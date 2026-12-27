// @vitest-environment jsdom
import { act, startTransition, use, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NavigationProgress } from "@/components/shell/navigation-progress";
import { onRouterTransitionStart } from "@/instrumentation-client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Navigates as the router does: it announces the start, then sets the page to a promise in the same transition. */
let navigate: (page: Promise<string>) => void;
function Router() {
  const [page, setPage] = useState<Promise<string> | string>("Home");
  navigate = (next) => startTransition(() => {
    onRouterTransitionStart("/sources", "push");
    setPage(next);
  });
  return <main>{typeof page === "string" ? page : use(page)}</main>;
}

function answer() {
  let arrive!: (page: string) => void;
  const page = new Promise<string>((resolve) => { arrive = resolve; });
  return { page, arrive };
}

let host: HTMLElement;
let unmount: () => Promise<void>;
const line = () => host.querySelector("[data-navigation-late]");
const spoken = () => host.querySelector("[aria-live=polite]")!.textContent;
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });

beforeEach(async () => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<><Router /><NavigationProgress /></>));
  unmount = async () => { await act(async () => root.unmount()); host.remove(); };
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

it("says nothing about a navigation that is answered in time", async () => {
  const next = answer();
  await act(async () => navigate(next.page));
  await wait(299);
  expect(line()).toBeNull();
  expect(spoken()).toBe("");
  await act(async () => next.arrive("Sources"));
  await wait(1000);
  expect(host.querySelector("main")!.textContent).toBe("Sources");
  expect(line()).toBeNull();
});

it("says that a slow page is on its way, and stops when it is here", async () => {
  const next = answer();
  await act(async () => navigate(next.page));
  await wait(300);
  expect(host.querySelector("main")!.textContent).toBe("Home");
  expect(line()).not.toBeNull();
  expect(spoken()).toBe("Loading page…");
  await act(async () => next.arrive("Sources"));
  expect(host.querySelector("main")!.textContent).toBe("Sources");
  expect(line()).toBeNull();
  expect(spoken()).toBe("");
});

it("goes on for a second click until that page is here, and starts afresh for the next one", async () => {
  const first = answer(), second = answer(), third = answer();
  await act(async () => navigate(first.page));
  await wait(400);
  await act(async () => navigate(second.page));
  expect(line()).not.toBeNull();
  await act(async () => second.arrive("Shares"));
  expect(host.querySelector("main")!.textContent).toBe("Shares");
  expect(line()).toBeNull();
  await act(async () => navigate(third.page));
  await wait(299);
  expect(line()).toBeNull();
  await wait(1);
  expect(line()).not.toBeNull();
});

it("leaves the page's one status to the toasts", () => {
  expect(host.querySelector("[role=status]")).toBeNull();
});
