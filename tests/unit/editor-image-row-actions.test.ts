// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import { NodeSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { imageRowActions } from "@/components/knowledge/editor/image-row-actions";

const id = (n: number) => `0199f000-0000-7000-8000-0000000000${n}`;
const url = (n: number) => `/api/assets/${id(n)}`;
const A = `![a](${url(11)})`, B = `![b](${url(12)})`, C = `![c](${url(13)})`, D = `![d](${url(14)})`;
const SIZED = `${A}<!-- kh-image width=50% align=right -->`;
const ROW = "<!-- kh-image-row -->";
const LINK1 = `<!-- kh-block-${id(91)} -->`, LINK2 = `<!-- kh-block-${id(92)} -->`;
const PREVIOUS = "Put beside previous image", NEXT = "Put beside next image", LEFT = "Move left", RIGHT = "Move right", OUT = "Take out of row";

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
  return { view, read: () => editor.getMarkdown() };
}

function picture(view: EditorView, alt: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => { if (node.type.name === "image" && node.attrs.alt === alt && found < 0) found = pos; });
  return found;
}
const offered = (view: EditorView, alt: string) => imageRowActions(view, picture(view, alt)).map(({ label }) => label);
function choose(view: EditorView, alt: string, label: string) {
  const action = imageRowActions(view, picture(view, alt)).find(each => each.label === label);
  if (!action) throw new Error(`"${label}" is not offered for ${alt}`);
  view.dispatch(action.change(view.state)!);
  // Whatever it did, the same picture is selected afterwards.
  const { selection } = view.state;
  expect(selection instanceof NodeSelection && selection.node.attrs.alt).toBe(alt);
}

describe("putting a picture beside another", () => {
  it.each([
    ["the one above", "b", PREVIOUS, `${A}\n\n${B}\n`, `${A}${B}${ROW}\n`],
    ["the one below", "a", NEXT, `${A}\n\n${B}\n`, `${A}${B}${ROW}\n`],
    ["one in the same paragraph", "b", PREVIOUS, `${A} ${B}\n`, `${A}${B}${ROW}\n`],
    ["one on the next line of the paragraph", "a", NEXT, `${A}\n${B}\n`, `${A}${B}${ROW}\n`],
    ["one after a line break", "a", NEXT, `${A}\\\n${B}\n`, `${A}${B}${ROW}\n`],
    ["one past an empty paragraph", "b", PREVIOUS, `${A}\n\n<br />\n\n${B}\n`, `${A}${B}${ROW}\n`],
    ["the end of a row of two", "c", PREVIOUS, `${A}${B}${ROW}\n\n${C}\n`, `${A}${B}${C}${ROW}\n`],
    ["the start of a row of two", "c", NEXT, `${C}\n\n${A}${B}${ROW}\n`, `${C}${A}${B}${ROW}\n`],
    ["one with a size of its own, which it keeps", "b", PREVIOUS, `${SIZED}\n\n${B}\n`, `${SIZED}${B}${ROW}\n`],
    ["a linked one, which stays linked", "b", PREVIOUS, `[${A}](https://example.com)\n\n${B}\n`, `[${A}](https://example.com)${B}${ROW}\n`],
    ["one whose row comment never fitted", "b", PREVIOUS, `${A}${ROW}\n\n${B}\n`, `${A}${B}${ROW}\n`],
  ])("takes %s", async (_, alt, label, before, after) => {
    const { view, read } = await open(`Above\n\n${before}\nBelow\n`);
    const written = read();
    choose(view, alt, label);
    expect(read()).toBe(`Above\n\n${after}\nBelow\n`);
    undo(view.state, view.dispatch);
    expect(read()).toBe(written);
  });

  it("leaves text that shared a paragraph with either picture a paragraph of its own", async () => {
    const { view, read } = await open(`Before ${A}\n\n${B} after\n`);
    choose(view, "b", PREVIOUS);
    expect(read()).toBe(`Before\n\n${A}${B}${ROW}\n\nafter\n`);
  });

  it("takes only the two that are next to each other from a longer run", async () => {
    const { view, read } = await open(`${A} ${B} ${C} ${D}\n`);
    choose(view, "c", PREVIOUS);
    expect(read()).toBe(`${A}\n\n${B}${C}${ROW}\n\n${D}\n`);
  });

  it("stays in the same list item, quote or toggle", async () => {
    for (const [before, after] of [
      [`- one\n\n  ${A}\n\n  ${B}\n- two\n`, `- one\n\n  ${A}${B}${ROW}\n- two\n`],
      [`> ${A}\n>\n> ${B}\n`, `> ${A}${B}${ROW}\n`],
      [`<details open>\n<summary>More</summary>\n\n${A}\n\n${B}\n\n</details>\n`, `<details open>\n<summary>More</summary>\n\n${A}${B}${ROW}\n\n</details>\n`],
    ]) {
      const { view, read } = await open(before);
      choose(view, "b", PREVIOUS);
      expect(read()).toBe(after);
    }
  });

  it("is offered only where there is one beside it, and room", async () => {
    for (const [markdown, alt, labels] of [
      [`${A}\n\n${B}\n\n${C}\n`, "b", [PREVIOUS, NEXT]],
      [`${A}\n\n${B}\n`, "a", [NEXT]],
      [`${A}\n\nText\n\n${B}\n`, "b", []],
      [`${A} and ${B}\n`, "b", []],
      [`${A}\n\n- ${B}\n`, "b", []],
      [`- ${A}\n- ${B}\n`, "b", []],
      [`# ${A}\n\n${B}\n`, "b", []],
      [`# ${A} ${B}\n`, "b", []],
      [`${A}\n\n---\n\n${B}\n`, "b", []],
      [`${A}${B}${C}${ROW}\n\n${D}\n`, "d", []],
      [`| ${A} ${B} |\n| - |\n| x |\n`, "b", []],
      [`${A}\n\n| ${B} |\n| - |\n| x |\n`, "b", []],
      // Something links to the empty paragraph between them.
      [`${A}\n\n${LINK1}\n\n<br />\n\n${B}\n`, "b", []],
    ] as const) {
      const { view } = await open(markdown);
      expect(offered(view, alt), markdown).toEqual(labels);
    }
  });

  it("takes along the link to either paragraph, the first where both have one", async () => {
    for (const [before, after] of [
      [`${LINK1}\n\n${A}\n\n${B}\n`, `${LINK1}\n\n${A}${B}${ROW}\n`],
      [`${A}\n\n${LINK2}\n\n${B}\n`, `${LINK2}\n\n${A}${B}${ROW}\n`],
      [`${LINK1}\n\n${A}\n\n${LINK2}\n\n${B}\n`, `${LINK1}\n\n${A}${B}${ROW}\n`],
      // A link to text stays with the text.
      [`${LINK1}\n\nBefore ${A}\n\n${LINK2}\n\n${B}\n`, `${LINK1}\n\nBefore\n\n${LINK2}\n\n${A}${B}${ROW}\n`],
      [`${LINK1}\n\n${A}\n\n${LINK2}\n\n${B} after\n`, `${LINK1}\n\n${A}${B}${ROW}\n\n${LINK2}\n\nafter\n`],
    ]) {
      const { view, read } = await open(before);
      choose(view, "b", PREVIOUS);
      expect(read()).toBe(after);
    }
  });
});

