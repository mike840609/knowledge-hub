// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { PreviewWindow } from "@/components/search/preview-window";
import { previewSections } from "@/components/search/preview-sections";
import { scrollToFirstShown, termRanges } from "@/components/search/search-ranges";

afterEach(() => vi.unstubAllGlobals());

const table = [
  "| Section | Details |",
  "| :--- | ---: |",
  ...Array.from({ length: 300 }, (_, i) => `| Item-${i} | [link\\|label](https://example.org/${i}) |`),
].join("\r\n");

it("starts at a late row and progressively renders complete tables, preserving links and column alignment", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const markdown = "Introduction\r\n\r\n" + table + "\r\n\r\nFinal note";
  const preview = { title: "Notes", markdown, ...previewSections(markdown) };
  const pane = document.createElement("div");
  const root = createRoot(pane);
  try {
    await act(async () => root.render(<PreviewWindow preview={preview} terms={["item-246"]} pane={{ current: pane }} Renderer={MarkdownRenderer} />));
    expect(pane.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(24);
    expect(pane.textContent).toContain("Item-246");
    expect(pane.textContent).not.toContain("Item-0");
    expect(pane.querySelector('a[href="https://example.org/246"]')?.textContent).toContain("link|label");
    expect(pane.querySelector("th:last-child")?.getAttribute("style")).toContain("right");
    const click = async (prefix: string) => {
      const button = [...pane.querySelectorAll("button")].find(b => b.textContent.startsWith(prefix));
      expect(button).toBeDefined();
      await act(async () => button!.click());
    };
    await click("Load earlier");
    await click("Load more");
    expect(pane.querySelectorAll("table")).toHaveLength(3);
    expect(pane.textContent).toContain("Item-216");
    expect(pane.textContent).toContain("Item-264");
    expect(termRanges(pane, ["Section"])).toHaveLength(0); // Repeated headers are context only.
    expect(termRanges(pane, ["item-246"])).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps a linked or fenced table intact", () => {
  for (const markdown of ["[Jump](#end)\n\n" + table + "\n\n## End", table + "\n\n[id]: https://example.org", "```text\n" + table + "\n```"]) {
    expect(previewSections(markdown)).toEqual({ offsets: [0], tableHeaders: {} });
  }
});

it("keeps diagram source and long code searchable without a diagram mount, syntax spans or a nested fold", () => {
  const markdown = "```mermaid\nflowchart LR\nA --> B\n```\n\n```js\n" + "const value = 12;\n".repeat(110) + "const last = 3;\n```";
  const pane = document.createElement("div");
  pane.innerHTML = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} quickPreview />);
  expect(pane.querySelector("[data-mermaid], .hljs, [data-code-block] [aria-expanded]")).toBeNull();
  expect(pane.querySelector("code.language-mermaid")?.textContent).toContain("A --> B");
  expect(termRanges(pane, ["last"])).toHaveLength(1);
  pane.innerHTML = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
  expect(pane.querySelector("[data-mermaid]")).not.toBeNull();
  expect(pane.querySelector(".hljs")).not.toBeNull();
  expect(pane.querySelector("[data-code-block] [aria-expanded=false]")).not.toBeNull();
});

it("centres an offscreen match in its wide table", () => {
  const pane = document.createElement("div");
  pane.innerHTML = '<div class="kh-markdown-table"><table><tbody><tr><td>Needle</td></tr></tbody></table></div>';
  const table = pane.firstElementChild!;
  Object.defineProperties(table, { clientWidth: { value: 300 }, scrollWidth: { value: 950 } });
  const [range] = termRanges(pane, ["needle"]);
  const rect = new DOMRect(670, 30, 60, 20);
  range.getClientRects = () => [rect] as unknown as DOMRectList;
  range.getBoundingClientRect = () => rect;
  scrollToFirstShown(pane, [range]);
  expect(table.scrollLeft).toBe(550);
});
