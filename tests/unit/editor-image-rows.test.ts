// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { DOMParser as ProseDOMParser, DOMSerializer } from "@milkdown/kit/prose/model";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { MarkdownBase } from "@/components/knowledge/markdown-base";
import { turnBlockInto } from "@/components/knowledge/editor/block-actions";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { transformPastedHtml } from "@/components/knowledge/editor/paste-html";

const id = (n: number) => `0199f000-0000-7000-8000-0000000000${n}`;
const A = `![a](/api/assets/${id(11)})`, B = `![b](/api/assets/${id(12)} "April")`, C = `![c](/api/assets/${id(13)})`, D = `![d](/api/assets/${id(14)})`;
const LAYOUT = "<!-- kh-image width=50% align=right -->";
const ROW = "<!-- kh-image-row -->";
const LINK = `kh-block-${id(99)}`;

const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;

const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true,
    onUserEdit: () => {}, onMarkdown: () => {}, allowImage: src => src.startsWith("/"),
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.setProps({ handleScrollToSelection: () => true });
  view.dom.focus();
  return { editor, view, root, rows: () => [...root.querySelectorAll("[data-kh-image-row]")].map(row => row.getAttribute("data-kh-image-row")) };
}

describe("a picture row in the rendered editor", () => {
  const kept: [string, string, string[]][] = [
    ["two pictures", `Before\n\n${A}${B}${ROW}\n\nAfter\n`, ["2"]],
    ["three pictures, one with a layout", `${A}${B}${LAYOUT}${C}${ROW}\n`, ["3"]],
    ["a layout on the last picture", `${A}${B}${LAYOUT}${ROW}\n`, ["2"]],
    ["spaces between the pictures", `${A} ${B} ${C}${ROW}\n`, ["3"]],
    ["a space before the comment", `${A}${B} ${ROW}\n`, ["2"]],
    ["a line for each picture", `${A}\n${B}\n${C}${ROW}\n`, ["3"]],
    ["a linked picture", `[${A}](https://example.com)${B}${ROW}\n`, ["2"]],
    ["two pictures with a link each", `[${A}](https://example.com/1)[${B}](https://example.com/2)${ROW}\n`, ["2"]],
    ["the same link twice", `[${A}](https://example.com) [${B}](https://example.com)${ROW}\n`, ["2"]],
    ["a paragraph with a block link", `<!-- ${LINK} -->\n\n${A}${B}${ROW}\n\nAfter\n`, ["2"]],
    ["a tight list", `- one\n- ${A}${B}${ROW}\n- three\n`, ["2"]],
    ["a to-do", `- [ ] one\n- [x] ${A}${B}${ROW}\n`, ["2"]],
    ["a list item with a block link", `- one\n- ${A}${B}${ROW}<!-- ${LINK} -->\n- three\n`, ["2"]],
    ["a list item with a block link and lines", `- ${A}\n  ${B}${ROW}<!-- ${LINK} -->\n`, ["2"]],
    ["a second paragraph of a list item", `- one\n\n  ${A}${B}${ROW}\n`, ["2"]],
    ["a quote", `> ${A}${B}${ROW}\n`, ["2"]],
    ["a toggle", `<details>\n<summary>T</summary>\n\n${A}${B}${ROW}\n\n</details>\n`, ["2"]],
    ["two rows, one after the other", `${A}${B}${ROW}\n\n${A}${B}${C}${ROW}\n`, ["2", "3"]],
    ["wiki links beside a row", `[[Guide]]\n\n${A}${B}${ROW}\n\nSee [[Plan|the plan]]\n`, ["2"]],
    // What does not fit changes nothing, and is not lost either.
    ["no comment", `${A}${B}\n`, []],
    ["one picture", `${A}${ROW}\n`, []],
    ["four pictures", `${A}${B}${C}${D}${ROW}\n`, []],
    ["text before the pictures", `Look ${A}${B}${ROW}\n`, []],
    ["text after the comment", `${A}${B}${ROW} more\n`, []],
    ["a value in the comment", `${A}${B}<!-- kh-image-row 2 -->\n`, []],
    ["the comment in a block of its own", `${A}${B}\n\n${ROW}\n`, []],
    ["a heading", `## ${A}${B}${ROW}\n`, []],
    ["two pictures in one link", `[${A}${B}](https://example.com)${C}${ROW}\n`, []],
  ];

  it.each(kept)("opens and saves %s without changing the Markdown", async (_name, markdown, expected) => {
    const { editor, rows } = await open(markdown);
    expect(rows()).toEqual(expected);
    expect(editor.getMarkdown()).toBe(markdown);
    editor.replaceMarkdown(markdown);
    expect(rows()).toEqual(expected);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it.each(kept)("changes only the edited block beside %s", async (_name, markdown) => {
    const { editor, view } = await open(`Intro\n\n${markdown}`);
    view.dispatch(view.state.tr.insertText("New ", 1));
    expect(editor.getMarkdown()).toBe(`New Intro\n\n${markdown}`);
  });

  it("agrees with the reader about what is a row", async () => {
    for (const [, markdown, expected] of kept) {
      const host = document.createElement("div");
      host.innerHTML = renderToStaticMarkup(createElement(MarkdownBase, { markdown }));
      expect([...host.querySelectorAll("[data-kh-image-row]")].map(row => row.getAttribute("data-kh-image-row")), markdown).toEqual(expected);
    }
  });

  it("resolves reference pictures as it does outside a row", async () => {
    const { editor, rows } = await open(`![a][one]![b][one]${ROW}\n\n[one]: /api/assets/${id(11)}\n`);
    expect(rows()).toEqual(["2"]);
    expect(editor.getMarkdown()).toBe(`![a](/api/assets/${id(11)})![b](/api/assets/${id(11)})${ROW}\n`);
  });

  it("stays an ordinary paragraph that carries the pictures' own sizes", async () => {
    const { view } = await open(`<!-- ${LINK} -->\n\n${A}${LAYOUT}${B}${ROW}\n`);
    const row = view.state.doc.firstChild!;
    expect(row.type.name).toBe("paragraph");
    expect(row.attrs).toEqual({ blockId: LINK, imageRow: 2 });
    expect(row.child(0).attrs.layout).toBe("width=50% align=right");
  });

  it("travels through the clipboard, from the editor and from the reader", async () => {
    const { view } = await open("Draft\n");
    const parse = (html: string) => {
      const holder = document.createElement("div");
      holder.innerHTML = transformPastedHtml(html);
      const found: unknown[] = [];
      ProseDOMParser.fromSchema(view.state.schema).parse(holder).descendants(node => {
        if (node.type.name === "paragraph" && node.attrs.imageRow) found.push([node.attrs.imageRow, node.childCount]);
      });
      return found;
    };
    const copied = document.createElement("div");
    const source = await open(`${A}${B}${ROW}\n\n- ${A}${B}${C}${ROW}\n`);
    copied.appendChild(DOMSerializer.fromSchema(source.view.state.schema).serializeFragment(source.view.state.doc.content));
    expect(parse(copied.innerHTML)).toEqual([[2, 2], [3, 3]]);
    const read = (markdown: string) => renderToStaticMarkup(createElement(MarkdownBase, { markdown }));
    expect(parse(read(`${A}${B}${ROW}`))).toEqual([[2, 2]]);
    expect(parse(read(`- one\n- ${A}${B}${C}${ROW}\n- [x] ${A}${B}${ROW}`))).toEqual([[3, 3], [2, 2]]);
    expect(parse(`<p data-kh-image-row="9">x</p><p data-kh-image-row="2;color:red">x</p>`)).toEqual([]);
  });

  it.each(["h1", "bullet", "ordered", "task", "quote", "callout"] as const)("is turned into %s like any paragraph", async target => {
    const { editor, view, rows } = await open(`${A}${B}${ROW}\n`);
    expect(turnBlockInto(view, 0, target)).toBe(true);
    // A heading cannot hold a row: its pictures stay, one under the other.
    expect(rows()).toEqual(target === "h1" ? [] : ["2"]);
    expect(editor.getMarkdown().includes(ROW)).toBe(target !== "h1");
    expect(editor.getMarkdown()).toContain(`${A}${B}`);
    if (target === "h1") return;
    expect(turnBlockInto(view, 0, "paragraph")).toBe(true);
    expect(editor.getMarkdown()).toBe(`${A}${B}${ROW}\n`);
  });
});
