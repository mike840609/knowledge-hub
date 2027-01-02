// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { editorReviewPathsPlugin, updateEditorReviewPaths } from "@/components/knowledge/editor/review-paths";
import { readReviewRange, readReviewSelection, reviewAnchorRange, reviewBlockAnchor, selectionAnchorInBlock } from "@/components/knowledge/review-selection";

const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
});

test("a selection in the real editor narrows the block button anchor", async () => {
  const markdown = `${"filler ".repeat(120)}target words here.\n`;
  const frame = document.createElement("div");
  frame.setAttribute("data-review-document", "");
  document.body.appendChild(frame);
  const host = document.createElement("div");
  frame.appendChild(host);
  const editor = await createMarkdownEditor({
    root: host, markdown, className: "kh-editor", ariaLabel: "Content",
    editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false,
    extraPlugins: [editorReviewPathsPlugin],
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraph = view.dom.querySelector("p")!;
  expect(paragraph.getAttribute("data-review-path")).toBe("0");
  const block = reviewBlockAnchor(paragraph, markdown)!;
  expect([...block.exact]).toHaveLength(512);
  const text = paragraph.firstChild as Text;
  const start = text.data.indexOf("target words");
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, start + "target words".length);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  const narrowed = selectionAnchorInBlock(frame, markdown, block, selection);
  expect(narrowed?.exact).toBe("target words");
  expect(narrowed?.blockPath).toEqual(block.blockPath);
});

async function rendered(markdown: string) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const editor = await createMarkdownEditor({
    root: host, markdown, className: "kh-editor", ariaLabel: "Content",
    editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false,
    extraPlugins: [editorReviewPathsPlugin],
  });
  opened.push(editor);
  return editor.action(ctx => ctx.get(editorViewCtx));
}

test("an image caption keeps the adjacent text and existing highlight targets in the real editor", async () => {
  const original = "Before ![photo](/photo.jpg) after\n";
  const captioned = original.replace(") after", ")<!-- kh-image caption=North --> after");
  const before = await rendered(original);
  const after = await rendered(captioned);
  expect(updateEditorReviewPaths(before, original)).toBe(true);
  expect(updateEditorReviewPaths(after, captioned)).toBe(true);
  expect(after.dom.querySelector("[data-kh-caption-text]")?.textContent).toBe("North");
  for (const word of ["Before", "after"]) {
    function anchor(root: HTMLElement, markdown: string) {
      const paragraph = root.querySelector("p")!;
      const text = (word === "Before" ? paragraph.firstChild : paragraph.lastChild) as Text;
      const start = text.data.indexOf(word);
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + word.length);
      return readReviewRange(root, markdown, range).anchor;
    }
    const saved = anchor(before.dom, original)!;
    expect(saved.exact).toBe(word);
    expect(anchor(after.dom, captioned)).toEqual(saved);
    expect(reviewAnchorRange(after.dom, captioned, saved)?.toString()).toBe(word);
  }
});

test("the real editor stamps around a footnote reference, and its paragraph takes a comment", async () => {
  const markdown = "Safe\n\nA note[^1] here.\n\nSafe\n\n[^1]: The note.\n";
  const view = await rendered(markdown);
  expect(view.dom.querySelector('sup[data-type="footnote_reference"]')).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraphs = [...view.dom.querySelectorAll<HTMLElement>("p")];
  expect(paragraphs.map(p => p.getAttribute("data-review-path"))).toEqual(["0", "1", "2", "3.0"]);
  expect(reviewBlockAnchor(paragraphs[1], markdown)).toMatchObject({ blockPath: [1], exact: "A note here." });
});

test("the real editor: a comment's paragraph takes a comment, a <br>'s does not, both stay stamped", async () => {
  const markdown = "Safe\n\nOne <!-- c --> two.\n\nSafe\n\nOne<br>two.\n";
  const view = await rendered(markdown);
  expect(view.dom.querySelectorAll('span[data-type="html"]')).toHaveLength(2);
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraphs = [...view.dom.querySelectorAll<HTMLElement>("p")];
  expect(paragraphs.map(p => p.getAttribute("data-review-path"))).toEqual(["0", "1", "2", "3"]);
  expect(reviewBlockAnchor(paragraphs[1], markdown)).toMatchObject({ blockPath: [1], exact: "One two." });
  expect(reviewBlockAnchor(paragraphs[3], markdown)).toBeNull();
});

