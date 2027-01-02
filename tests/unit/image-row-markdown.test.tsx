// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import type { Nodes, Root } from "mdast";
import { describe, expect, it } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { extractRevisionReferences } from "@/modules/knowledge/domain/document-links";
import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";
import { applyImageLayouts } from "@/shared/markdown/image-layout";
import { applyImageRows, IMAGE_ROW_MARKER } from "@/shared/markdown/image-row";
import { parseMarkdown } from "@/shared/markdown/parse";
import { applyBlockLinks } from "@/shared/markdown/remark-block-links";

const id = (n: number) => `0199f000-0000-7000-8000-0000000000${n}`;
const A = `![a](/api/assets/${id(11)})`, B = `![b](/api/assets/${id(12)} "April")`, C = `![c](/api/assets/${id(13)})`, D = `![d](/api/assets/${id(14)})`;
const LAYOUT = "<!-- kh-image width=50% align=right -->";
const ROW = "<!-- kh-image-row -->";
const LINK = `kh-block-${id(99)}`;

/** Every row in the tree, as the number of pictures it holds, in document order. */
function rows(markdown: string) {
  const tree: Root = parseMarkdown(markdown);
  applyBlockLinks(tree);
  applyImageLayouts(tree);
  applyImageRows(tree);
  const found: number[] = [];
  const walk = (node: Nodes) => {
    if (node.type === "imageRow") found.push(Number(node.data?.hProperties?.["data-kh-image-row"]));
    if ("children" in node) node.children.forEach(walk);
  };
  walk(tree);
  return found;
}

const reader = (markdown: string) => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
  return host;
};

describe("the comment that makes a picture row", () => {
  it("is one exact comment", () => expect(IMAGE_ROW_MARKER).toBe(ROW));

  it.each([
    ["two pictures", `${A}${B}${ROW}`, [2]],
    ["three pictures", `${A}${B}${C}${ROW}`, [3]],
    ["pictures that keep their own layout", `${A}${LAYOUT}${B}${LAYOUT}${ROW}`, [2]],
    ["spaces between them", `${A} ${B}  ${C} ${ROW}`, [3]],
    ["a line for each picture", `${A}\n${B}\n${C}${ROW}`, [3]],
    ["a linked picture", `[${A}](https://example.com)${B}${ROW}`, [2]],
    ["a linked picture with a layout", `[${A}${LAYOUT}](https://example.com)${B}${ROW}`, [2]],
    ["reference pictures", `![a][one]![b][one]${ROW}\n\n[one]: /api/assets/${id(11)}`, [2]],
    ["a tight list", `- one\n- ${A}${B}${ROW}\n- three`, [2]],
    ["a to-do", `- [x] ${A}${B}${ROW}`, [2]],
    ["a list item that has a block link", `- ${A}${B}${ROW}<!-- ${LINK} -->`, [2]],
    ["a paragraph that has a block link", `<!-- ${LINK} -->\n${A}${B}${ROW}`, [2]],
    ["a quote", `> ${A}${B}${ROW}`, [2]],
    ["several rows in one document", `${A}${B}${ROW}\n\nText\n\n${A}${B}${C}${ROW}`, [2, 3]],
  ])("counts for %s", (_name, markdown, expected) => expect(rows(markdown)).toEqual(expected));

  it.each([
    ["no comment", `${A}${B}`],
    ["one picture", `${A}${ROW}`],
    ["four pictures", `${A}${B}${C}${D}${ROW}`],
    ["text before the pictures", `Look: ${A}${B}${ROW}`],
    ["text between the pictures", `${A} and ${B}${ROW}`],
    ["text after the comment", `${A}${B}${ROW} and more`],
    ["a hard line break", `${A}  \n${B}${ROW}`],
    ["a written line break", `${A}<br>${B}${ROW}`],
    ["a comment that is not last", `${A}${ROW}${B}`],
    ["a comment that stands first", `${ROW}${A}${B}`],
    ["the comment twice", `${A}${B}${ROW}${ROW}`],
    ["another comment beside it", `${A}${B}<!-- note -->${ROW}`],
    ["a layout nobody can read", `${A}${B}<!-- kh-image width=10% align=left -->${ROW}`],
    ["a value", `${A}${B}<!-- kh-image-row 2 -->`],
    ["another spelling", `${A}${B}<!--kh-image-row-->`],
    ["other capitals", `${A}${B}<!-- KH-Image-Row -->`],
    ["a longer name", `${A}${B}<!-- kh-image-rows -->`],
    ["the comment inside the link", `[${A}${B}${ROW}](https://example.com)`],
    ["two pictures in one link", `[${A}${B}](https://example.com)${C}${ROW}`],
    ["a link with words in it", `[${A} plan](https://example.com)${B}${ROW}`],
    ["a picture in bold", `**${A}**${B}${ROW}`],
    ["a heading", `## ${A}${B}${ROW}`],
    ["a table cell", `| Photo |\n| --- |\n| ${A}${B}${ROW} |`],
    ["a comment in a block of its own", `${A}${B}\n\n${ROW}`],
    ["a comment on a line of its own", `${A}\n${B}\n${ROW}`],
    ["a comment in code", "`" + `${A}${B}${ROW}` + "`"],
  ])("changes nothing for %s", (_name, markdown) => expect(rows(markdown)).toEqual([]));
});

