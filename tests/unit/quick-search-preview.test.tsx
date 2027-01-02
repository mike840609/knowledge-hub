// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⌘K on a wide window, laid out like a reading site's search: the results with their matched passage on the
 * left, the active result's document previewed on the right. Narrow windows keep the single list.
 */
const navigation = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));
const onRender = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
  usePathname: () => "/w/ws-1/home",
}));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({
    access: { workspace: { type: "PERSONAL" }, actions: { canSearch: true } },
    confirmed: true,
  }),
}));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({
  documentShortcutKey: (sourceId: string, documentId: string) => `${sourceId}:${documentId}`,
  useDocumentShortcuts: () => ({ shortcuts: { recent: [], favorites: [] }, update: () => {}, ready: true }),
}));
vi.mock("@/components/actions/action-registry", async importOriginal => ({
  ...await importOriginal<typeof import("@/components/actions/action-registry")>(),
  actionsFor: () => [],
  matchActions: () => [],
  actionGroupLabels: {},
}));
vi.mock("@/components/actions/action-menu", () => ({ useActionRunner: () => () => {} }));
// The reader's own rendering is tested elsewhere; here it is the document's text and one link of each kind
// the reader writes: an in-page anchor, an external link (a new tab) and a document link.
vi.mock("@/components/knowledge/markdown-renderer", () => ({
  MarkdownRenderer: ({ markdown }: { markdown: string }) => {
    onRender(markdown);
    return (
      <article>
        <p>{markdown}</p>
        <h2 id="part">Part</h2>
        <a href="#part">anchor</a>
        <a href="https://example.com/" target="_blank" rel="noreferrer">external</a>
        <a href={"/w/ws-1/knowledge/src-1/other"}>document</a>
      </article>
    );
  },
}));

import { QuickSearch } from "@/components/search/quick-search";
import { SearchPreview, termRanges } from "@/components/search/search-preview";

const hits = [
  { documentId: "doc-a", sourceId: "src-1", title: "Alpha", sourceName: "Notes", snippet: "the deploy runbook" },
  { documentId: "doc-b", sourceId: "src-1", title: "Beta", sourceName: "Notes", snippet: "deploy on Friday" },
];
const markdown: Record<string, string> = { "doc-a": "Alpha body about Deploy", "doc-b": "Beta body" };

let root: Root;
let container: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;
let failPeek = false;
// A query whose answer never arrives: the palette is left waiting on it.
let heldQuery: string | null = null;

function stubWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.push.mockClear();
  navigation.prefetch.mockClear();
  onRender.mockClear();
  failPeek = false;
  heldQuery = null;
  fetchMock = vi.fn(async (url: string) => {
    const peek = /\/api\/documents\/([^/]+)\/peek/.exec(url);
    if (peek) {
      if (failPeek) return { ok: false, json: async () => ({}) };
      return { ok: true, json: async () => ({ title: peek[1], markdown: markdown[peek[1]] }) };
    }
    if (new URL(url, "http://localhost").searchParams.get("q") === heldQuery) return new Promise(() => {});
    return { ok: true, json: async () => ({ hits, tooLong: false, timedOut: false }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const peeks = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/peek"));
const preview = () => document.querySelector('[aria-label="Document preview"]');

async function search(q: string) {
  if (!document.querySelector('input[role="combobox"]')) {
    await act(async () => root.render(<QuickSearch workspaceId="ws-1" />));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
    });
  }
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, q);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(250);
  return input;
}

it("lists each result with its matched passage, and previews the first one on a wide window", async () => {
  // Keep the neighbouring row cold until the idle callback runs.
  vi.stubGlobal("requestIdleCallback", () => 1);
  vi.stubGlobal("cancelIdleCallback", () => {});
  stubWidth(true);
  await search("deploy");
  const rows = [...document.querySelectorAll('[role="option"]')].map((el) => el.textContent);
  expect(rows[0]).toContain("Alpha");
  expect(rows[0]).toContain("the deploy runbook");
  expect(peeks()).toEqual(["/api/documents/doc-a/peek?preview"]);
  expect(preview()?.textContent).toContain("Alpha body about Deploy");
});

it("previews hovered hits promptly without prefetching navigation routes", async () => {
  stubWidth(true);
  await search("deploy");
  const second = document.querySelectorAll('[role="option"]')[1];
  vi.useFakeTimers();
  try {
    await act(async () => {
      second.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY: 200 }));
    });
    await act(async () => vi.advanceTimersByTimeAsync(40));
    expect(preview()?.textContent).toContain("Beta body");
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(navigation.prefetch).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("previews whichever result the arrow keys move to", async () => {
  stubWidth(true);
  const input = await search("deploy");
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  await wait(200);
  expect(preview()?.textContent).toContain("Beta body");
});

it("keeps the single list on a narrow window and fetches no preview", async () => {
  stubWidth(false);
  await search("deploy");
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(2);
  // The narrow list keeps its rows as they were: the passage on the source's line.
  expect(document.querySelector('[role="option"]')?.textContent).toContain("Notes · the deploy runbook");
  expect(preview()).toBeNull();
  expect(peeks()).toEqual([]);
});

it("says so when a document cannot be previewed", async () => {
  stubWidth(true);
  failPeek = true;
  await search("deploy");
  expect(preview()?.textContent).toContain("cannot be previewed");
});

const click = async (label: string) => {
  const link = [...preview()!.querySelectorAll("a")].find((a) => a.textContent === label)!;
  let prevented = false;
  await act(async () => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    prevented = event.defaultPrevented;
  });
  await wait(50);
  return prevented;
};
const paletteOpen = () => document.querySelector('input[role="combobox"]') !== null;