test("the real editor drops a trailing hard break from the text it stamps", async () => {
  const markdown = "one\n\nSame\n\nSame";
  const view = await rendered(markdown);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)).replaceSelectionWith(view.state.schema.nodes.hardbreak.create()));
  expect(view.dom.querySelector('p br[data-type="hardbreak"]')).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraphs = [...view.dom.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element.tagName === "P");
  expect(paragraphs.map(p => p.getAttribute("data-review-path"))).toEqual(["0", "1", "2"]);
});

test("the real editor drops a run of trailing hard breaks too", async () => {
  const markdown = "one\n\nSame\n\nSame";
  const view = await rendered(markdown);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)));
  for (let index = 0; index < 2; index += 1) view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodes.hardbreak.create()));
  expect(view.dom.querySelectorAll('p br[data-type="hardbreak"]')).toHaveLength(2);
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraphs = [...view.dom.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element.tagName === "P");
  expect(paragraphs.map(p => p.getAttribute("data-review-path"))).toEqual(["0", "1", "2"]);
});

test("the real editor drops a trailing hard break in a cell too", async () => {
  const markdown = "| A |\n| --- |\n| one |\n\nSame\n\nSame";
  const view = await rendered(markdown);
  const text = view.dom.querySelector("td p")!.firstChild as Text;
  const pos = view.posAtDOM(text, text.length);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).replaceSelectionWith(view.state.schema.nodes.hardbreak.create()));
  expect(view.dom.querySelector('td br[data-type="hardbreak"]')).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(view.dom.querySelector<HTMLElement>("td")!.getAttribute("data-review-path")).toBe("0.1.0");
  const paragraphs = [...view.dom.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element.tagName === "P");
  expect(paragraphs.map(p => p.getAttribute("data-review-path"))).toEqual(["1", "2"]);
});

const stamps = (view: Awaited<ReturnType<typeof rendered>>) =>
  [...view.dom.querySelectorAll<HTMLElement>("p,td,th")].filter(element => !element.parentElement?.closest("td,th")).map(element => element.getAttribute("data-review-path"));

test.each([
  ["two trailing spaces", "a  \nb\n\nSame\n\nSame\n"],
  ["a backslash", "a\\\nb\n\nSame\n\nSame\n"],
])("the real editor: a hard break (%s) between words is stamped but refused, and duplicates keep theirs", async (_name, markdown) => {
  const view = await rendered(markdown);
  expect(view.dom.querySelector('p br[data-type="hardbreak"]')).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(stamps(view)).toEqual(["0", "1", "2"]);
  const paragraphs = [...view.dom.querySelectorAll<HTMLElement>("p")];
  expect(reviewBlockAnchor(paragraphs[0], markdown)).toBeNull();
  expect(reviewBlockAnchor(paragraphs[1], markdown)).toMatchObject({ blockPath: [1], exact: "Same" });
  expect(reviewBlockAnchor(paragraphs[2], markdown)).toMatchObject({ blockPath: [2], exact: "Same" });
});

test("the real editor: a cell with a <br> between words is stamped but refused, and duplicates keep theirs", async () => {
  const markdown = "| A |\n| --- |\n| one<br>two |\n\nSame\n\nSame\n";
  const view = await rendered(markdown);
  expect(view.dom.querySelector('td br[data-type="hardbreak"]')).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(stamps(view)).toEqual(["0.0.0", "0.1.0", "1", "2"]);
  expect(reviewBlockAnchor(view.dom.querySelector<HTMLElement>("td")!, markdown)).toBeNull();
  const paragraphs = [...view.dom.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element.tagName === "P");
  expect(paragraphs.map(p => reviewBlockAnchor(p, markdown)?.exact)).toEqual(["Same", "Same"]);
});

test("the real editor: a cell opened by a <br> takes a comment on its words", async () => {
  const markdown = "| A |\n| --- |\n| <br>two |\n\nSame\n\nSame\n";
  const view = await rendered(markdown);
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(stamps(view)).toEqual(["0.0.0", "0.1.0", "1", "2"]);
  expect(reviewBlockAnchor(view.dom.querySelector<HTMLElement>("td")!, markdown)).toMatchObject({ blockPath: [0, 1, 0], exact: "two" });
});

