// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useActiveHeading } from "@/components/knowledge/use-active-heading";

let app: Root;
let pane: HTMLElement;
let active: string | null;
let frame: FrameRequestCallback | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frame = callback;
    return 1;
  });
  pane = document.createElement("div");
  document.body.append(pane);
  app = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => app.unmount());
  document.body.replaceChildren();
  frame = undefined;
  vi.unstubAllGlobals();
});

function mount(slugs: string[], scope: "window" | { current: HTMLElement } = { current: pane }) {
  function Probe() {
    active = useActiveHeading([...slugs], scope);
    return null;
  }
  act(() => app.render(<Probe />));
}

async function flushFrame() {
  await Promise.resolve(); // Deliver mutation records before the next frame.
  const callback = frame;
  frame = undefined;
  act(() => callback!(0));
}

it("resolves a pane once and reads live positions only through the first unreached heading", async () => {
  const slugs = Array.from({ length: 100 }, (_, i) => 'section-' + i);
  pane.innerHTML = '<article><p>Text</p>' + slugs.map((slug) => `<h2 id="${slug}"></h2>`).join("") + '</article>';
  const paragraph = pane.querySelector("p")!;
  const headings = pane.querySelectorAll("h2");
  const second = vi.spyOn(headings[1], "getBoundingClientRect").mockReturnValue(new DOMRect(0, 150));
  const last = vi.spyOn(headings[99], "getBoundingClientRect");
  const batch = vi.spyOn(pane, "querySelectorAll");
  const single = vi.spyOn(pane, "querySelector");
  mount(slugs);
  expect(active).toBe(slugs[0]);
  expect(last).not.toHaveBeenCalled();

  paragraph.firstChild!.nodeValue = "Updated";
  await Promise.resolve();
  second.mockReturnValue(new DOMRect(0, 96));
  pane.dispatchEvent(new Event("scroll"));
  await flushFrame();
  expect(active).toBe(slugs[99]);
  second.mockReturnValue(new DOMRect(0, 97));
  pane.dispatchEvent(new Event("scroll"));
  await flushFrame();
  expect(active).toBe(slugs[0]);
  expect(batch).toHaveBeenCalledTimes(1);
  expect(single).not.toHaveBeenCalled();
});

it("refreshes unchanged slugs on editor handoff, repeated heading edits and id changes", async () => {
  pane.innerHTML = '<article><h2 id="a">A</h2><h2 id="a-1">A</h2></article>';
  mount(["a", "a-1"]);
  expect(active).toBe("a-1");

  pane.innerHTML = '<div class="kh-editor"><h2>A</h2><h2>A</h2></div>';
  const second = pane.querySelectorAll("h2")[1];
  const rect = vi.spyOn(second, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 120));
  await flushFrame();
  expect(active).toBe("a");
  rect.mockReturnValue(new DOMRect());
  pane.dispatchEvent(new Event("scroll"));
  await flushFrame();
  expect(active).toBe("a-1");

  second.firstChild!.nodeValue = "Changed";
  await flushFrame();
  expect(active).toBe("a");
  second.id = "a-1";
  await flushFrame();
  expect(active).toBe("a-1");
});

it("uses the shared reviewed article for window scrolling and stops at a missing slug", async () => {
  pane.innerHTML = '<main class="kh-share-page"><nav id="b"></nav><article data-review-document><h2 id="a"></h2><h2 id="c"></h2></article></main>';
  mount(["a", "b", "c"], "window");
  expect(active).toBe("a");
  pane.querySelector("article")!.insertAdjacentHTML("beforeend", '<h2 id="b"></h2>');
  await flushFrame();
  expect(active).toBe("c");
});

it("follows the Hub's pane on a shared page read there, where the window does not scroll", async () => {
  pane.innerHTML = '<main id="kh-workspace-main"><div class="kh-share-page"><article data-review-document><h2 id="a"></h2><h2 id="b"></h2></article></div></main>';
  const scroller = pane.querySelector("main")!;
  // Under the phone's bar: distances are from the pane's own top.
  vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 48));
  const second = vi.spyOn(pane.querySelector("#b")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 600));
  mount(["a", "b"], "window");
  expect(active).toBe("a");
  second.mockReturnValue(new DOMRect(0, 140));
  scroller.dispatchEvent(new Event("scroll"));
  await flushFrame();
  expect(active).toBe("b");
});

it("does not remeasure the outline for syntax colour spans", async () => {
  pane.innerHTML = '<article><h2 id="a">A</h2><pre><code>const</code></pre></article>';
  mount(["a"]);
  const measure = vi.spyOn(pane, "getBoundingClientRect");
  pane.querySelector("code")!.innerHTML = '<span class="hljs-keyword">const</span>';
  await Promise.resolve();
  expect(frame).toBeUndefined();
  expect(measure).not.toHaveBeenCalled();
});