it("closes the palette when a document link in the preview is followed", async () => {
  stubWidth(true);
  await search("deploy");
  await click("document");
  expect(paletteOpen()).toBe(false);
});

it("keeps the palette open for an in-page anchor, which scrolls the preview to its heading instead of the page", async () => {
  stubWidth(true);
  const scrolled: Element[] = [];
  // jsdom lays nothing out and has no scrollIntoView; record which element is asked to come into view.
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
  try {
    await search("deploy");
    expect(await click("anchor")).toBe(true);
    expect(paletteOpen()).toBe(true);
    expect(scrolled.at(-1)?.id).toBe("part");
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

it("keeps the previewed document, and each row's passage, while the next answer is awaited", async () => {
  stubWidth(true);
  await search("deploy");
  onRender.mockClear();
  const scan = vi.spyOn(document, "createTreeWalker");
  heldQuery = "deploys";
  await search("deploys");
  expect(onRender).not.toHaveBeenCalled();
  expect(scan.mock.calls.some(([root]) => root === preview())).toBe(false);
  expect(preview()?.textContent).toContain("Alpha body about Deploy");
  expect(document.querySelectorAll("[data-stale-results] [data-stale-snippet]")).toHaveLength(2);
});

it("keeps the palette open for an external link, which opens in a new tab", async () => {
  stubWidth(true);
  await search("deploy");
  await click("external");
  expect(paletteOpen()).toBe(true);
});

it("stays split on a wide window when a query finds no documents", async () => {
  stubWidth(true);
  fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ hits: [], tooLong: false, timedOut: false }) }));
  await search("zz");
  expect(preview()?.textContent).toContain("Select a document to preview");
});

it("finds every term in the rendered text, ignoring case, and nothing without terms", () => {
  const root = document.createElement("div");
  root.innerHTML = "<p>Deploy the <b>deploy</b> job</p><p>no match</p>";
  expect(termRanges(root, ["deploy"]).map((range) => range.toString())).toEqual(["Deploy", "deploy"]);
  expect(termRanges(root, [])).toEqual([]);
});

it("matches a whole term across syntax tokens and inline formatting, without crossing block or hidden boundaries", () => {
  const root = document.createElement("div");
  root.innerHTML = '<pre><code><span>console</span>.<span>log</span>(1); console.log(2)</code></pre>'
    + '<p>中文<strong>測試</strong>中文測試</p><p>中文</p><p>測試</p>'
    + '<p>中文<br>測試</p><p>中文<span aria-hidden="true">skip</span>測試</p>'
    + '<table><tbody><tr><td>中文</td><td>測試</td></tr></tbody></table>';
  const found = termRanges(root, ["console.log", "中文測試"]);
  expect(found.map(r => r.toString())).toEqual(["console.log", "console.log", "中文測試", "中文測試"]);
});

