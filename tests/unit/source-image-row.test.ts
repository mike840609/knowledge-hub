// @vitest-environment jsdom
import type { Nodes, Root } from "mdast";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareSourceInsertion, sourceDropLine } from "@/components/knowledge/editor/source-image-insertion";
import { applyImageRows } from "@/shared/markdown/image-row";
import { parseMarkdown } from "@/shared/markdown/parse";

const url = (n: number) => `/api/assets/0199f000-0000-7000-8000-0000000000${n}`;
const A = `![a](${url(11)})`, B = `![b](${url(12)})`, C = `![c](${url(13)})`, NEW = `![New](${url(14)})`;
const image = { alt: "New", url: url(14) };
const ROW = "<!-- kh-image-row -->";

afterEach(() => { document.body.replaceChildren(); });

/** A Markdown field where `▸` is the caret, or the place of a drop. */
function field(marked: string) {
  const doc = document.implementation.createHTMLDocument();
  const area = doc.body.appendChild(doc.createElement("textarea"));
  const offset = marked.indexOf("▸");
  area.value = marked.replace("▸", "");
  area.setSelectionRange(offset, offset);
  Object.defineProperty(doc, "caretPositionFromPoint", { value: () => ({ offsetNode: area, offset, getClientRect: () => ({ left: offset, top: 30, height: 18 }) }) });
  return area;
}

function insert(marked: string, count = 1, point?: { left: number; top: number }) {
  const area = field(marked);
  const change = vi.fn();
  const controller = new AbortController();
  const put = prepareSourceInsertion(area, change, controller.signal, point);
  expect(put?.(Array.from({ length: count }, () => image))).toBe(true);
  controller.abort();
  return { markdown: change.mock.lastCall![0] as string, after: area.value.slice(area.selectionEnd), area };
}

/** The blocks that hold pictures, each with what it is in and how many it draws. */
function pictures(markdown: string) {
  const tree = parseMarkdown(markdown) as Root;
  applyImageRows(tree);
  const found: string[] = [];
  (function walk(node: Nodes, path: string) {
    if (node.type === "paragraph") {
      const row = node.children[0]?.type === "imageRow" ? node.children[0] : null;
      const count = (row ?? node).children.filter(child => child.type === "image").length;
      if (count) found.push(`${path}${row ? "row" : "pictures"} ${count}`);
    } else if ("children" in node) node.children.forEach(child => walk(child, node.type === "root" ? "" : `${path}${node.type} `));
  })(tree, "");
  return found;
}

describe("putting a picture in Markdown where there is a row", () => {
  it.each([
    ["before its first picture", `▸${A}${B}${ROW}\n\nBelow\n`],
    ["in a picture", `${A.slice(0, 5)}▸${A.slice(5)}${B}${ROW}\n\nBelow\n`],
    ["between its pictures", `${A}▸${B}${ROW}\n\nBelow\n`],
    ["in its comment", `${A}${B}${ROW.slice(0, 8)}▸${ROW.slice(8)}\n\nBelow\n`],
    ["at its end", `${A}${B}${ROW}▸\n\nBelow\n`],
  ])("gives it a paragraph of its own under the row: %s", (_, marked) => {
    const { markdown, after } = insert(marked);
    expect(markdown).toBe(`${A}${B}${ROW}\n\n${NEW}\n\nBelow\n`);
    // So the next picture follows this one.
    expect(after).toBe("\n\nBelow\n");
  });

  it("puts several pictures in that one paragraph, and never fills up the row", () => {
    expect(pictures(insert(`${A}${B}▸${ROW}`, 2).markdown)).toEqual(["row 2", "pictures 2"]);
  });

  it.each([
    ["bullet", `- one\n- ${A}▸${B}${ROW}\n- two\n`, ["list listItem row 2", "list listItem pictures 1"]],
    ["numbered item", `10. ${A}▸${B}${ROW}\n11. two\n`, ["list listItem row 2", "list listItem pictures 1"]],
    ["to-do", `- [x] ${A}▸${B}${ROW}\n- [ ] two\n`, ["list listItem row 2", "list listItem pictures 1"]],
    ["nested item", `- one\n  - ${A}▸${B}${ROW}\n- two\n`, ["list listItem list listItem row 2", "list listItem list listItem pictures 1"]],
    ["item after a tab", `-\t${A}▸${B}${ROW}\n`, ["list listItem row 2", "list listItem pictures 1"]],
    ["later paragraph of an item", `- one\n\n  ${A}▸${B}${ROW}\n`, ["list listItem row 2", "list listItem pictures 1"]],
    ["quote", `> ${A}\n> ▸${B}${ROW}\n\nAfter\n`, ["blockquote row 2", "blockquote pictures 1"]],
    ["list in a quote", `> - ${A}▸${B}${ROW}\n> - two\n`, ["blockquote list listItem row 2", "blockquote list listItem pictures 1"]],
    ["quote in a list", `- > ${A}▸${B}${ROW}\n- two\n`, ["list listItem blockquote row 2", "list listItem blockquote pictures 1"]],
    ["toggle", `<details>\n<summary>More</summary>\n\n${A}▸${B}${ROW}\n\n</details>\n`, ["row 2", "pictures 1"]],
  ])("stays in the same %s", (_, marked, expected) => {
    const { markdown } = insert(marked);
    expect(pictures(markdown)).toEqual(expected);
    // Everything that was there is still there, in order.
    expect(markdown.replace(NEW, "").replace(/[\s>]/g, "")).toBe(marked.replace("▸", "").replace(/[\s>]/g, ""));
  });

  it("puts it in the line as before where the comment makes no row", () => {
    for (const before of [`${A}`, `${A}text ${B}`, `${A}${B}${C}${A}`]) {
      const at = before.length - 4;
      const { markdown } = insert(`${before.slice(0, at)}▸${before.slice(at)}${ROW}\n`);
      expect(markdown).toBe(`${before}${NEW}${ROW}\n`);
    }
  });

  it("shows the drop at the end of the row, where the picture will go", () => {
    for (const marked of [`${A}▸${B}${ROW}\n\nBelow\n`, `${A}${B}${ROW.slice(0, 8)}▸${ROW.slice(8)}\n\nBelow\n`]) {
      for (const long of ["", "Some long line of text in this note with `code`.\n\n".repeat(100)]) {
        const area = field(long + marked);
        // The place is measured by the text before it, which ends with the row.
        const append = vi.spyOn(area.ownerDocument.body, "append");
        sourceDropLine(area, { left: 1, top: 30 });
        const mirror = append.mock.lastCall?.[0] as HTMLElement | undefined;
        expect(mirror?.firstChild?.textContent?.endsWith(`${A}${B}${ROW}`), long ? "long" : "short").toBe(true);
      }
    }
  });
});
