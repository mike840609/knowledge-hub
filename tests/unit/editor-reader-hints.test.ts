// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import type { Plugin } from "@milkdown/kit/prose/state";
import { DecorationSet, type Decoration } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";

const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
});

async function open(markdown: string) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => true });
  opened.push(editor);
  return { root, editor };
}
/** Types `text` right after the first occurrence of `after`. */
function typeAfter(editor: MarkdownEditor, after: string, text: string) {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    let at = 0;
    view.state.doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? "").indexOf(after) : -1;
      if (!at && index >= 0) at = pos + index + after.length;
    });
    view.dispatch(view.state.tr.insertText(text, at));
  });
}
const callout = (root: HTMLElement) => root.querySelector("blockquote")?.getAttribute("data-callout") ?? null;

/**
 * The editor shows what the reader will make of a callout and of the HTML subset, without holding
 * either as anything but the text it is: the marker and the tags stay, and the Markdown it writes
 * is what it wrote before (docs/superpowers/specs/2026-10-12-editor-reader-hints-design.md).
 */
describe("the reader's look, hinted in the editor", () => {
  it("keeps heading anchors unique and updates them without changing Markdown", async () => {
    const markdown = "## Setup\n\n## Setup\n\n## 請假流程\n";
    const { root, editor } = await open(markdown);
    expect([...root.querySelectorAll("h2")].map(node => node.id)).toEqual(["setup", "setup-1", "請假流程"]);
    expect(editor.getMarkdown()).toBe(markdown);
    typeAfter(editor, "Setup", " changed");
    expect([...root.querySelectorAll("h2")].map(node => node.id)).toEqual(["setup-changed", "setup", "請假流程"]);
  });

  describe("a callout", () => {
    it.each([["NOTE", "note"], ["TIP", "tip"], ["IMPORTANT", "important"], ["WARNING", "warning"], ["CAUTION", "caution"]])("marks a quote that opens with [!%s]", async (marker, kind) => {
      const { root } = await open(`> [!${marker}]\n> body\n`);
      expect(callout(root)).toBe(kind);
    });

    it.each([
      ["in lower case", "> [!note]\n> body\n"],
      ["escaped, as the editor itself writes it", "> \\[!NOTE]\n> body\n"],
      ["with nothing after it", "> [!NOTE]\n"],
      ["with the body in a paragraph of its own", "> [!NOTE]\n>\n> body\n"],
    ])("reads the marker %s", async (_name, markdown) => {
      expect(callout((await open(markdown)).root)).toBe("note");
    });

    it.each([
      ["an unknown kind", "> [!FOO]\n> body\n"],
      ["text after the marker on its line", "> [!NOTE] body\n"],
      ["a marker that is not the first line", "> body\n> [!NOTE]\n"],
      ["a plain quote", "> body\n"],
    ])("leaves %s a quote", async (_name, markdown) => {
      expect(callout((await open(markdown)).root)).toBeNull();
    });

    it("keeps the marker where it is, to be read and edited", async () => {
      const { root } = await open("> [!NOTE]\n> body\n");
      expect(root.querySelector("blockquote")?.textContent).toContain("[!NOTE]");
    });

    it("follows the typing: it is a callout from the keystroke that makes it one, and until the one that unmakes it", async () => {
      const { root, editor } = await open("> [!NOT]\n> body\n");
      expect(callout(root)).toBeNull();
      typeAfter(editor, "[!NOT", "E");
      expect(callout(root)).toBe("note");
      typeAfter(editor, "[!NOTE]", " now text");
      expect(callout(root)).toBeNull();
    });
  });

  describe("the inline HTML subset", () => {
    it.each([["u"], ["sub"], ["sup"], ["kbd"], ["mark"]])("draws what is between <%s> and its closing tag as the reader will", async (tag) => {
      const { root } = await open(`a <${tag}>b</${tag}> c\n`);
      expect(root.querySelector(tag)?.textContent).toBe("b");
    });

    it("keeps the tags where they are, as the text they are, and marks them as tags", async () => {
      const { root } = await open("a <u>b</u> c\n");
      const written = [...root.querySelectorAll('span[data-type="html"]')];
      expect(written.map((node) => node.textContent)).toEqual(["<u>", "</u>"]);
      expect(written.every((node) => node.classList.contains("kh-html-tag"))).toBe(true);
      expect(root.querySelector("p")?.textContent).toBe("a <u>b</u> c");
    });

    it("draws one inside another", async () => {
      const { root } = await open("H<sub>2<sup>x</sup></sub>O\n");
      expect(root.querySelector("sub")?.textContent).toContain("2");
      expect(root.querySelector("sup")?.textContent).toBe("x");
    });

    it.each([
      ["a tag that is never closed", "a <u>b c\n", "u"],
      ["a closing tag with nothing open", "a b</u> c\n", "u"],
      ["a tag with an attribute", 'a <u class="x">b</u> c\n', "u"],
      ["a tag outside the subset", "a <span>b</span> c\n", "span:not([data-type])"],
      ["a pair across two paragraphs", "a <u>b\n\nc</u> d\n", "u"],
    ])("draws nothing for %s", async (_name, markdown, selector) => {
      expect((await open(markdown)).root.querySelector(selector)).toBeNull();
    });

    it("does not mark a tag outside the subset as one of its own", async () => {
      const { root } = await open("a <span>b</span> c\n");
      expect(root.querySelector(".kh-html-tag")).toBeNull();
    });

    it("follows the typing", async () => {
      const { root, editor } = await open("a <u>b c\n");
      expect(root.querySelector("u")).toBeNull();
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const end = view.state.doc.content.size - 1;
        view.dispatch(view.state.tr.insert(end, view.state.schema.nodes.html.create({ value: "</u>" })));
      });
      expect(root.querySelector("u")?.textContent).toBe("b c");
    });
  });

  it.each([
    ["a callout", "> [!NOTE]\n> body\n", "> \\[!NOTE]\n> body\n"],
    ["the HTML subset", "a <u>b</u> and <kbd>k</kbd>\n", "a <u>b</u> and <kbd>k</kbd>\n"],
    ["a <details>", "<details>\n<summary>More</summary>\n\nbody\n\n</details>\n", "<details>\n<summary>More</summary>\n\nbody\n\n</details>\n"],
  ])("writes %s as it did before: the hints are not in the document", async (_name, markdown, written) => {
    expect((await open(markdown)).editor.getMarkdown()).toBe(written);
  });
});