it("keeps the loaded preview marked without CSS highlights and restores the original text when changing queries", async () => {
  vi.stubGlobal("CSS", {});
  stubWidth(true);
  await search("deploy");
  const marked = () => [...preview()!.querySelectorAll("[data-preview-title] mark, p mark")].map(mark => mark.textContent);
  expect(marked()).toEqual(["Deploy"]);
  await search("a");
  expect(marked()).toEqual(["a", "A", "a", "a"]);
  expect(preview()?.querySelector("p")?.textContent).toBe("Alpha body about Deploy");
  await search("body");
  expect(marked()).toEqual(["body"]);
  expect(preview()?.querySelector("h2")?.textContent).toBe("doc-a");
});

it("keeps one navigation target across highlighted tokens without changing links or source offsets", async () => {
  const { previewHighlights } = await import("@/components/search/preview-highlights");
  vi.stubGlobal("CSS", {});
  const root = document.createElement("div");
  root.innerHTML = '<p>Run <a href="#part"><b>console</b>.log</a> and console.log</p>';
  const original = root.innerHTML;
  const ranges = termRanges(root, ["console.log"]);
  const paint = previewHighlights(root, ranges);
  expect(ranges.map(r => r.toString())).toEqual(["console.log", "console.log"]);
  expect(paint.sources[1].startContainer.textContent).toBe(" and console.log");
  expect(paint.sources[1].startOffset).toBe(5);
  paint.select(0);
  expect(root.querySelectorAll('a[href="#part"] mark[data-current]')).toHaveLength(2);
  paint.select(1);
  expect(root.querySelectorAll("mark[data-current]")).toHaveLength(1);
  expect(root.querySelector("mark[data-current]")?.textContent).toBe("console.log");
  paint.clear();
  expect(root.innerHTML).toBe(original);
  expect(root.querySelector("b")!.firstChild).toBe(paint.sources[0].startContainer);
});

it("leaves out text a reader does not see, and text whose lower case changes its length", () => {
  const root = document.createElement("div");
  root.innerHTML = '<p><span class="sr-only">deploy</span><span aria-hidden="true">deploy</span></p>'
    + "<details><summary>deploy</summary><p>deploy</p></details><p>İİ deploy</p><p>last deploy</p>";
  const found = termRanges(root, ["deploy"]).map((range) => range.startContainer.parentElement?.textContent);
  expect(found).toEqual(["deploy", "last deploy"]);
});

describe("SearchPreview", () => {
  it("clears its marks when the document goes away", async () => {
    await show("doc-a");
    await wait(200);
    const mark = preview()?.querySelector("mark[data-current]");
    expect(mark?.textContent).toBe("Deploy");
    await show(null);
    expect(mark?.isConnected).toBe(false);
    expect(preview()?.querySelector("mark")).toBeNull();
  });
  const show = (documentId: string | null) =>
    act(async () => root.render(<SearchPreview documentId={documentId} terms={["deploy"]} onLeave={() => {}} />));

  it("marks the terms on every visit to a document, cached or not, and fetches it once", async () => {
    // An exposed CSS Highlight registry does not guarantee visible paint.
    vi.stubGlobal("Highlight", class {});
    vi.stubGlobal("CSS", { highlights: { set() {}, delete() {} } });
    for (const id of ["doc-a", null, "doc-a", null, "doc-a"]) {
      await show(id);
      await wait(200);
      const marked = [...preview()!.querySelectorAll("mark")].map(mark => mark.textContent);
      expect(marked).toEqual(id ? ["Deploy"] : []);
    }
    expect(peeks()).toEqual(["/api/documents/doc-a/peek?preview"]);
  });

  it("never shows the previous document under a new selection", async () => {
    await show("doc-a");
    await wait(200);
    expect(preview()?.textContent).toContain("Alpha body");
    await show("doc-b");
    expect(preview()?.textContent).not.toContain("Alpha body");
    await wait(200);
    expect(preview()?.textContent).toContain("Beta body");
  });

  it("skips rows crossed by a quick pointer sweep", async () => {
    vi.useFakeTimers();
    try {
      const hover = (documentId: string) =>
        act(async () => root.render(<SearchPreview hovered documentId={documentId} terms={[]} onLeave={() => {}} />));
      await hover("doc-a");
      await act(async () => vi.advanceTimersByTimeAsync(10));
      await hover("doc-b");
      await act(async () => vi.advanceTimersByTimeAsync(40));
      expect(peeks()).toEqual(["/api/documents/doc-b/peek?preview"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fetches only the row that is stopped on", async () => {
    await show("doc-a");
    await show("doc-b");
    await wait(200);
    expect(peeks()).toEqual(["/api/documents/doc-b/peek?preview"]);
  });
});

it("goes straight to Markdown for a fast first result without flashing a differently laid out snippet", async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ok: true, json: async () => ({ title: "Alpha", markdown: "Deploy now" }) });
  }));
  try {
    await act(async () => root.render(<SearchPreview documentId={null} terms={[]} onLeave={() => {}} />));
    expect(preview()?.textContent).toContain("Select a document to preview");
    const summary = { documentId: "doc-a", title: "Alpha", snippet: "short deploy snippet" };
    await act(async () => root.render(<SearchPreview immediate documentId="doc-a" summary={summary} terms={["deploy"]} onLeave={() => {}} />));
    expect(peeks()).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(preview()?.textContent).toContain("Select a document to preview");
    expect(preview()?.textContent).not.toContain("short deploy snippet");
    await act(async () => finish());
    expect(preview()?.textContent).toContain("Deploy now");
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(preview()?.textContent).not.toContain("short deploy snippet");
    expect(preview()?.querySelector("mark")?.textContent).toBe("Deploy");
  } finally {
    vi.useRealTimers();
  }
});

