// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { escapeSummaryHref, escapeSummaryText, summaryHrefAllowed } from "@/shared/markdown/summary-html";
import { withoutReviewPaths } from "../fixtures/rendered-markdown";

/**
 * Seeded hostile summaries through the whole reader and the rendered editor
 * (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, "Hostile-input fuzz").
 * A failure names its seed and case, so it can be rerun.
 */

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

const render = (markdown: string) => withoutReviewPaths(renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />));
const READER_TAGS = new Set(["div", "p", "span", "a", "svg", "path", "details", "summary", "br"]);

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => true,
  });
  opened.push(editor);
  return editor;
}

/** A seeded case: the Markdown, and the names it gives a failure. */
type Case = { name: string; markdown: string; placement: "opening" | "block" };

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = 20261209;
const TEXTS = [
  "Outer words", "a & b", "a < b", "a > b", "[[x]]", "[[x|y]]", "</summary>", "<summary>", "<b>",
  "&", "&amp;", "&quot;", "&#x6a;", '"', "\\", "[x](y)", "1", "  ",
];
const LINK_TEXTS = ["words", "a & b", "[[x]]", "a<b", 'a"b', "Outer words"];
const HREFS = [
  "https://e.example", "notes/other.md", "notes/a<b.md", 'x"y.md', "#heading", "?query", "mailto:a@b.c",
  "https://e.example/x?a=1&b=2", "&#x6a;avascript:x", "jav&#x61;script:alert(1)",
  "javascript:alert(1)", "tel:123", "HTTPS://E.EXAMPLE", " https://e.example", "https://e.example ",
  "//evil.example", "/\\evil", "java\nscript:alert(1)", "java\tscript:alert(1)", "vbscript:alert(1)",
];
const RAW_ANCHORS = [
  '<a href="https://e.example" onclick="x()">words</a>',
  "<a href='https://e.example'>words</a>",
  '<A HREF="https://e.example">words</A>',
  '<a href="https://e.example"></a>',
  '<a href="https://e.example"><b>words</b></a>',
  '<a href="https://e.example" title="x">words</a>',
  "<a href=https://e.example>words</a>",
  "<summary>words</summary>",
  '<a href="jav&#x61;script:alert(1)">words</a>',
];

function generated(rng: () => number, seedLabel: string): Case[] {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
  return Array.from({ length: 24 }, (_, index) => {
    const before = escapeSummaryText(pick(TEXTS));
    const linkText = escapeSummaryText(pick(LINK_TEXTS));
    const href = escapeSummaryHref(pick(HREFS));
    const after = escapeSummaryText(pick(TEXTS));
    const inner = `${before} <a href="${href}">${linkText}</a> ${after}`;
    const placement = index % 2 === 0 ? "opening" : "block";
    const markdown = placement === "opening"
      ? `<details open>\n<summary>${inner}</summary>\n\nBody\n\n</details>\n`
      : `<details open>\n\n<summary>${inner}</summary>\n\nBody\n\n</details>\n`;
    return { name: `${seedLabel} #${index} ${placement === "opening" ? "opening-line" : "block"}`, markdown, placement };
  });
}

const CASES = generated(mulberry32(SEED), `seed ${SEED}`);
const PLAIN_TEXTS = ["Outer words", "a & b", "a < b", "a > b", "[[x]]", "[[x|y]]", "&#x6a;", '"', "\\", "[x](y)"];
const PLAIN_CASES: Case[] = PLAIN_TEXTS.map((text, index) => ({
  name: `seed ${SEED} plain #${index}`,
  markdown: `<details open>\n<summary>${escapeSummaryText(text)}</summary>\n\nBody\n\n</details>\n`,
  placement: "opening",
}));

const RAW_CASES: Case[] = RAW_ANCHORS.flatMap((anchor, index) => [
  { name: `seed ${SEED} raw #${index} opening-line`, markdown: `<details open>\n<summary>Outer ${anchor} here</summary>\n\nBody\n\n</details>\n`, placement: "opening" },
  { name: `seed ${SEED} raw #${index} block`, markdown: `<details open>\n\n<summary>Outer ${anchor} here</summary>\n\nBody\n\n</details>\n`, placement: "block" },
]);

function expectReaderSafe(markdown: string) {
  const html = render(markdown);
  const container = document.createElement("div");
  container.innerHTML = html;
  for (const element of container.querySelectorAll("*")) {
    expect(READER_TAGS, `<${element.tagName.toLowerCase()}> in ${html}`).toContain(element.tagName.toLowerCase());
    for (const attribute of element.attributes) {
      if (element.tagName === "A") expect(["href", "class", "target", "rel"], `${attribute.name} in ${html}`).toContain(attribute.name.toLowerCase());
      expect(attribute.name.toLowerCase(), `${attribute.name} in ${html}`).not.toMatch(/^on/);
    }
  }
  for (const anchor of container.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")!;
    expect(summaryHrefAllowed(href), href).toBe(true);
  }
  expect(container.querySelector("script,img,iframe,style,form,input,base")).toBeNull();
}

describe("the hostile-input fuzz", () => {
  it.each(CASES)("$name: the reader is safe and the editor is stable", async ({ markdown, placement }) => {
    expectReaderSafe(markdown);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const editor = await open(markdown);
      const saved = editor.getMarkdown();
      expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
      if (placement === "opening") {
        expect(saved, markdown).toBe(markdown);
        expect(render(saved)).toBe(render(markdown));
      }
      const again = await open(saved);
      expect(again.getMarkdown(), markdown).toBe(saved);
    } finally {
      error.mockRestore();
    }
  });

  it.each(PLAIN_CASES)("$name: a stored plain title opens and saves byte for byte", async ({ markdown }) => {
    expectReaderSafe(markdown);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const editor = await open(markdown);
      const saved = editor.getMarkdown();
      expect(saved, markdown).toBe(markdown);
      expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
      const again = await open(saved);
      expect(again.getMarkdown(), markdown).toBe(saved);
    } finally {
      error.mockRestore();
    }
  });

  it.each(RAW_CASES)("$name: a raw hostile anchor is safe, and the opening line is byte for byte", async ({ markdown, placement }) => {
    expectReaderSafe(markdown);
    if (placement === "block") {
      const html = render(markdown);
      expect(html).toMatch(/<details[^>]*><summary[^>]*>Details<\/summary><div>/);
      expect(html).toContain("&lt;summary");
    }
    if (placement === "opening") {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const editor = await open(markdown);
        expect(editor.getMarkdown(), markdown).toBe(markdown);
        expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
      } finally {
        error.mockRestore();
      }
    }
  });

  it("a raw `&#x6a;` in text is re-spelled `&amp;#x6a;` on save and reads the same, as on main", async () => {
    const markdown = "<details open>\n<summary>a &#x6a; b</summary>\n\nBody\n\n</details>\n";
    const editor = await open(markdown);
    const saved = editor.getMarkdown();
    expect(saved).toContain("<summary>a &amp;#x6a; b</summary>");
    expect(render(saved)).toBe(render(markdown));
  });
});