test.each([
  ["an image", "a\\\n![x](/a.png)\n\nSame\n\nSame\n", "img[data-kh-src]"],
  ["a footnote reference", "a\\\n[^1]\n\nSame\n\nSame\n\n[^1]: n\n", 'sup[data-type="footnote_reference"]'],
])("the real editor: a hard break followed only by %s is stamped but refused", async (_name, markdown, drawn) => {
  const view = await rendered(markdown);
  expect(view.dom.querySelector(`p ${drawn}`)).not.toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  const paragraphs = [...view.dom.querySelectorAll<HTMLElement>("p")];
  expect(paragraphs.slice(0, 3).map(p => p.getAttribute("data-review-path"))).toEqual(["0", "1", "2"]);
  expect(reviewBlockAnchor(paragraphs[0], markdown)).toBeNull();
  expect(reviewBlockAnchor(paragraphs[1], markdown)).toMatchObject({ exact: "Same" });
});

test("the real editor draws nothing for an empty link after a hard break, and fails closed: no stamp, no comment (spec §3c)", async () => {
  const markdown = "a\\\n[](https://u)\n\nSame\n\nSame\n";
  const view = await rendered(markdown);
  // The empty link leaves no element, so the break looks as if it ends the block; the
  // projection still reads "a " for it. A known limit: the editor stamps nothing.
  expect(view.dom.querySelector("a")).toBeNull();
  expect(updateEditorReviewPaths(view, markdown)).toBe(false);
  expect(view.dom.querySelector("[data-review-path]")).toBeNull();
  expect([...view.dom.querySelectorAll<HTMLElement>("p")].map(p => reviewBlockAnchor(p, markdown))).toEqual([null, null, null]);
});

/** `2026-12-27-ui-review-fixes-design.md` §6: the editor keeps the marker in the paragraph and hides it; the page does not show it, so it is no part of what a comment is about. */
test.each([
  ["on the next line", "> [!WARNING]\n> Heads **up** there\n\nSame\n\nSame\n", "[!WARNING] "],
  ["written back by the editor", "> \\[!WARNING]\n> Heads **up** there\n\nSame\n\nSame\n", "[!WARNING] "],
  ["after a hard break", "> [!WARNING]\\\n> Heads **up** there\n\nSame\n\nSame\n", "[!WARNING] "],
])("the real editor: a callout's opening paragraph (%s) takes a comment on its words, the marker left out", async (_name, markdown, prefix) => {
  const view = await rendered(markdown);
  expect(view.dom.querySelector("blockquote .kh-callout-marker")!.textContent).toBe("[!WARNING]");
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(stamps(view)).toEqual(["0.0", "1", "2"]);
  const paragraph = view.dom.querySelector<HTMLElement>("blockquote p")!;
  expect(reviewBlockAnchor(paragraph, markdown)).toMatchObject({ blockPath: [0, 0], startUtf16: 11, endUtf16: 25, exact: "Heads up there", prefix });
  // What is selected in it, and what others chose in it found again, by the same count.
  const range = document.createRange();
  range.setStart(paragraph.querySelector("strong")!.firstChild!, 0);
  range.setEnd(paragraph.lastChild!, " there".length);
  const selection = window.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
  const anchor = readReviewSelection(view.dom, markdown, selection).anchor!;
  expect(anchor).toMatchObject({ blockPath: [0, 0], startUtf16: 17, endUtf16: 25, exact: "up there", prefix: `${prefix}Heads ` });
  expect(reviewAnchorRange(view.dom, markdown, anchor)!.toString()).toBe("up there");
});

test("the real editor: a marker in a paragraph of its own has nothing to comment on, and the paragraphs after it keep their paths", async () => {
  const markdown = "> [!NOTE]\n>\n> Same\n\nSame\n";
  const view = await rendered(markdown);
  expect(updateEditorReviewPaths(view, markdown)).toBe(true);
  expect(stamps(view)).toEqual(["0.0", "0.1", "1"]);
  const [marker, body, after] = view.dom.querySelectorAll<HTMLElement>("p");
  expect(marker.matches(".kh-callout-marker")).toBe(true);
  expect(reviewBlockAnchor(marker, markdown)).toBeNull();
  expect(reviewBlockAnchor(body, markdown)).toMatchObject({ blockPath: [0, 1], exact: "Same" });
  expect(reviewBlockAnchor(after, markdown)).toMatchObject({ blockPath: [1], exact: "Same" });
});