/** A long document is one set of hints per heading; only what a change touched is worked out again. */
describe("hints kept through a change", () => {
  const PAGE = "# Plan\n\nFirst words.\n\n## Setup\n\nWords <u>under</u> here.\n\n## Setup\n\n> [!NOTE]\n> Mind this.\n\n- one\n- two\n\n### 請假流程\n\n> [!TIP]\n>\n> Try <kbd>K</kbd>.\n";
  const read = (set: DecorationSet) => set.find().map((item: Decoration) => {
    const { attrs, side, toDOM } = (item as unknown as { type: { attrs?: object; side?: number; toDOM?: unknown } }).type;
    return JSON.stringify([item.from, item.to, attrs ?? null, side ?? null, !!toDOM, item.spec.key ?? null]);
  }).sort();
  const inspect = (editor: MarkdownEditor) => editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const plugin = view.state.plugins.find((item) => (item as unknown as { key: string }).key.startsWith("khReaderHints"))!;
    const shown = (state: typeof view.state) => plugin.props.decorations!.call(plugin as Plugin, state) as DecorationSet;
    // The same document, opened afresh.
    const fresh = () => shown(view.state.reconfigure({ plugins: view.state.plugins.filter((item) => item !== plugin) }).reconfigure({ plugins: [plugin] }));
    return { view, shown: () => read(shown(view.state)), fresh: () => read(fresh()) };
  });

  it("are what opening the changed document would give, whatever was changed", async () => {
    const { editor } = await open(PAGE);
    const { view, shown, fresh } = inspect(editor);
    expect(shown().length).toBeGreaterThan(10);
    let seed = 20261227;
    const random = (limit: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % limit; };
    for (let step = 0; step < 300; step += 1) {
      const { doc, schema } = view.state;
      const spots: number[] = [];
      doc.descendants((node, pos) => { if (node.isTextblock) for (let at = 0; at <= node.content.size; at += 1) spots.push(pos + 1 + at); });
      const from = spots[random(spots.length)];
      const to = Math.min(doc.content.size, from + random(12));
      const tr = view.state.tr;
      const kind = random(5);
      try {
        if (kind === 0) tr.insertText("ab", from);
        else if (kind === 1) tr.delete(from, to);
        else if (kind === 2) tr.split(from);
        else if (kind === 3) tr.insert(doc.resolve(from).before(1), schema.nodes.heading.create({ level: 2 }, schema.text("Setup")));
        else tr.setBlockType(from, from, random(2) ? schema.nodes.paragraph : schema.nodes.heading, null);
      } catch { continue; }
      view.dispatch(tr);
      expect(shown(), `step ${step}, change ${kind} at ${from}`).toEqual(fresh());
    }
  });

  it("are not built again for the whole document at each key", async () => {
    const { root, editor } = await open(PAGE);
    const heading = root.querySelector("h3")!;
    const built = vi.spyOn(DecorationSet, "create");
    typeAfter(editor, "First", " few");
    typeAfter(editor, "Plan", " B");
    expect(built.mock.calls.filter(([, found]) => found.some((item) => "id" in ((item as unknown as { type: { attrs?: object } }).type.attrs ?? {})))).toHaveLength(0);
    built.mockRestore();
    expect(root.querySelector("h1")!.id).toBe("plan-b");
    expect(root.querySelector("h3")).toBe(heading);
    expect(heading.id).toBe("請假流程");
  });
});
