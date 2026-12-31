// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, describe, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { convertBlockToDetails, flipNearestDetails } from "@/components/knowledge/editor/details-toggle";

// jsdom has no layout; undo scrolls the selection into view.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) as DOMRect;
const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
});

async function open(markdown: string) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const editor = await createMarkdownEditor({
    root,
    markdown,
    className: "kh-editor",
    ariaLabel: "Content",
    editable: true,
    onUserEdit: () => {},
    onMarkdown: () => {},
    allowImage: () => true,
  });
  opened.push(editor);
  return editor;
}

const view = (editor: MarkdownEditor) => editor.action((ctx) => ctx.get(editorViewCtx));

describe("toolbar conversion into a details disclosure", () => {
  it("keeps an image outside the text selection when the summary could only contain text", async () => {
    const editor = await open("Diagram ![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)");
    const v = view(editor);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1, 8)));
    const original = editor.getMarkdown();
    expect(convertBlockToDetails(v)).toBe(false);
    expect(editor.getMarkdown()).toBe(original);
  });

  it("turns the current paragraph into a toggle and keeps it through save and reopen", async () => {
    const editor = await open("Fold me");
    const v = view(editor);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
    expect(convertBlockToDetails(v)).toBe(true);
    const saved = editor.getMarkdown();
    expect(saved).toContain("<details open>");
    expect(saved).toContain("<summary>Fold me</summary>");
    expect(saved).toContain("</details>");
    const reopened = await open(saved);
    expect(reopened.getMarkdown()).toBe(saved);
  });
  it("is one undo step on each side: typed text before it and after it are undone separately", async () => {
    const editor = await open("");
    const v = view(editor);
    v.dispatch(v.state.tr.insertText("abc"));
    expect(convertBlockToDetails(v)).toBe(true);
    const converted = v.state.doc;
    v.dispatch(v.state.tr.insertText("x"));
    undo(v.state, v.dispatch);
    expect(v.state.doc.eq(converted)).toBe(true);
    undo(v.state, v.dispatch);
    expect(v.state.doc.textContent).toBe("abc");
  });
  it("refuses outside paragraphs and headings", async () => {
    const editor = await open("```js\nconst a = 1;\n```");
    const v = view(editor);
    expect(convertBlockToDetails(v)).toBe(false);
  });
  it("flips the open attribute at the caret and keeps it through reopen", async () => {
    const editor = await open("<details>\n<summary>More</summary>\n\nbody\n\n</details>\n");
    const v = view(editor);
    expect(flipNearestDetails(v, 1)).toBe(true);
    const saved = editor.getMarkdown();
    expect(saved).toContain("<details open>");
    const reopened = await open(saved);
    expect(reopened.getMarkdown()).toBe(saved);
  });
  it("flips back and ignores positions outside any toggle", async () => {
    const editor = await open("<details open>\n<summary>More</summary>\n\nbody\n\n</details>\n\ntail");
    const v = view(editor);
    const tail = editor.getMarkdown().length;
    expect(flipNearestDetails(v, tail)).toBe(false);
    expect(flipNearestDetails(v, 1)).toBe(true);
    expect(editor.getMarkdown()).not.toContain("<details open>");
  });
});

it('moves the caret to the visible summary when folding from the body', async () => {
  const editor = await open('<details open>\n<summary>Title</summary>\n\nbody\n\n</details>');
  const v = view(editor);
  let body = 0;
  v.state.doc.descendants((node, pos) => { if (node.type.name === 'paragraph') body = pos + 1; });
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, body)));
  expect(flipNearestDetails(v, body)).toBe(true);
  expect(v.state.selection.$from.parent.type.name).toBe('details_summary');
});
it('does not toggle a readonly editor', async () => {
  const editor = await open('<details open>\n<summary>Title</summary>\n\nbody\n\n</details>');
  editor.setEditable(false);
  expect(flipNearestDetails(view(editor), 1)).toBe(false);
});

// docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decision 3b and 3.
describe("a link in a toggle list's title, through the editor", () => {
  const EXAMPLE = '<details open>\n<summary>Outer <a href="https://example.com">words</a> here</summary>\n\nBody\n\n</details>\n';
  function summaryOf(editor: MarkdownEditor): ProseNode {
    let found: ProseNode | null = null;
    view(editor).state.doc.descendants(node => {
      if (!found && node.type.name === "details_summary") found = node;
      return !found;
    });
    if (!found) throw new Error("no summary");
    return found;
  }
  const linkedText = (editor: MarkdownEditor) => {
    const found: { text: string; href: string }[] = [];
    summaryOf(editor).descendants(node => {
      const mark = node.marks.find(entry => entry.type.name === "link");
      if (node.isText && mark) found.push({ text: node.text!, href: String(mark.attrs.href) });
    });
    return found;
  };

  it("puts the link on the link's words only, saves the same Markdown, and reopens to it", async () => {
    const editor = await open(EXAMPLE);
    expect(linkedText(editor)).toEqual([{ text: "words", href: "https://example.com" }]);
    expect(summaryOf(editor).textContent).toBe("Outer words here");
    const saved = editor.getMarkdown();
    expect(saved).toBe(EXAMPLE);
    const reopened = await open(saved);
    expect(reopened.getMarkdown()).toBe(saved);
    expect(linkedText(reopened)).toEqual([{ text: "words", href: "https://example.com" }]);
  });

  it("round-trips a link at either end and two links", async () => {
    for (const markdown of [
      '<details open>\n<summary><a href="https://example.com">Outer</a> words</summary>\n\nBody\n\n</details>\n',
      '<details open>\n<summary>See <a href="notes/other.md">notes</a></summary>\n\nBody\n\n</details>\n',
      '<details open>\n<summary><a href="https://a.example">a</a> and <a href="https://b.example">b</a></summary>\n\nBody\n\n</details>\n',
    ]) {
      const editor = await open(markdown);
      expect(editor.getMarkdown()).toBe(markdown);
    }
  });

  it("round-trips escaped text and an href the writer escapes", async () => {
    for (const [written, href] of [
      ['<details open>\n<summary>a &amp; b <a href="notes/a&lt;b.md">notes</a></summary>\n\nBody\n\n</details>\n', "notes/a<b.md"],
      ['<details open>\n<summary><a href="x&quot;y.md">x</a></summary>\n\nBody\n\n</details>\n', 'x"y.md'],
    ]) {
      const editor = await open(written);
      expect(editor.getMarkdown()).toBe(written);
      expect(linkedText(editor)).toEqual([{ text: href.startsWith("x") ? "x" : "notes", href }]);
    }
  });

  it("an empty summary parses to no text node and saves as it was", async () => {
    const markdown = "<details open>\n<summary></summary>\n\nBody\n\n</details>\n";
    const editor = await open(markdown);
    expect(summaryOf(editor).childCount).toBe(0);
    expect(editor.getMarkdown()).toBe(markdown);
  });

});

// An author's href the title cannot write is not taken as a title in the editor: the opening-line form stays one
// raw html node (byte for byte), and the block form keeps main's fallback.
describe("a summary whose href the title cannot write", () => {
  const count = (editor: MarkdownEditor, name: string) => {
    let found = 0;
    view(editor).state.doc.descendants((node) => { if (node.type.name === name) found += 1; });
    return found;
  };
  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["tel:", "tel:123"],
    ["a space-led address", " https://example.com"],
    ["an upper-case scheme", "HTTPS://EXAMPLE.COM"],
  ])("opening-line %s stays raw HTML byte for byte", async (_name, href) => {
    const markdown = `<details open>\n<summary>Outer <a href="${href}">words</a></summary>\n\nBody\n\n</details>\n`;
    const editor = await open(markdown);
    expect(count(editor, "details")).toBe(0);
    expect(count(editor, "details_summary")).toBe(0);
    expect(editor.getMarkdown()).toBe(markdown);
    // An unrelated edit does not rewrite the author's anchor.
    const v = view(editor);
    v.dispatch(v.state.tr.insert(0, v.state.schema.nodes.paragraph.create(null, v.state.schema.text("Z"))));
    const after = editor.getMarkdown();
    expect(after).toContain(`<summary>Outer <a href="${href}">words</a></summary>`);
    expect(after).not.toContain("<summary>Outer words</summary>");
  });

  it("block-form keeps main's fallback: an empty title with the raw summary line in the body", async () => {
    const markdown = '<details open>\n\n<summary>Outer <a href="tel:123">words</a></summary>\n\nBody\n\n</details>\n';
    const editor = await open(markdown);
    expect(count(editor, "details")).toBe(1);
    expect(view(editor).state.doc.firstChild!.firstChild!.type.name).toBe("details_summary");
    expect(view(editor).state.doc.firstChild!.firstChild!.content.size).toBe(0);
    expect(editor.getMarkdown()).toContain('<summary>Outer <a href="tel:123">words</a></summary>');
  });
});
