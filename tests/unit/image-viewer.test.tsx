// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { PreviewWindow } from "@/components/search/preview-window";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
const scrolled: Element[] = [];
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = function () { scrolled.push(this); };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  scrolled.length = 0;
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const render = (node: ReactNode) => act(async () => root.render(node));
const click = (element: Element) => act(async () => { (element as HTMLElement).focus(); (element as HTMLElement).click(); });
const press = (key: string, target: Element = document.activeElement ?? document.body, more: KeyboardEventInit = {}) =>
  act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })); });
const settle = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const fire = (element: Element, type: string) => act(async () => { element.dispatchEvent(new Event(type)); });

const enlarge = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="Enlarge image: ${name}"]`)!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string) => [...dialog()!.querySelectorAll("button")].find(found => (found.getAttribute("aria-label") ?? found.textContent) === name) ?? null;
const region = () => dialog()!.querySelector<HTMLElement>('[role="region"]')!;
/** The picture on screen; its neighbours wait outside the stage, hidden. */
const shown = () => region().querySelector<HTMLImageElement>(":scope > :not([aria-hidden]) img");
const addresses = () => [...region().querySelectorAll("img")].map(image => image.getAttribute("src"));
const count = () => dialog()!.querySelector('[aria-live="polite"]')?.textContent ?? null;
const zoom = () => dialog()!.querySelector('[aria-label="Reset zoom"]')!.textContent;

const article = [
  "![One](/a/1.png \"First\")",
  "![Two](/a/2.png)\n![Three](/a/3.png)\n<!-- kh-image-row -->",
  "[![Linked](/a/linked.png)](/w/somewhere)",
  "![Blocked](https://elsewhere.test/x.png)",
  "- a step\n\n  ![Four](/a/4.png)",
  "<details>\n<summary>Closed</summary>\n\n![Hidden](/a/hidden.png)\n\n</details>",
  "<details open>\n<summary>Open</summary>\n\n![Five](/a/5.png)\n\n</details>",
].join("\n\n");

describe("the pictures of an article", () => {
  it("stay open, and get the focus back, when the page around the document draws itself again", async () => {
    // A peek does so as soon as its title scrolls out of view, and a page that is read again sends all of these anew.
    const page = () => <MarkdownRenderer markdown={article} links={{}} sharedImages={{ token: "Token" }} imageSizes={{}} />;
    await render(page());
    const two = enlarge("Two");
    await click(two);
    await render(page());
    expect(count()).toBe("2 of 5: Two");
    await press("ArrowRight");
    expect(count()).toBe("3 of 5: Three");
    await press("Escape");
    await settle(50);
    await render(page());
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Enlarge image: Three");
    expect(enlarge("Two")).toBe(two);
  });

  it("are the ones that open, in reading order, and say which one is shown", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("Two"));
    expect(dialog()!.querySelector("h2")!.textContent).toBe("Two");
    expect(count()).toBe("2 of 5: Two");
    expect(shown()!.getAttribute("src")).toBe("/a/2.png");
    const seen = [];
    for (let i = 0; i < 4; i++) { await press("ArrowRight", dialog()!); seen.push(count()); }
    expect(seen).toEqual(["3 of 5: Three", "4 of 5: Four", "5 of 5: Five", "5 of 5: Five"]);
    expect(dialog()!.querySelector("a")!.getAttribute("href")).toBe("/a/5.png");
    await press("ArrowLeft", dialog()!);
    expect(shown()!.alt).toBe("Four");
  });

  it("carry their title and never a second address", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    expect(shown()!.title).toBe("First");
    expect(shown()!.hasAttribute("srcset")).toBe(false);
  });

  it("are only this article's where a page shows two", async () => {
    await render(<>
      <MarkdownRenderer markdown={"![A](/a/a.png)\n\n![B](/a/b.png)"} />
      <MarkdownRenderer markdown={"![C](/a/c.png)\n\n![D](/a/d.png)\n\n![E](/a/e.png)"} />
    </>);
    await click(enlarge("C"));
    expect(count()).toBe("1 of 3: C");
    await press("ArrowLeft", dialog()!);
    expect(count()).toBe("1 of 3: C");
  });

  it("count a search preview's loaded parts together", async () => {
    const markdown = "![A](/a/a.png)\n\n![B](/a/b.png)\n\n![C](/a/c.png)";
    const pane = { current: container };
    const offsets = [0, markdown.indexOf("![B]"), markdown.indexOf("![C]")];
    await render(<PreviewWindow preview={{ markdown, title: "Note", offsets }} terms={[]} pane={pane} Renderer={MarkdownRenderer} />);
    await click(container.querySelector('[aria-label="Load more paragraphs"]')!);
    await click(enlarge("B"));
    expect(count()).toBe("2 of 2: B");
  });

  it("have no steps or count when there is one", async () => {
    await render(<MarkdownRenderer markdown="![Only](/a/1.png)" />);
    await click(enlarge("Only"));
    expect(button("Next")).toBeNull();
    expect(dialog()!.textContent).not.toContain("1 of 1");
  });
});

describe("stepping", () => {
  it("by the buttons stops at the ends and leaves the focus where it is", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("Four"));
    const next = button("Next")!;
    expect(next.getAttribute("aria-disabled")).not.toBe("true");
    await click(next);
    expect(count()).toBe("5 of 5: Five");
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(next);
    await click(next);
    expect(count()).toBe("5 of 5: Five");
    // The keys still work from there.
    await press("ArrowLeft");
    expect(count()).toBe("4 of 5: Four");
    await click(button("Previous")!);
    expect(count()).toBe("3 of 5: Three");
  });

  it("starts over with the whole picture, and leaves the browser's own keys alone", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    await click(button("Zoom in")!);
    expect(zoom()).toBe("150%");
    await press("ArrowRight", dialog()!, { altKey: true });
    expect(count()).toBe("1 of 5: One");
    await press("ArrowRight", dialog()!);
    expect([count(), zoom()]).toEqual(["2 of 5: Two", "100%"]);
  });

  it("moves a zoomed picture instead while the picture itself has the focus", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    region().focus();
    await press("ArrowRight");
    expect(count()).toBe("2 of 5: Two");
    await click(button("Zoom in")!);
    region().focus();
    await press("ArrowRight");
    expect(count()).toBe("2 of 5: Two");
  });

  it("keeps a finger's movement from the browser, which would lose the next tap on a button as the end of a fling", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    const moved = new Event("touchmove", { bubbles: true, cancelable: true });
    region().dispatchEvent(moved);
    expect(moved.defaultPrevented).toBe(true);
  });
});

describe("what it loads", () => {
  it("is the picture on screen, then its neighbours and nothing else", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("Two"));
    expect(addresses()).toEqual(["/a/2.png"]);
    await fire(shown()!, "load");
    expect(addresses()).toEqual(["/a/1.png", "/a/2.png", "/a/3.png"]);
    await press("ArrowRight", dialog()!);
    // Four waits until Three, now on screen, has loaded.
    expect(addresses()).toEqual(["/a/2.png", "/a/3.png"]);
    await fire(shown()!, "load");
    expect(addresses()).toEqual(["/a/2.png", "/a/3.png", "/a/4.png"]);
  });

  it("says when a picture cannot be shown, and steps on", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("Two"));
    await fire(shown()!, "error");
    expect(region().querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Image unavailable: Two");
    expect(button("Zoom in")!.getAttribute("aria-disabled")).toBe("true");
    await press("ArrowRight", dialog()!);
    expect(shown()!.getAttribute("src")).toBe("/a/3.png");
    expect(button("Zoom in")!.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("shows that a picture is on its way once it takes long", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("Two"));
    expect(region().querySelector(".animate-pulse")).toBeNull();
    await settle(350);
    expect(region().querySelector(".animate-pulse")).not.toBeNull();
    expect(region().getAttribute("aria-busy")).toBe("true");
    await fire(shown()!, "load");
    expect(region().querySelector(".animate-pulse")).toBeNull();
    expect(region().hasAttribute("aria-busy")).toBe(false);
  });
});

describe("closing", () => {
  it("returns the focus to the picture last shown and brings it into view", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    await press("ArrowRight", dialog()!);
    await press("ArrowRight", dialog()!);
    await press("Escape", dialog()!);
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(enlarge("Three"));
    expect(scrolled).toEqual([enlarge("Three")]);
  });

  it("returns to the picture it was opened from when that one is gone", async () => {
    await render(<MarkdownRenderer markdown={article} />);
    await click(enlarge("One"));
    await press("ArrowRight", dialog()!);
    await fire(enlarge("Two").querySelector("img")!, "error");
    await press("Escape", dialog()!);
    await settle();
    expect(document.activeElement).toBe(enlarge("One"));
  });
});
