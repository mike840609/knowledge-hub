import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { extractOutline } from "@/shared/markdown/outline";
import { blockLinkMarker } from "@/shared/markdown/remark-block-links";
import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";

function renderedHeadingIds(markdown: string): string[] {
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
  return [...html.matchAll(/<h[1-6][^>]*\bid="([^"]*)"/g)].map((match) => match[1]);
}

/**
 * The outline is built from one parse and the page from another, and the only
 * thing that keeps a click on an outline entry landing on its heading is that
 * both ask the same function for the slug. This is that promise, checked
 * against the shapes that make the two parses easiest to pull apart.
 */
describe("heading ids in the rendered document", () => {
  const cases: Record<string, string> = {
    plain: "# Title\n\n## Setup\n\n## Usage\n",
    "repeated headings": "## Notes\n\ntext\n\n## Notes\n\n## Notes\n",
    "CJK headings": "## 請假流程\n\n## 加班申請\n\n### 請假流程\n",
    "GFM strikethrough and autolink in a heading": "## A ~~gone~~ heading\n\n## See https://example.com/x\n",
    "inline code and emphasis": "## Use `npm ci` **now**\n\n## _Emphasis_ first\n",
    "setext headings": "Title\n=====\n\nSub\n---\n\ntext\n",
    "heading inside a blockquote and a list": "> ## Quoted\n\n- item\n\n  ## Nested\n\n## Top\n",
    "a line break and a comment in a heading": "## First<br>line <!-- note -->\n\n## Second<br />\n",
    "suffix collision": "## Setup\n\n## Setup\n\n## Setup 1\n\n## Setup\n",
  };

  for (const [name, markdown] of Object.entries(cases)) {
    it(`gives every heading the id the outline links to: ${name}`, () => {
      const ids = renderedHeadingIds(markdown);
      const outlined = extractOutline(markdown).map((entry) => entry.slug);
      expect(ids.length).toBeGreaterThan(0);
      // Every outline entry is a rendered id, in the same order. (The outline
      // may list fewer: it stops at depth four and needs two entries.)
      expect(ids.filter((id) => outlined.includes(id))).toEqual(outlined);
    });
  }

  it("makes an in-page anchor written elsewhere reach its heading", () => {
    const markdown = "See [local setup](#local-setup).\n\n## Local Setup\n";
    const html = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
    expect(html).toContain('href="#local-setup"');
    expect(html).toContain('id="local-setup"');
  });

  it("does not give ids to things that are not headings", () => {
    expect(renderedHeadingIds("```\n# not a heading\n```\n\nplain **bold**\n")).toEqual([]);
  });
});

it("renders persistent paragraph, list and code targets without shifting review paths", () => {
  const ids = [1, 2, 3].map(number => `kh-block-f81d4fae-7dec-11d0-a765-00a0c91e6bf${number}`);
  const plain = "# Heading\n\nParagraph\n\n- [x] **Checked**\n- Other item\n\n```js\nconst value = 42\n```\n\nNext paragraph";
  const markdown = plain
    .replace("Paragraph", `${blockLinkMarker(ids[0])}\n\nParagraph`)
    .replace("**Checked**", `**Checked**${blockLinkMarker(ids[1])}`)
    .replace("```js", `${blockLinkMarker(ids[2])}\n\n\`\`\`js`);
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
  expect(html).toMatch(new RegExp(`<p[^>]*id="${ids[0]}"[^>]*>Paragraph</p>`));
  expect(html).toMatch(new RegExp(`<li[^>]*id="${ids[1]}"`));
  expect(html).toMatch(new RegExp(`<code[^>]*id="${ids[2]}"`));
  expect(html).toContain('id="heading"');
  expect(html).not.toContain("&lt;!--");
  expect(projectReviewBlocks(markdown)).toEqual(projectReviewBlocks(plain));
});

it("keeps headings, review paths and late link definitions across a long reader", () => {
  const rows = Array.from({ length: 255 }, (_, index) => `Note ${index}`);
  const markdown = ["## Notes", "[Read on][manual]", ...rows, "## Notes", "Last **paragraph**", "[manual]: /help"].join("\n\n");
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
  expect(html).not.toContain("kh-reader-group");
  expect(html).toContain('href="/help"');
  expect(renderedHeadingIds(markdown)).toEqual(extractOutline(markdown).map(entry => entry.slug));
  expect(html).toContain('<p data-review-path="258">Last <strong>paragraph</strong></p>');
});

it("keeps the exact text, separators and attributes across batches of plain paragraphs", () => {
  const lines = Array.from({ length: 260 }, (_, i) => "段落 " + i + " with a &amp; b and &lt;img&gt;.");
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={lines.join("\n\n")} />);
  expect(html).toContain(lines.map((line, i) => `<p data-review-path="${i}">${line}</p>`).join("\n"));
  const marker = "kh-block-f81d4fae-7dec-11d0-a765-00a0c91e6bf2";
  lines[129] = blockLinkMarker(marker) + "\n\n" + lines[129];
  lines[158] = "Keep [links](/help).";
  const mixed = renderToStaticMarkup(<MarkdownRenderer markdown={lines.join("\n\n")} />);
  expect(mixed).toContain(`id="${marker}"`);
  expect(mixed).toContain('href="/help"');
  expect(mixed).toContain('<p data-review-path="259">');
});