it("cancels a pending snippet when the pointer moves to a different result", async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(() => new Promise(() => {}));
  const hover = (id: string) => act(async () => root.render(
    <SearchPreview hovered documentId={id} summary={{ documentId: id, title: id, snippet: "passage " + id }} terms={[]} onLeave={() => {}} />,
  ));
  try {
    await hover("doc-a");
    await act(async () => vi.advanceTimersByTimeAsync(90));
    await hover("doc-b");
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(preview()?.textContent).not.toContain("doc-a");
    expect(preview()?.textContent).not.toContain("passage");
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(preview()?.textContent).toContain("passage doc-b");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the hovered result highlighted when its Markdown replaces the loading snippet", async () => {
  // Keep the neighbouring row cold until the idle callback runs.
  vi.stubGlobal("requestIdleCallback", () => 1);
  vi.stubGlobal("cancelIdleCallback", () => {});
  stubWidth(true);
  await search("deploy");
  const next = document.querySelectorAll('[role="option"]')[1];
  let finish!: () => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ok: true, json: async () => ({ title: "Beta", markdown: "Beta body with Deploy instructions" }) });
  }));
  vi.useFakeTimers();
  try {
    const before = peeks().length;
    await act(async () => { next.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY: 200 })); });
    expect(peeks()).toHaveLength(before);
    expect(preview()?.querySelector("h2")?.textContent).toBe("Beta");
    expect(preview()?.textContent).not.toContain("deploy on Friday");
    await act(async () => vi.advanceTimersByTimeAsync(150));
    expect(preview()?.querySelector("mark")?.textContent).toBe("deploy");
    expect(preview()?.textContent).toContain("deploy on Friday");
    expect(preview()?.textContent).not.toContain("Alpha");
    await act(async () => finish());
    expect(preview()?.textContent).toContain("Beta body");
    expect(preview()?.textContent).not.toContain("deploy on Friday");
    expect(preview()?.querySelector("mark")?.textContent).toBe("Deploy");
  } finally {
    vi.useRealTimers();
  }
});

it("starts the first result immediately and warms only one neighbour while idle", async () => {
  vi.useFakeTimers();
  try {
    const render = (id: string, next?: string) => act(async () => root.render(
      <SearchPreview immediate documentId={id} adjacentId={next} terms={[]} onLeave={() => {}} />,
    ));
    await render("doc-a", "doc-b");
    expect(peeks()).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(peeks()).toHaveLength(2);
    await render("doc-b");
    expect(preview()?.textContent).toContain("Beta body");
    expect(peeks()).toHaveLength(2);
    await act(async () => { window.dispatchEvent(new Event("kh:workspace-mutation")); });
    expect(peeks()).toHaveLength(3);
  } finally {
    vi.useRealTimers();
  }
});