describe("moving a picture in its row", () => {
  it("changes places with the one beside it", async () => {
    const { view, read } = await open(`${SIZED}${B}${C}${ROW}\n`);
    expect(offered(view, "a")).toEqual([RIGHT, OUT]);
    choose(view, "a", RIGHT);
    expect(read()).toBe(`${B}${SIZED}${C}${ROW}\n`);
    expect(offered(view, "a")).toEqual([LEFT, RIGHT, OUT]);
    choose(view, "a", RIGHT);
    expect(read()).toBe(`${B}${C}${SIZED}${ROW}\n`);
    expect(offered(view, "a")).toEqual([LEFT, OUT]);
    choose(view, "a", LEFT);
    expect(read()).toBe(`${B}${SIZED}${C}${ROW}\n`);
  });

  it("keeps a line end between them, and their links", async () => {
    const { view, read } = await open(`[${A}](https://example.com)\n${B}${ROW}\n`);
    choose(view, "b", LEFT);
    expect(read()).toBe(`${B}\n[${A}](https://example.com)${ROW}\n`);
    choose(view, "b", RIGHT);
    expect(read()).toBe(`[${A}](https://example.com)\n${B}${ROW}\n`);
  });

  it("says up and down while the two are drawn one above the other", async () => {
    const { view } = await open(`${A}${B}${C}${ROW}\n`);
    const tops: Record<string, number> = { a: 0, b: 0, c: 200 };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, tops[this.getAttribute("alt") ?? ""] ?? 0, 100, 100);
    });
    expect(offered(view, "a")).toEqual([RIGHT, OUT]);
    expect(offered(view, "b")).toEqual([LEFT, "Move down", OUT]);
    expect(offered(view, "c")).toEqual(["Move up", OUT]);
  });
});

describe("taking a picture out of its row", () => {
  it.each([
    ["the first goes above", "a", `${SIZED}\n\n${B}${C}${ROW}\n`],
    ["the middle one goes below", "b", `${SIZED}${C}${ROW}\n\n${B}\n`],
    ["the last goes below", "c", `${SIZED}${B}${ROW}\n\n${C}\n`],
  ])("leaves a row of two: %s", async (_, alt, after) => {
    const { view, read } = await open(`${SIZED}${B}${C}${ROW}\n`);
    choose(view, alt, OUT);
    expect(read()).toBe(after);
    undo(view.state, view.dispatch);
    expect(read()).toBe(`${SIZED}${B}${C}${ROW}\n`);
  });

  it("leaves two ordinary pictures of a row of two, with their own sizes again", async () => {
    for (const alt of ["a", "b"]) {
      const { view, read } = await open(`${SIZED} ${B}${ROW}\n`);
      choose(view, alt, OUT);
      expect(read()).toBe(`${SIZED}\n\n${B}\n`);
      expect(view.dom.querySelector("[data-kh-image-row]")).toBeNull();
    }
  });

  it("leaves the row's link on the row, and the picture in the same list item", async () => {
    const { view, read } = await open(`${LINK1}\n\n${A}${B}${C}${ROW}\n`);
    choose(view, "a", OUT);
    expect(read()).toBe(`${A}\n\n${LINK1}\n\n${B}${C}${ROW}\n`);
    const list = await open(`- ${A}${B}${ROW}\n- two\n`);
    choose(list.view, "b", OUT);
    expect(list.read()).toBe(`- ${A}\n\n  ${B}\n- two\n`);
  });

  it("is not offered for two pictures that only share a paragraph", async () => {
    const { view } = await open(`${A} ${B}\n`);
    expect(offered(view, "a")).toEqual([NEXT]);
  });
});