describe("a picture row in the reader", () => {
  const row = (host: Element) => host.querySelector("[data-kh-image-row]");

  it("stands in an element of its own inside the paragraph", () => {
    const host = reader(`Before\n\n${A}${B}${LAYOUT}${ROW}\n\nAfter`);
    expect(row(host)).toMatchObject({ tagName: "SPAN", parentElement: { tagName: "P" } });
    expect(row(host)!.getAttribute("data-kh-image-row")).toBe("2");
    expect([...row(host)!.querySelectorAll("img")].map(img => img.alt)).toEqual(["a", "b"]);
    expect(host.innerHTML).not.toContain("kh-image-row --");
    expect(host.textContent).not.toContain("kh-image");
  });

  it("stands in a tight list item and after a to-do's checkbox", () => {
    expect(row(reader(`- one\n- ${A}${B}${ROW}`))!.parentElement!.tagName).toBe("LI");
    const todo = reader(`- [x] ${A}${B}${ROW}`);
    expect(row(todo)!.querySelector("input")).toBeNull();
    expect(todo.querySelector("li input[type=checkbox]")).not.toBeNull();
  });

  it("keeps linked, blocked and ordinary pictures as its members", () => {
    const host = reader(`[${A}](https://example.com)![remote](https://example.com/x.png)${B}${ROW}`);
    expect(row(host)!.getAttribute("data-kh-image-row")).toBe("3");
    expect(row(host)!.children).toHaveLength(3);
    expect(row(host)!.querySelector("a img")).not.toBeNull();
    expect(row(host)!.querySelector('[role="img"][aria-label="Image blocked: remote"]')).not.toBeNull();
    expect(row(host)!.querySelectorAll("button")).toHaveLength(1);
  });

  it("keeps a block link on the paragraph and on the list item", () => {
    expect(row(reader(`<!-- ${LINK} -->\n${A}${B}${ROW}`))!.closest("p")!.id).toBe(LINK);
    expect(row(reader(`- ${A}${B}${ROW}<!-- ${LINK} -->`))!.closest("li")!.id).toBe(LINK);
  });

  it("draws two pictures that share a paragraph exactly as without the feature, and hides a comment that does not fit", () => {
    const plain = reader(`${A}${B}`).innerHTML;
    expect(plain).not.toContain("kh-image-row");
    for (const marker of ["<!-- kh-image-row 2 -->", "<!-- kh-image-rows -->", `${ROW}${ROW}`]) {
      expect(reader(`${A}${B}${marker}`).innerHTML).toBe(plain);
    }
    expect(reader(`${A}${ROW}`).innerHTML).toBe(reader(A).innerHTML);
  });

  it.each([
    `<!-- kh-image-row --><script>alert(1)</script> -->`,
    `<!-- kh-image-row onload="alert(1)" -->`,
    `<span data-kh-image-row="2">${A}</span>`,
    `<p data-kh-image-row="3">${A}${B}</p>`,
  ])("never takes markup from the author: %s", hostile => {
    const host = reader(`${A}${B}${hostile}`);
    expect(host.querySelector("script, [onload], [data-kh-image-row]")).toBeNull();
  });
});

describe("what the server reads in a picture row", () => {
  const places: [string, string][] = [
    ["a paragraph", `Before\n\n${A}${B}${ROW}\n\nAfter`],
    ["a block link", `<!-- ${LINK} -->\n${A}${B}${ROW}\n\nAfter`],
    ["a tight list", `- one\n- ${A}${B}${ROW}\n- After`],
    ["a to-do", `- [ ] one\n- [x] ${A}${B}${ROW}\n- [ ] After`],
    ["a quote", `> ${A}${B}${ROW}\n\nAfter`],
    ["a toggle", `<details>\n<summary>T</summary>\n\n${A}${B}${ROW}\n\n</details>\n\nAfter`],
  ];

  it.each(places)("agrees with the reader about where the text after the row is, in %s", (_name, markdown) => {
    const after = projectReviewBlocks(markdown).find(block => block.selectable && block.text === "After")!;
    const key = after.path.join(".");
    const host = reader(markdown);
    const block = host.querySelector(`[data-review-path="${key}"], [data-review-para="${key}"]`);
    expect(block?.textContent?.trim()).toBe("After");
  });

  it.each(places)("records every picture, in %s", (_name, markdown) => {
    expect(extractRevisionReferences(markdown).imageIds).toEqual([id(11), id(12)]);
  });
});