async function press(target: Element, key: string, options: KeyboardEventInit = {}) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
  });
}

it("scrolls the active result and transfers keyboard focus to and from the preview", async () => {
  stubWidth(true);
  const input = await search("deploy");
  const second = document.getElementById("quick-row-1")!;
  second.scrollIntoView = vi.fn();
  await press(input, "ArrowDown");
  expect(second.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  await press(input, "Tab");
  expect(document.activeElement).toBe(preview());
  await press(preview()!, "Tab", { shiftKey: true });
  expect(document.activeElement).toBe(input);
});

it("keeps the keyboard selection when scrolling dispatches a stationary mousemove", async () => {
  stubWidth(true);
  const input = await search("deploy");
  const first = document.querySelector("#quick-row-0")!;
  const move = (clientY: number) => act(() => {
    first.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY }));
  });
  move(200);
  await press(input, "ArrowDown");
  move(200);
  expect(input.getAttribute("aria-activedescendant")).toBe("quick-row-1");

  move(201);
  expect(input.getAttribute("aria-activedescendant")).toBe("quick-row-0");
});

it("opens a clean URL in a new tab or hands the result to the workspace peek host", async () => {
  stubWidth(true);
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const peek = vi.fn();
  window.addEventListener("kh:request-peek", peek, { once: true });
  const input = await search("deploy");
  await press(input, "Enter", { ctrlKey: true });
  await press(input, "Enter", { metaKey: true });
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/doc-a", "_blank", "noopener,noreferrer");
  expect(paletteOpen()).toBe(true);
  await press(input, "ArrowDown");
  await press(input, "Enter", { altKey: true });
  expect(peek.mock.calls[0][0].detail).toMatchObject({ sourceId: "src-1", documentId: "doc-b" });
  expect(navigation.push).not.toHaveBeenCalled();
});

it("ignores modified Enter during composition or while the previous results are stale", async () => {
  stubWidth(true);
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const input = await search("deploy");
  await press(input, "Enter", { metaKey: true, isComposing: true });
  heldQuery = "move";
  await search("move");
  await press(input, "Enter", { ctrlKey: true });
  expect(open).not.toHaveBeenCalled();
  expect(navigation.push).not.toHaveBeenCalled();
});

it("hands off the chosen occurrence without putting the search in the URL", async () => {
  stubWidth(true);
  const original = markdown["doc-a"];
  markdown["doc-a"] = "Deploy twice. Deploy tomorrow.";
  try {
    const { takeMatch } = await import("@/components/search/search-arrival");
    const input = await search("deploy");
    const advance = () => (document.querySelector<HTMLButtonElement>('[aria-label="Next match"]'))!.click();
    act(advance);
    expect(document.body.textContent).toContain("2 of 2");
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Previous match"]')!.click());
    expect(document.body.textContent).toContain("1 of 2");
    act(advance);
    await press(input, "Enter");
    expect(navigation.push).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/doc-a");
    expect(takeMatch("doc-a")).toMatchObject({ terms: ["deploy"], hit: { text: markdown["doc-a"], offset: 14 } });
  } finally { markdown["doc-a"] = original; }
});

it("steps between nonadjacent preview sections without mounting the intervening content", async () => {
  const { PreviewWindow } = await import("@/components/search/preview-window");
  const pane = { current: container };
  const toolbar = document.createElement("div");
  const matchControls = { current: toolbar };
  const preview = { markdown: "Deploy A\n\nSkipped\n\nDeploy B", title: "Notes", offsets: [0, 10, 19] };
  const renderer = ({ markdown }: { markdown: string }) => <p>{markdown}</p>;
  await act(async () => root.render(<PreviewWindow preview={preview} terms={["deploy"]} pane={pane} Renderer={renderer} matchControls={matchControls} />));
  expect(container.textContent).toContain("Deploy A");
  act(() => toolbar.querySelector<HTMLButtonElement>('[aria-label="Next match"]')!.click());
  expect(container.textContent).toContain("Deploy B");
  expect(container.textContent).not.toContain("Skipped");
  act(() => toolbar.querySelector<HTMLButtonElement>('[aria-label="Previous match"]')!.click());
  expect(container.textContent).toContain("Deploy A");
});
