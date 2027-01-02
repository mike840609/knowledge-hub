// @vitest-environment jsdom
import { editorViewCtx, remarkPluginsCtx, serializerCtx } from "@milkdown/kit/core";
import { listenerCtx } from "@milkdown/kit/plugin/listener";
import { undo } from "@milkdown/kit/prose/history";
import { DOMParser as ProseDOMParser, DOMSerializer, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { MarkdownBase } from "@/components/knowledge/markdown-base";
import { createMarkdownEditor, EditorParseError, parsedIntact, type EditorOptions, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { matchesInitial } from "@/lib/composer-output";

const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
});

async function open(markdown: string, overrides: Partial<EditorOptions> = {}) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const calls = { edits: 0, markdown: [] as string[] };
  const editor = await createMarkdownEditor({
    root,
    markdown,
    className: "kh-editor",
    ariaLabel: "Content",
    editable: true,
    onUserEdit: () => { calls.edits += 1; },
    onMarkdown: (next) => { calls.markdown.push(next); },
    allowImage: (src) => src.startsWith("/"),
    ...overrides,
  });
  opened.push(editor);
  return { root, editor, calls };
}

/** What deleting the just-typed text does: one transaction that changes it back. */
function backspace(editor: MarkdownEditor) {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.delete(1, 2));
  });
}
/** What typing does to the document: one transaction that changes it. */
function type(editor: MarkdownEditor, text: string) {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.insertText(text, 1));
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

/** The document as the clipboard carries it: ProseMirror's schema serialiser into detached HTML. */
function copy(editor: MarkdownEditor): HTMLElement {
  return editor.action((ctx) => {
    const { doc, schema } = ctx.get(editorViewCtx).state;
    const holder = document.createElement("div");
    holder.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
    return holder;
  });
}
/** What paste makes of clipboard HTML: the schema's parser, and the images it found. */
function pastedImages(editor: MarkdownEditor, holder: HTMLElement): ProseNode[] {
  const images: ProseNode[] = [];
  editor.action((ctx) => {
    const parsed = ProseDOMParser.fromSchema(ctx.get(editorViewCtx).state.schema).parse(holder);
    parsed.descendants((node) => {
      if (node.type.name === "image") images.push(node);
    });
  });
  return images;
}

// Written as inputs and outputs, so the list is the documentation of what the
// editor rewrites on the first edit (composer spec §11.8) and a regression guard.
const unchanged: Record<string, string> = {
  "heading and paragraph": "# Title\n\nSome text with **bold**, _emphasis_ and `code`.\n",
  "dash list, nested": "- one\n- two\n  - nested\n",
  "ordered list": "1. a\n2. b\n3. c\n",
  "task list": "- [ ] todo\n- [x] done\n",
  "code fence with language": "```ts\nconst a = 1;\n```\n",
  "link": "[site](https://example.com)\n",
  "link with title": "[site](https://example.com \"the title\")\n",
  "autolink": "<https://example.com>\n",
  "image": "![alt text](/a.png)\n",
  "image with title": "![alt](/a.png \"cap\")\n",
  "image inside a paragraph": "text ![alt](/a.png) more\n",
  "blockquote": "> quoted\n> more\n",
  "rule": "before\n\n---\n\nafter\n",
  "html block": "<div class=\"note\">hello</div>\n\nafter\n",
  "inline html": "text <kbd>Ctrl</kbd> more\n",
  "footnote": "text[^1]\n\n[^1]: the note\n",
  "CJK text": "# 標題\n\n這是**粗體**，還有`程式碼`。\n",
  // Written as `\[\[x]]` until the wikilink became a node of its own (daily-driver spec §4): no link at all after a save.
  "a wikilink": "see [[Other Page]] here\n",
  "a wikilink with a heading and an alias": "see [[Other Page#Setup|the setup]] here\n",
};
const rewritten: Record<string, [input: string, output: string]> = {
  "star list becomes dash": ["* one\n* two\n", "- one\n- two\n"],
  "table separator is shortened": ["| a | b |\n|---|---|\n| 1 | 2 |\n", "| a | b |\n| - | - |\n| 1 | 2 |\n"],
  "two trailing spaces become a backslash break": ["line one  \nline two\n", "line one\\\nline two\n"],
  "setext heading becomes ATX": ["Title\n=====\n\ntext\n", "# Title\n\ntext\n"],
  "a redundant escape is dropped": ["a and 1\\. not a list\n", "a and 1. not a list\n"],
  "a star rule becomes dashes": ["a\n\n***\n\nb\n", "a\n\n---\n\nb\n"],
  // mdast-util-to-markdown 2.1.2 (the locked version) escapes every underscore in text; 2.1.3 keeps one between two letters (與_斜體\_，).
  "underscores in text are escaped, including one between CJK letters": ["與_斜體_，\n", "與\\_斜體\\_，\n"],
  // The six writings the 2026-09-29 verification record left unpinned (issue #77):
  // an aligned table has its cells padded (alignment survives); an indented code
  // block becomes fenced; a tilde fence becomes backticks; an ATX closing
  // sequence is dropped; reference links and images are inlined and their
  // definitions removed — the same inlining reference links already had.
  "an aligned table has its cells padded": ["| a   | b |\n|:----|----:|\n| 1   | 2 |\n", "| a  |  b |\n| :- | -: |\n| 1  |  2 |\n"],
  // Syntax of other tools that is text here, and so has its `[` escaped. It reads the same in the Hub — the
  // escape is not part of the text — but an exported file no longer means a callout or an embed to them.
  "a callout marker has its bracket escaped": ["> [!NOTE]\n> hi\n", "> \\[!NOTE]\n> hi\n"],
  "an embed has its brackets escaped": ["![[img.png]]\n", "!\\[\\[img.png]]\n"],
  "a [TOC] marker has its bracket escaped": ["[TOC]\n", "\\[TOC]\n"],
  // Held as a line break, which a table cell can only write as the tag (`table-cell-breaks.ts`).
  "a <br> between text in a table cell becomes <br />": ["| a |\n| - |\n| one<br>two |\n", "| a            |\n| ------------ |\n| one<br />two |\n"],
  "an indented code block becomes fenced": ["    const a = 1;\n", "```\nconst a = 1;\n```\n"],
  "a tilde fence becomes backticks": ["~~~ts\nconst a = 1;\n~~~\n", "```ts\nconst a = 1;\n```\n"],
  "an ATX closing sequence is dropped": ["## Title ##\n", "## Title\n"],
  "reference links are inlined and their definitions removed": [
    "see [site][ref] here\n\n[ref]: https://example.com\n",
    "see [site](https://example.com) here\n",
  ],
  // Reference images used to fail the open with EditorParseError (a lone one) or,
  // worse, vanish silently inside a paragraph. They now resolve like links.
  "reference images are inlined and their definitions removed": ["![alt][ref]\n\n[ref]: /a.png\n", "![alt](/a.png)\n"],
  "a reference image inside a paragraph is kept": ["text ![alt][ref] more\n\n[ref]: /a.png\n", "text ![alt](/a.png) more\n"],
  "duplicate image definitions keep the first destination": [
    "![alt][ref]\n\n[ref]: /first.png\n[ref]: /second.png\n",
    "![alt](/first.png)\n",
  ],
  "duplicate image definitions ignore identifier casing": [
    '![alt][REF]\n\n[ref]: /first.png "first"\n[REF]: /second.png "second"\n',
    '![alt](/first.png "first")\n',
  ],
};

describe("Markdown round trip through the editor", () => {
  it.each(Object.entries(unchanged))("leaves %s as it was", async (_name, markdown) => {
    const { editor } = await open(markdown);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it.each(Object.entries(rewritten))("%s", async (_name, [input, output]) => {
    const { editor } = await open(input);
    expect(editor.getMarkdown()).toBe(output);
  });

  it("opens an image that has no title (Milkdown 7.22 throws on it without the patch)", async () => {
    const { editor } = await open("intro\n\n![no title](/a.png)\n\noutro\n");
    expect(editor.getMarkdown()).toBe("intro\n\n![no title](/a.png)\n\noutro\n");
  });
});

describe("parsedIntact", () => {
  it("rejects only an empty output from a non-empty document", () => {
    expect(parsedIntact("# Title\n", "")).toBe(false);
    expect(parsedIntact("# Title\n", "  \n")).toBe(false);
    expect(parsedIntact("# Title\n", "# Title\n")).toBe(true);
    expect(parsedIntact("", "")).toBe(true);
    expect(parsedIntact("  \n", "")).toBe(true);
  });
});

describe("per-image layout", () => {
  const layout = "<!-- kh-image width=60% align=center -->";

  it("keeps captions independent of layout, alt, title and links in source and both clipboards", async () => {
    const first = '![Plan](/a.png "April")<!-- kh-image width=60% align=center caption=北側 %7C 範例 -->';
    const next = "![Other](/a.png)<!-- kh-image caption=圖二 -->";
    const markdown = "[" + first + "](/plan)" + next + "\n";
    const { root, editor } = await open(markdown);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    expect(Array.from(root.querySelectorAll("[data-kh-caption-text]"), el => el.textContent)).toEqual(["北側 | 範例", "圖二"]);
    const reader = document.createElement("div");
    reader.innerHTML = renderToStaticMarkup(createElement(MarkdownBase, { markdown }));
    for (const html of [copy(editor), reader]) {
      expect(pastedImages(editor, html).map(n => n.attrs)).toEqual([
        { src: "/a.png", alt: "Plan", title: "April", layout: "width=60% align=center", caption: "北側 | 範例" },
        { src: "/a.png", alt: "Other", title: "", layout: "", caption: "圖二" },
      ]);
      expect(ProseDOMParser.fromSchema(view.state.schema).parse(html).textContent).toBe("");
    }
    expect(editor.getMarkdown()).toBe(markdown);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    expect(editor.sourceOffset(markdown)).toBe(markdown.trimEnd().length);
  });

  it("preserves layout and a single-line caption when pasted HTML contains Unicode separators", async () => {
    const { editor } = await open("Text");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const html = document.createElement("div");
    const img = html.appendChild(document.createElement("img"));
    img.setAttribute("src", "/a.png");
    img.dataset.khLayout = "width=50% align=right";
    img.dataset.khCaption = "North\u2028West\u2029Point";
    const slice = ProseDOMParser.fromSchema(view.state.schema).parseSlice(html);
    view.dispatch(view.state.tr.replaceSelection(slice));
    const reopened = await open(editor.getMarkdown());
    const photo = reopened.root.querySelector("img[data-kh-src]")!;
    expect(photo.getAttribute("data-kh-layout")).toBe("width=50% align=right");
    expect(photo.getAttribute("data-kh-caption")).toBe("North West Point");
    expect(reopened.root.querySelector("[data-kh-caption-text]")?.textContent).toBe("North West Point");
  });

  it("serializes a caption as inert text, even in a table with a reference image", async () => {
    const { editor } = await open("| Photo |\n| - |\n| ![A][pic]<!-- kh-image caption=Old --> |\n\n[pic]: /a.png\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const caption = '🚲 --> [[Fake]] <img src=x> | 100% "new"';
    const tr = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === "image") tr.setNodeAttribute(pos, "caption", caption);
    });
    view.dispatch(tr);
    const saved = editor.getMarkdown();
    expect(saved).not.toMatch(/\[\[Fake\]\]|<img|--> .*-->/);
    expect(extractDocumentLinks(saved)).toEqual([]);
    const reopened = await open(saved);
    expect(reopened.root.querySelectorAll("td")).toHaveLength(1);
    expect(reopened.root.querySelector("[data-kh-caption-text]")?.textContent).toBe(caption);
    expect(reopened.editor.getMarkdown()).toBe(saved);
  });

  it("preserves the image, layout, surrounding link and wiki links across edits and clipboard", async () => {
    const first = '![Plan](/a.png "April")' + layout;
    const markdown = "Notes [[Guide]]\n\n[" + first + "](/plan)\n\n![Small](/a.png)\n";
    const { root, editor } = await open(markdown);
    const [plan, small] = root.querySelectorAll<HTMLImageElement>("img[data-kh-src]");
    expect(plan.style.width).toBe("60%");
    expect(plan.style.marginLeft).toBe("auto");
    expect(plan.style.marginRight).toBe("auto");
    expect(small.style.width).toBe("");
    expect(plan.closest("a")?.getAttribute("href")).toBe("/plan");
    const pasted = pastedImages(editor, copy(editor));
    expect(pasted[0].attrs).toMatchObject({ src: "/a.png", alt: "Plan", title: "April", layout: "width=60% align=center" });
    expect(pasted[1].attrs).toMatchObject({ src: "/a.png", title: "", layout: "" });
    type(editor, "New ");
    expect(editor.getMarkdown()).toBe("New " + markdown);
    expect(extractDocumentLinks(editor.getMarkdown())).toEqual(extractDocumentLinks(markdown));
  });

  it("includes the metadata in source caret mapping and resolves image references", async () => {
    const image = "![Plan][id]" + layout;
    const markdown = image + "\n\n[id]: /a.png\n";
    const { editor } = await open(markdown);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(editor.sourceOffset(markdown)).toBe(image.length);
    expect(editor.getMarkdown()).toBe("![Plan](/a.png)" + layout + "\n");
  });

  it("keeps neighboring layouts independent in tables, lists and toggles", async () => {
    const pair = "![Plan](/a.png)" + layout + "![Map](/a.png)<!-- kh-image width=auto align=right -->";
    const { editor, root } = await open("Intro\n\n| Photo |\n| - |\n| " + pair + " |\n\n- " + pair +
      "\n\n<details open>\n<summary>Photos</summary>\n\n" + pair + "\n\n</details>\n");
    type(editor, "New ");
    expect(editor.getMarkdown().split(pair)).toHaveLength(4);
    expect(root.querySelectorAll('img[data-kh-layout="width=60% align=center"]')).toHaveLength(3);
    expect(root.querySelectorAll('img[data-kh-layout="width=auto align=right"]')).toHaveLength(3);
  });

  it("rejects a pasted style or malformed layout and continues blocking external URLs", async () => {
    const { editor } = await open("![Plan](https://outside.test/x.png)" + layout + "\n");
    const holder = copy(editor);
    const img = holder.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("");
    img.setAttribute("style", "width:90%;position:fixed");
    img.setAttribute("data-kh-layout", "width=90% align=center;position:fixed");
    expect(pastedImages(editor, holder)[0].attrs.layout).toBe("");
  });

  it("keeps layout and titles when pasting from the reader and rejects shared asset grants", async () => {
    const { editor } = await open("Draft\n");
    const src = "/api/assets/0199f000-0000-7000-8000-000000000011";
    const markdown = '![Plan](' + src + ' "April")' + layout + "\n\n[![Map](" + src + ")" + layout + "](/map)";
    const holder = document.createElement("div");
    holder.innerHTML = renderToStaticMarkup(createElement(MarkdownBase, { markdown }));
    expect(pastedImages(editor, holder).map(image => image.attrs)).toEqual([
      { src, alt: "Plan", title: "April", layout: "width=60% align=center", caption: "" },
      { src, alt: "Map", title: "", layout: "width=60% align=center", caption: "" },
    ]);
    holder.innerHTML = renderToStaticMarkup(createElement(MarkdownBase, { markdown, sharedImages: { token: "shared" } }));
    expect(pastedImages(editor, holder)).toEqual([]);
  });
});

describe("images follow the reader's policy", () => {
  it("matches the reader's anchors for image headings and their duplicates", async () => {
    const { root } = await open("## Results ![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)\n\n## Results Chart\n");
    expect([...root.querySelectorAll("h2")].map(heading => heading.id)).toEqual(["results-chart", "results-chart-1"]);
  });

  it("does not steal a later heading's anchor when an image follows a wikilink", async () => {
    const { root } = await open("## [[Intro]] ![Chart](/ok.png)\n\n## Chart\n");
    expect([...root.querySelectorAll("h2")].map(heading => heading.id)).toEqual(["intro-chart", "chart"]);
  });

  it.each(["block", "multiple blocks", "fence", "inline", "backticks"])("retains images through code formatting (%s)", async kind => {
    const image = "![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)";
    const { editor } = await open("Start\n\nCaption " + image + " end\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const start = view.state.doc.firstChild!.nodeSize + 1;
    const end = view.state.doc.content.size - 1;
    if (kind === "fence" || kind === "backticks") {
      const fence = kind === "fence";
      view.dispatch(view.state.tr.insertText(fence ? "```" : "`", start));
      const at = fence ? start + 3 : end + 1;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
      const text = fence ? " " : "`";
      const typed = () => view.state.tr.insertText(text, at);
      if (!view.someProp("handleTextInput", handler => handler(view, at, at, text, typed))) view.dispatch(typed());
    } else {
      const inline = kind === "inline";
      const from = kind === "multiple blocks" ? 1 : start;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, kind === "block" ? from : end)));
      view.dom.dispatchEvent(new KeyboardEvent("keydown", {
        key: inline ? "e" : "c", ctrlKey: true, altKey: !inline, bubbles: true, cancelable: true,
      }));
    }
    expect(editor.getMarkdown()).toContain(image);
    expect(editor.getMarkdown()).toContain("Caption");
  });

  it("still allows code shortcut conversions in text-only blocks", async () => {
    const { editor } = await open("Plain\n\n![Chart](/ok.png)\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
    expect(view.state.doc.firstChild!.type.name).toBe("code_block");
    expect(editor.getMarkdown()).toContain("![Chart](/ok.png)");
  });

  it("gives a refused source an empty src, keeps an allowed one, and never edits the document", async () => {
    const markdown = "![x](https://evil.example/a.png) ![y](/ok.png)\n";
    const { root, editor } = await open(markdown);
    const sources = [...root.querySelectorAll("img")].map((image) => image.getAttribute("src")).filter((src) => src !== null);
    expect(sources).toEqual(["", "/ok.png"]);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it("keeps a refused source through copy and paste inside the editor", async () => {
    const { editor } = await open("![x](https://evil.example/a.png)\n");
    const images = pastedImages(editor, copy(editor));
    expect(images.map((image) => image.attrs.src)).toEqual(["https://evil.example/a.png"]);
  });

  it("still gives the copied element an empty src, and carries the real source only in data-kh-src", async () => {
    const { root, editor } = await open("![x](https://evil.example/a.png) ![y](/ok.png)\n");
    const copied = [...copy(editor).querySelectorAll("img")];
    expect(copied.map((image) => image.getAttribute("src"))).toEqual(["", "/ok.png"]);
    expect(copied.map((image) => image.getAttribute("data-kh-src"))).toEqual(["https://evil.example/a.png", "/ok.png"]);
    const live = [...root.querySelectorAll("img")].map((image) => image.getAttribute("src")).filter((src) => src !== null);
    expect(live).toEqual(["", "/ok.png"]);
  });

  it("reads an image pasted from elsewhere from its src, as before", async () => {
    const { editor } = await open("text\n");
    const holder = document.createElement("div");
    holder.innerHTML = '<p><img src="/plain.png" alt="a"></p>';
    const [image] = pastedImages(editor, holder);
    expect(image.attrs).toEqual({ src: "/plain.png", alt: "a", title: "a", layout: "", caption: "" });
  });

  it("keeps surrounding text when pasted HTML includes grant URLs and embedded images", async () => {
    const { editor } = await open("text\n");
    const asset = "0199f000-0000-7000-8000-000000000011";
    const grant = "/s/7c2f36f0-70a5-47bb-8772-b751510b7d88/assets/" + asset;
    const holder = document.createElement("div");
    holder.innerHTML = `<p>Before<img src="${grant}"><img src="${location.origin}${grant}?d=${asset}">
      <img src="" data-kh-src="data:image/png;base64,iVBORw0KGgo="><img src="blob:${location.origin}/photo">After</p>`;
    editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      const pasted = ProseDOMParser.fromSchema(view.state.schema).parse(holder);
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, pasted.content));
    });
    expect(editor.getMarkdown().trim()).toMatch(/^Before\s*After$/);
  });

  it("restores the canonical asset path when a browser absolutizes the clipboard URL", async () => {
    const { editor } = await open("text\n");
    const path = "/api/assets/0199f000-0000-7000-8000-000000000011";
    const holder = document.createElement("div");
    holder.innerHTML = `<p><img src="${location.origin}${path}"><img src="https://elsewhere.invalid${path}"></p>`;
    expect(pastedImages(editor, holder).map(node => node.attrs.src)).toEqual([path, `https://elsewhere.invalid${path}`]);
  });

  it.each([
    '<img src="data:image/png;base64,AAAA">',
    '<p><img src="data:image/png;base64,AAAA"></p><p><img src="data:image/png;base64,BBBB"></p>',
    '<p><img src="/s/7c2f36f0-70a5-47bb-8772-b751510b7d88/assets/0199f000-0000-7000-8000-000000000011"></p>',
  ])("does not delete the selection when the only pasted image is refused (%s)", async html => {
    const { editor } = await open("Keep this paragraph.\n");
    editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 10)));
      view.pasteHTML(html, new Event("paste") as ClipboardEvent);
    });
    expect(editor.getMarkdown()).toBe("Keep this paragraph.\n");
  });
});

describe("what counts as an edit", () => {
  it("is nothing at open, and typing the moment it happens", async () => {
    const { editor, calls } = await open("# T\n\ntext\n");
    await settle();
    expect(calls.edits).toBe(0);
    expect(calls.markdown).toEqual([]);
    type(editor, "Z");
    expect(calls.edits).toBe(1);
  });

  it("is not a caret move or a focus", async () => {
    const { editor, calls } = await open("# T\n\ntext\n");
    editor.focusStart();
    await settle();
    expect(calls.edits).toBe(0);
  });

  it("is not replacing the whole document, which also emits no Markdown", async () => {
    const { editor, calls } = await open("# T\n");
    editor.replaceMarkdown("# New\n\nreplaced\n");
    await settle();
    expect(calls.edits).toBe(0);
    expect(calls.markdown).toEqual([]);
    expect(editor.getMarkdown()).toBe("# New\n\nreplaced\n");
  });

  it("is not opening and focusing any document of the corpus", async () => {
    const corpus: [name: string, markdown: string][] = [
      ...Object.entries(unchanged),
      ...Object.entries(rewritten).map(([name, [input]]): [string, string] => [name, input]),
    ];
    const sessions: { name: string; calls: { edits: number; markdown: string[] } }[] = [];
    for (const [name, markdown] of corpus) {
      const { editor, calls } = await open(markdown);
      editor.focusStart();
      sessions.push({ name, calls });
    }
    await settle();
    expect(sessions.filter(({ calls }) => calls.edits > 0).map(({ name }) => name)).toEqual([]);
    expect(sessions.filter(({ calls }) => calls.markdown.length > 0).map(({ name }) => name)).toEqual([]);
  });
});

describe("output", () => {
  it("leaves serialization to the document autosave queue when no output listener is requested", async () => {
    const { editor, calls } = await open("Start", { onMarkdown: undefined });
    const serialize = editor.action(ctx => {
      const spy = vi.fn(ctx.get(serializerCtx));
      ctx.set(serializerCtx, spy);
      return spy;
    });
    for (const letter of "日本語中文") type(editor, letter);
    await settle();
    expect(calls.edits).toBe(5);
    expect(serialize).not.toHaveBeenCalled();
    expect(editor.getMarkdown()).toContain("文中語本日Start");
    expect(serialize).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["中文", true, 13],
    ["日本語", false, 229],
  ] as const)("leaves candidate keys to the IME for %s", async (text, isComposing, keyCode) => {
    const { editor, root } = await open("- [ ] " + text);
    root.setAttribute("data-tab-stays", "");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    for (const key of ["Enter", "Tab", "Escape", "Backspace"]) {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, isComposing, keyCode, ctrlKey: key === "Enter" });
      view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(editor.getMarkdown().trim()).toBe("- [ ] " + text);
  });

  it("is debounced after a change, and always available right away", async () => {
    const { editor, calls } = await open("# T\n");
    type(editor, "Z");
    expect(calls.markdown).toEqual([]);
    expect(editor.getMarkdown()).toBe("# ZT\n");
    await settle();
    expect(calls.markdown).toEqual(["# ZT\n"]);
  });

  it("emits nothing when typing is reverted inside the debounce (issue #65)", async () => {
    const initial = "# T\n";
    const { editor, calls } = await open(initial);
    type(editor, "Z");
    backspace(editor);
    await settle();
    expect(calls.edits).toBe(2);
    expect(calls.markdown).toEqual([]);
    // Nothing will release `touched` on the composer's behalf: the flush and
    // the source path must compare the flushed content with the initial one.
    expect(editor.getMarkdown()).toBe(initial);
    expect(matchesInitial({ markdown: editor.getMarkdown(), title: "T" }, { markdown: initial, title: "T" })).toBe(true);
  });

  it("delivers the settled value once after a forced read, equal to what the read returned", async () => {
    const { editor, calls } = await open("# T\n");
    type(editor, "Z");
    const flushed = editor.getMarkdown();
    await settle();
    expect(flushed).toBe("# ZT\n");
    expect(calls.markdown).toEqual([flushed]);
  });

  it("leaves no emission behind when the document is replaced while an edit is pending", async () => {
    const { editor, calls } = await open("# T\n");
    type(editor, "Z");
    editor.replaceMarkdown("# Other\n");
    await settle();
    expect(calls.markdown).toEqual([]);
    expect(editor.getMarkdown()).toBe("# Other\n");
  });

  it("drops a pending emission that a change the listener does not see has made stale", async () => {
    const { editor, calls } = await open("# T\n");
    type(editor, "Z");
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.insertText("Q", 1).setMeta("addToHistory", false));
    });
    await settle();
    expect(editor.getMarkdown()).toBe("# QZT\n");
    expect(calls.markdown).toEqual([]);
  });

  it("delivers an edit made after a replacement as usual", async () => {
    const { editor, calls } = await open("# T\n");
    type(editor, "Z");
    editor.replaceMarkdown("# Other\n");
    type(editor, "Y");
    await settle();
    expect(calls.markdown).toEqual(["# YOther\n"]);
  });
});

describe("a failed open", () => {
  function attach() {
    const root = document.createElement("div");
    document.body.appendChild(root);
    return root;
  }
  const create = (root: HTMLElement, overrides: Partial<EditorOptions> = {}) =>
    createMarkdownEditor({
      root,
      markdown: "text\n",
      className: "kh-editor",
      ariaLabel: "Content",
      editable: true,
      onUserEdit: () => {},
      onMarkdown: () => {},
      allowImage: () => true,
      ...overrides,
    });

  it("throws EditorParseError and leaves nothing mounted when a non-empty document parses to nothing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = attach();
    // Without the title fix a title-less image makes Milkdown's parse throw, which it logs and turns into an empty document.
    const failure = create(root, { markdown: "![no title](/a.png)\n", configure: (ctx) => ctx.update(remarkPluginsCtx, () => []) });
    await expect(failure).rejects.toBeInstanceOf(EditorParseError);
    expect(root.querySelector(".ProseMirror")).toBeNull();
    errors.mockRestore();
  });

  it("destroys the half-built editor when the first read throws, and rethrows that error", async () => {
    const root = attach();
    const failure = create(root, {
      configure: (ctx) =>
        ctx.get(listenerCtx).mounted((mounted) =>
          mounted.set(serializerCtx, () => {
            throw new Error("serialiser failed");
          }),
        ),
    });
    await expect(failure).rejects.toThrow("serialiser failed");
    expect(root.querySelector(".ProseMirror")).toBeNull();
  });

  it("does not swallow a failure of create()", async () => {
    const failure = create(attach(), {
      configure: () => {
        throw new Error("configure failed");
      },
    });
    await expect(failure).rejects.toThrow("configure failed");
  });
});

describe("a failed replacement", () => {
  // A lone link reference definition is Markdown the editor makes nothing of: remark reads a
  // `definition` node, and Milkdown has no node for it, so the document comes out empty.
  it("throws EditorParseError when non-empty Markdown replaces to nothing", async () => {
    const { editor } = await open("start\n");
    expect(() => editor.replaceMarkdown("[a]: https://example.com\n")).toThrow(EditorParseError);
  });

  it("accepts an empty document, which is not a failure", async () => {
    const { editor } = await open("start\n");
    editor.replaceMarkdown("");
    expect(editor.getMarkdown().trim()).toBe("");
  });
});

describe("the editable element", () => {
  it("carries the classes and the name it was given, and can be locked and unlocked", async () => {
    const { root, editor } = await open("text\n", { editable: false });
    const element = root.querySelector(".ProseMirror");
    expect(element?.classList.contains("kh-editor")).toBe(true);
    expect(element?.getAttribute("aria-label")).toBe("Content");
    expect(element?.getAttribute("role")).toBe("textbox");
    expect(element?.getAttribute("contenteditable")).toBe("false");
    editor.setEditable(true);
    expect(element?.getAttribute("contenteditable")).toBe("true");
    expect(element?.getAttribute("spellcheck")).toBe("false");
  });
});

describe("⌘/Ctrl Enter belongs to the form", () => {
  // ProseMirror binds Mod-Enter to "exit the code block / table", which inserts an empty
  // paragraph (written out as `<br />`) before the form's save could read the document.
  it.each([
    ["a code block", "```js\nconst a = 1;\n```\n\nafter\n", "const"],
    ["a table cell", "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n", "1"],
  ])("changes nothing in %s, and still lets the key reach the form", async (_where, markdown, inside) => {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      const { editor, calls } = await open(markdown);
      const reachedForm = vi.fn();
      document.addEventListener("keydown", reachedForm);
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...modifier });
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        let caret = 0;
        view.state.doc.descendants((node, pos) => {
          if (!caret && node.isText && node.text?.includes(inside)) caret = pos + 1;
        });
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
        view.dom.focus();
        view.dom.dispatchEvent(event);
      });
      document.removeEventListener("keydown", reachedForm);
      expect(editor.getMarkdown()).toBe(markdown);
      expect(calls.edits).toBe(0);
      expect(reachedForm).toHaveBeenCalledOnce();
    }
  });
});

describe("a line break inside a table cell", () => {
  // Markdown cannot hold a line ending inside a table row, so the serialiser wrote a break there
  // as a space: the line a person broke with Shift+Enter came back joined. `<br />` is how a cell
  // holds one, and what the reader shows as a break.
  const table = (cell: string) => `| a |\n| - |\n| ${cell} |\n`;
  const cellOf = (markdown: string) => markdown.trimEnd().split("\n").at(-1)!.replace(/^\|\s*|\s*\|$/g, "");
  const nodesIn = (editor: MarkdownEditor) =>
    editor.action((ctx) => {
      const names: string[] = [];
      ctx.get(editorViewCtx).state.doc.descendants((node) => { names.push(node.type.name); });
      return names;
    });

  it("keeps the break a pasted table brings", async () => {
    const { editor } = await open("x\n");
    // What paste makes of clipboard HTML: the schema's parser.
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const holder = document.createElement("div");
      holder.innerHTML = "<table><tr><th>a</th></tr><tr><td>one<br>two</td></tr></table>";
      const pasted = ProseDOMParser.fromSchema(view.state.schema).parse(holder);
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, pasted.content));
    });
    expect(nodesIn(editor)).toContain("hardbreak");
    expect(cellOf(editor.getMarkdown())).toBe("one<br />two");
  });

  /** Shift+Enter at the end of the text `after`, as the keyboard sends it. */
  function shiftEnter(editor: MarkdownEditor, after: string) {
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let caret = 0;
      view.state.doc.descendants((node, pos) => {
        const at = node.isText ? (node.text ?? "").indexOf(after) : -1;
        if (!caret && at >= 0) caret = pos + at + after.length;
      });
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
      view.dom.focus();
      view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }));
    });
  }
  /** The command scrolls the caret into view, which asks for a layout jsdom does not have. */
  function withLayout() {
    const undo = [Range.prototype, Element.prototype].flatMap((proto) =>
      (["getClientRects", "getBoundingClientRect"] as const).map((name) => {
        const had = Object.getOwnPropertyDescriptor(proto, name);
        Object.defineProperty(proto, name, { configurable: true, value: () => (name === "getClientRects" ? [new DOMRect()] : new DOMRect()) });
        return () => (had ? Object.defineProperty(proto, name, had) : Reflect.deleteProperty(proto, name));
      }),
    );
    onTestFinished(() => undo.forEach((restore) => restore()));
  }

  it("breaks the line on Shift+Enter", async () => {
    withLayout();
    const { editor } = await open(table("onetwo"));
    shiftEnter(editor, "one");
    expect(cellOf(editor.getMarkdown())).toBe("one<br />two");
  });

  it("keeps the table a table when Shift+Enter is pressed twice at the end of a cell", async () => {
    withLayout();
    const { editor } = await open(`| a | b |\n| - | - |\n| one | two |\n\nafter\n`);
    shiftEnter(editor, "one");
    shiftEnter(editor, "one");
    const names = nodesIn(editor);
    expect(names.filter((name) => name === "table")).toHaveLength(1);
    expect(names.filter((name) => name === "table_cell")).toHaveLength(2);
    expect(editor.getMarkdown()).toBe("| a   | b   |\n| --- | --- |\n| one | two |\n\nafter\n");
  });

  it("does not keep breaks typed at the end of a cell", async () => {
    withLayout();
    const { editor } = await open(table("one"));
    shiftEnter(editor, "one");
    shiftEnter(editor, "one");
    shiftEnter(editor, "one");
    expect(nodesIn(editor).filter((name) => name === "hardbreak")).toHaveLength(3);
    expect(cellOf(editor.getMarkdown())).toBe("one");
  });

  it("keeps an empty line between two lines of a cell", async () => {
    withLayout();
    const { editor } = await open(table("onetwo"));
    shiftEnter(editor, "one");
    shiftEnter(editor, "one");
    expect(cellOf(editor.getMarkdown())).toBe("one<br /><br />two");
  });

  it("still makes no break in a code block", async () => {
    withLayout();
    const { editor } = await open("```\nonetwo\n```\n");
    shiftEnter(editor, "one");
    expect(nodesIn(editor)).not.toContain("hardbreak");
  });

  it.each([["<br>"], ["<br/>"], ["<br />"], ["<BR>"]])("holds a %s written in a cell as a break, not as text", async (tag) => {
    const { editor } = await open(table(`one${tag}two`));
    const names = nodesIn(editor);
    expect(names).toContain("hardbreak");
    expect(names).not.toContain("html");
    expect(cellOf(editor.getMarkdown())).toBe("one<br />two");
  });

  it("writes a document it saved back unchanged", async () => {
    const saved = table("one<br />two<br />three");
    const { editor } = await open(saved);
    expect(editor.getMarkdown()).toBe(saved.replace("| a |\n| - |", "| a                       |\n| ----------------------- |"));
  });

  it("keeps a <br> that ends a cell: as a break it would be dropped on the way out", async () => {
    const { editor } = await open(table("one<br>"));
    expect(cellOf(editor.getMarkdown())).toBe("one<br>");
  });

  it("still holds a cell that is only a <br> as an empty cell", async () => {
    const { editor } = await open(table("<br />"));
    expect(nodesIn(editor)).not.toContain("hardbreak");
    expect(cellOf(editor.getMarkdown())).toBe("");
  });

  it.each([
    ["a break in a paragraph", "one\\\ntwo\n"],
    ["a <br> in a paragraph", "one<br>two\n"],
  ])("leaves %s as it was written", async (_name, markdown) => {
    const { editor } = await open(markdown);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it("leaves other HTML in a cell as it was written", async () => {
    const { editor } = await open(table("one<u>two</u>"));
    expect(cellOf(editor.getMarkdown())).toBe("one<u>two</u>");
  });
});

describe("reopening an inline document", () => {
  it("reuses only validated content for the same reader and note, with fresh history", async () => {
    const markdown = "## Title\n\n**One** and [[Two]].\n\n" + "Paragraph.\n\n".repeat(120);
    const parse = vi.fn(() => undefined);
    const options = {
      onMarkdown: undefined,
      initialDocumentKey: "reader:note",
      configure: (ctx) => ctx.update(remarkPluginsCtx, plugins => [...plugins, { plugin: () => parse, options: {} }]),
    } satisfies Partial<EditorOptions>;
    const first = await open(markdown, options);
    const initial = first.editor.getMarkdown();
    expect(parse).toHaveBeenCalled();
    first.editor.replaceMarkdown("An unsaved change.");
    parse.mockClear();
    const second = await open(markdown, options);
    expect(second.editor.getMarkdown()).toBe(initial);
    expect(parse).not.toHaveBeenCalled();
    expect(second.calls.edits).toBe(0);
    await open(markdown, { ...options, initialDocumentKey: "other:note" });
    expect(parse).toHaveBeenCalled();
    parse.mockClear();
    const changed = await open(markdown + "New revision", options);
    expect(parse).toHaveBeenCalled();
    expect(changed.editor.getMarkdown()).toContain("New revision");
  });
});

it("opens large worker-parsed documents using the editor's transforms and preserves later commands", async () => {
  const { parseMarkdown } = await import("@/shared/markdown/parse");
  const markdown = "# Start\n\n[[Target]] and **bold**\n\n- [x] test\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n" + "A long line. ".repeat(1000);
  const direct = await open(markdown, { onMarkdown: undefined });
  const terminate = vi.fn();
  vi.stubGlobal("Worker", class {
    onmessage?: (message: { data: unknown }) => void;
    postMessage(text: string) { this.onmessage?.({ data: parseMarkdown(text) }); }
    terminate = terminate;
  });
  try {
    const prepared = await open(markdown, { onMarkdown: undefined, initialDocumentKey: "worker-test" });
    expect(terminate).toHaveBeenCalledOnce();
    expect(prepared.editor.getMarkdown()).toBe(direct.editor.getMarkdown());
    const takeOpening = () => ({ markdown, pending: Promise.resolve(parseMarkdown(markdown)) });
    const early = await open(markdown, { onMarkdown: undefined, initialDocumentKey: "preloaded", takeOpening });
    expect(early.editor.getMarkdown()).toBe(direct.editor.getMarkdown());
    expect(terminate).toHaveBeenCalledOnce();
    const draft = await open(markdown + " Draft", { onMarkdown: undefined, initialDocumentKey: "recovered", takeOpening });
    expect(draft.editor.getMarkdown()).toContain("Draft");
    expect(terminate).toHaveBeenCalledTimes(2);
    prepared.editor.replaceMarkdown("Second **page**");
    expect(prepared.editor.getMarkdown()).toContain("Second **page**");
  } finally { vi.unstubAllGlobals(); }
});

it("keeps whole-document transforms and nested blocks across opening batches", async () => {
  const { parseMarkdown } = await import("@/shared/markdown/parse");
  const blocks = Array.from({ length: 180 }, (_, i) => i % 32 === 31
    ? "- first\n  - nested **item**\n- last"
    : "Paragraph " + i + " with [[Target]] and **strong** text. ".repeat(3));
  const markdown = blocks.join("\n\n");
  const direct = await open(markdown, { onMarkdown: undefined });
  const prepared = await open(markdown, {
    onMarkdown: undefined, initialDocumentKey: "batched-opening",
    takeOpening: () => ({ markdown, pending: Promise.resolve(parseMarkdown(markdown)) }),
  });
  expect(prepared.editor.getMarkdown()).toBe(direct.editor.getMarkdown());
});

it("lets navigation cancel a long opening at a browser yield without publishing a partial document", async () => {
  const { parseMarkdown } = await import("@/shared/markdown/parse");
  const markdown = Array.from({ length: 200 }, (_, i) => "Paragraph " + i + " with some text. ".repeat(5)).join("\n\n");
  const tree = parseMarkdown(markdown);
  const navigation = new AbortController();
  const nextTask = vi.fn(async () => navigation.abort());
  vi.stubGlobal("scheduler", { yield: nextTask });
  // Cross the work budget deterministically, even on a fast test runner.
  let elapsed = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => elapsed += 16);
  try {
    await expect(open(markdown, {
      onMarkdown: undefined, initialDocumentKey: "cancelled-opening", openingSignal: navigation.signal,
      takeOpening: () => ({ markdown, pending: Promise.resolve(tree) }),
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(nextTask).toHaveBeenCalled();
    expect(document.querySelector(".kh-editor")).toBeNull();
  } finally {
    clock.mockRestore();
    vi.unstubAllGlobals();
  }
});

describe("incremental autosave snapshots", () => {
  const prose = Array.from({ length: 125 }, (_, i) => i % 9
    ? "Review **version " + i + "** and [details](https://example.org) with `code`."
    : "## Repeated heading").join("\n\n");

  async function setup(markdown: string) {
    const { editor } = await open(markdown, { onMarkdown: undefined, initialDocumentKey: "snapshots:" + markdown.length });
    const { view, serialize, full } = editor.action(ctx => {
      const full = ctx.get(serializerCtx);
      const serialize = vi.fn(full);
      ctx.set(serializerCtx, serialize);
      return { view: ctx.get(editorViewCtx), serialize, full };
    });
    return { editor, view, serialize, full: () => full(view.state.doc) };
  }

  it("serializes only changed text blocks while matching the whole document byte for byte", async () => {
    const { editor, view, serialize, full } = await setup(prose);
    const headings = editor.headingKey();
    view.dispatch(view.state.tr.insertText("我的 🦆 #", view.state.doc.child(0).nodeSize + 1));
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize.mock.calls.map(([doc]) => doc.childCount)).toEqual([1]);
    expect(editor.headingKey()).toBe(headings);
    view.dispatch(view.state.tr.insertText("Title ", 1).insertText("new ", view.state.doc.content.size - 2));
    expect(editor.getMarkdown()).toBe(full());
    expect(editor.headingKey()).not.toBe(headings);
    // Milkdown regenerates the ids of the repeated headings after a rename.
    expect(serialize.mock.calls[1][0].childCount).toBeLessThanOrEqual(15);
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize).toHaveBeenCalledTimes(2);
  });

  it("keeps cold and replaced long notes byte-identical, including links across batch boundaries", async () => {
    const lines = Array.from({ length: 1001 }, (_, i) => i % 48 === 0
      ? "# Heading " + i
      : "Paragraph **" + i + "** with [source](notes.md) and `code`.");
    const { editor, view, serialize, full } = await setup(lines.join("\n\n"));
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize).not.toHaveBeenCalled();
    editor.replaceMarkdown(lines.reverse().join("\n\n"));
    serialize.mockClear();
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize.mock.calls.length).toBeGreaterThan(1);
    expect(serialize.mock.calls.every(([doc]) => doc.childCount < view.state.doc.childCount)).toBe(true);

    // A wiki node requires the ordinary whole-document path.
    lines[48] = "[[Planning|Next]]";
    editor.replaceMarkdown(lines.join("\n\n"));
    const saved = editor.getMarkdown();
    expect(saved).toBe(full());
    expect(extractDocumentLinks(saved).filter(link => link.kind === "WIKI")).toMatchObject([{ target: "Planning", display: "Next" }]);
  });

  it("leaves joins and blank lines to the full serializer for complex documents", async () => {
    const { editor, view, serialize, full } = await setup(prose + "\n\n- item\n- [ ] task\n\n> quote\n\n[[Wiki]]\n\n\n");
    type(editor, "A");
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize.mock.calls[0][0]).toBe(view.state.doc);
  });

  it("yields between batches after bulk insertion and never publishes an interrupted snapshot", async () => {
    const { editor, view, serialize, full } = await setup("A");
    editor.replaceMarkdown(prose);
    serialize.mockClear();
    const preparing = editor.prepareSnapshot!(() => true);
    expect(serialize).toHaveBeenCalledTimes(1);
    type(editor, "Changed");
    await preparing;
    expect(serialize).toHaveBeenCalledTimes(1);
    expect(editor.getMarkdown()).toBe(full());
    expect(editor.getMarkdown()).toContain("Changed");

    editor.replaceMarkdown(prose + "\n\nLast.");
    serialize.mockClear();
    await editor.prepareSnapshot!(() => true);
    expect(serialize.mock.calls.length).toBeGreaterThan(1);
    expect(serialize.mock.calls.every(([doc]) => doc.childCount < view.state.doc.childCount)).toBe(true);
    serialize.mockClear();
    expect(editor.getMarkdown()).toBe(full());
    expect(serialize).not.toHaveBeenCalled();
  });
});

describe("dragging an image in the rendered note", () => {
  const photo = '[![One](/a.png "May")<!-- kh-image width=50% align=center caption=North -->](/map)';
  const other = "![Two](/a.png)";
  const markdown = photo + "\n\nBetween\n\n" + other + "\n";

  it("moves one standalone photo and link after another without leaving an empty paragraph", async () => {
    const { root, editor } = await open(markdown);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const source = root.querySelector("img[alt=One]")!;
    const end = view.state.doc.content.size - 1;
    vi.spyOn(view, "posAtCoords").mockReturnValue({ pos: end, inside: end - 1 });
    const move = editor.prepareImageMove(source);
    expect(move?.drop({ left: 1, top: 1 }, false)).toBe(true);
    expect(editor.getMarkdown()).toBe("Between\n\n" + other + "\n\n" + photo + "\n");
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  const block = "<!-- kh-block-00000000-0000-0000-0000-000000000001 -->";
  const anotherBlock = "<!-- kh-block-00000000-0000-0000-0000-000000000002 -->";

  it.each(["LeftRight", ""])("keeps an image block's copied link in an unlinked destination %j and on undo", async text => {
    const original = block + "\n\n" + photo + (text ? "\n\n" + text : "") + "\n";
    const { root, editor } = await open(original);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    if (!text) view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
    const pos = view.state.doc.firstChild!.nodeSize + 1 + (text ? 4 : 0);
    vi.spyOn(view, "posAtCoords").mockReturnValue({ pos, inside: -1 });
    const move = editor.prepareImageMove(root.querySelector("img[alt=One]")!)!;
    expect(move.drop({ left: 10, top: 10 }, false)).toBe(true);
    const result = editor.getMarkdown();
    expect(result.trim()).toBe(block + "\n\n" + text.slice(0, 4) + photo + text.slice(4));
    const reopened = await open(result);
    expect(reopened.root.querySelector("p[id^=kh-block-] img[alt=One]")).not.toBeNull();
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(editor.getMarkdown().trim()).toBe(original.trim());
  });

  it("refuses to merge two block links, but can move their paragraphs past each other", async () => {
    const original = block + "\n\n" + photo + "\n\n" + anotherBlock + "\n\nText\n";
    const { root, editor } = await open(original);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const end = view.state.doc.content.size - 1;
    vi.spyOn(view, "coordsAtPos").mockReturnValue({ left: 10, right: 10, top: 10, bottom: 32 });
    const hit = vi.spyOn(view, "posAtCoords").mockReturnValue({ pos: end - 2, inside: -1 });
    const move = editor.prepareImageMove(root.querySelector("img[alt=One]")!)!;
    const point = { left: 10, top: 10 };
    expect(move.line(point, false)).toBeNull();
    expect(move.drop(point, false)).toBe(false);
    expect(editor.getMarkdown()).toBe(original);
    hit.mockReturnValue({ pos: end, inside: -1 });
    expect(move.drop(point, false)).toBe(true);
    expect(editor.getMarkdown()).toBe(anotherBlock + "\n\nText\n\n" + block + "\n\n" + photo + "\n");
  });

  it.each(["**", "*", "~~"])("protects %s around a moved photo from becoming literal text on reload", async delimiter => {
    const image = "![One](/one.png)<!-- kh-image caption=North -->";
    const original = delimiter + "Photo: " + image + delimiter + "\n\nLeft Right!\n";
    const { root, editor } = await open(original);
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const from = view.state.doc.firstChild!.nodeSize + 1;
    vi.spyOn(view, "coordsAtPos").mockReturnValue({ left: 10, right: 10, top: 10, bottom: 32 });
    const hit = vi.spyOn(view, "posAtCoords");
    const move = editor.prepareImageMove(root.querySelector("img[alt=One]")!)!;
    const point = { left: 10, top: 10 };
    for (const offset of [4, 5]) {
      hit.mockReturnValue({ pos: from + offset, inside: -1 });
      expect(move.line(point, false)).toBeNull();
      expect(move.drop(point, false)).toBe(false);
      expect(editor.getMarkdown()).toBe(original);
    }
    // After punctuation at the end of a paragraph, a formatted image can still be moved with its marks.
    hit.mockReturnValue({ pos: from + 11, inside: -1 });
    expect(move.drop(point, false)).toBe(true);
    const result = editor.getMarkdown();
    const reopened = await open(result);
    const last = reopened.editor.action(ctx => ctx.get(editorViewCtx).state.doc.lastChild!);
    expect(last.textContent).toBe("Left Right!");
    expect(last.lastChild!.marks[0]?.type.name).toBe(
      delimiter === "**" ? "strong" : delimiter === "*" ? "emphasis" : "strike_through",
    );
    expect(reopened.root.querySelector("img[alt=One]")?.getAttribute("data-kh-caption")).toBe("North");
  });

  it("can move an inline image into text in either direction and preserves the original on copy", async () => {
    const { editor, root } = await open("a" + other + "bc\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const hit = vi.spyOn(view, "posAtCoords");
    function drop(pos: number, copy = false) {
      hit.mockReturnValue({ pos, inside: 0 });
      const move = editor.prepareImageMove(root.querySelector("img[data-kh-src]")!);
      expect(move?.drop({ left: 10, top: 10 }, copy)).toBe(true);
    }
    drop(4);
    expect(editor.getMarkdown()).toBe("ab" + other + "c\n");
    drop(1);
    expect(editor.getMarkdown()).toBe(other + "abc\n");
    drop(5, true);
    expect(editor.getMarkdown()).toBe(other + "abc" + other + "\n");
  });

  it("leaves the document alone if the target is the source, inside code or obsolete", async () => {
    const { editor, root, calls } = await open("a" + other + "bc\n\n~~~\ncode\n~~~\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const hit = vi.spyOn(view, "posAtCoords");
    const img = root.querySelector("img")!;
    for (const pos of [2, 3, 8]) {
      hit.mockReturnValue({ pos, inside: 0 });
      const move = editor.prepareImageMove(img)!;
      expect(move.line({ left: 10, top: 10 }, false)).toBeNull();
      expect(move.drop({ left: 10, top: 10 }, false)).toBe(false);
    }
    expect(calls.edits).toBe(0);
    const move = editor.prepareImageMove(img)!;
    hit.mockReturnValue({ pos: 1, inside: 0 });
    type(editor, "prefix ");
    expect(move.drop({ left: 10, top: 10 }, false)).toBe(false);
    expect(editor.getMarkdown()).toContain("prefix a" + other + "bc");
  });
});

describe("asynchronous image insertion", () => {
  const image = { url: "/api/assets/0199f000-0000-7000-8000-000000000011", alt: "Overview" };
  it("rejects a retry before upload when its paragraph was changed into code", async () => {
    const { editor } = await open("Before After\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 8)));
    const insert = editor.prepareImageInsertion()!;
    expect(insert.valid()).toBe(true);
    view.dispatch(view.state.tr.setBlockType(1, 1, view.state.schema.nodes.code_block));
    expect(insert.valid()).toBe(false);
    expect(insert([image])).toBe(false);
  });

  it("inserts retries at the original ordinal after edits before an uploaded subset", async () => {
    const { editor } = await open("End\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const live = new AbortController();
    const insert = editor.prepareImageInsertion(undefined, live.signal)!;
    const third = { ...image, alt: "Third" };
    expect(insert([image, third])).toBe(true);
    type(editor, "Before ");
    expect(insert([{ ...image, alt: "Middle" }], 1)).toBe(true);
    expect(insert([{ ...image, alt: "First" }], 0)).toBe(true);
    expect(editor.getMarkdown()).toBe("Before " + ["First", "Overview", "Middle", "Third"].map(name => `![${name}](${image.url})`).join("") + "End\n");
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(editor.getMarkdown()).not.toContain("First");
    expect(editor.getMarkdown()).toContain("Middle");
    live.abort();
    expect(insert([image], 1)).toBe(false);
  });

  it("invalidates a retry after an occurrence was removed and keeps independent batches separate", async () => {
    const { editor } = await open("End\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true });
    const live = new AbortController();
    const first = editor.prepareImageInsertion(undefined, live.signal)!;
    expect(first([image, image])).toBe(true);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6)));
    const next = editor.prepareImageInsertion(undefined, live.signal)!;
    view.dispatch(view.state.tr.delete(1, 2));
    expect(first([image], 1)).toBe(false);
    expect(next([{ ...image, alt: "Next" }])).toBe(true);
    expect(editor.getMarkdown()).toBe(`![Overview](${image.url})End![Next](${image.url})\n`);
    live.abort();
  });

  it("refuses a drop without a valid hit instead of using a previous selection", async () => {
    const { editor } = await open("Before\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    vi.spyOn(view, "posAtCoords").mockReturnValue(null);
    expect(editor.prepareImageInsertion({ left: -10, top: -10 })).toBeNull();
  });

  it.each([1, 4, 7])("drops a pending insertion at %i if the entire paragraph is replaced", async pos => {
    const { editor } = await open("Before\n");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    const insert = editor.prepareImageInsertion();
    view.dispatch(view.state.tr.insertText("After", 1, 7));
    expect(insert?.([image])).toBe(false);
    expect(editor.getMarkdown()).toBe("After\n");
  });

  it("keeps the insertion point across typing and preserves wikilinks, including after a round trip", async () => {
    const { editor, root } = await open("a b [[Destination]]\n");
    editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    });
    const insert = editor.prepareImageInsertion();
    expect(insert).toBeTypeOf("function");
    type(editor, "prefix ");
    editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.insertText("typed "));
    });
    expect(insert?.([image])).toBe(true);
    const saved = editor.getMarkdown();
    expect(saved).toBe(`prefix a ![Overview](${image.url})typed b [[Destination]]\n`);
    expect(root.querySelector("img")?.getAttribute("src")).toBe(image.url);
    editor.replaceMarkdown(saved);
    expect(editor.getMarkdown()).toBe(saved);
  });

  it("undoes the upload separately from typing just before and after it", async () => {
    const { editor } = await open("");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    view.setProps({ handleScrollToSelection: () => true }); // jsdom has no layout.
    view.dispatch(view.state.tr.insertText("Intro"));
    const insert = editor.prepareImageInsertion();
    expect(insert?.([image, image])).toBe(true);
    view.dispatch(view.state.tr.insertText("End"));
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(editor.getMarkdown()).toBe(`Intro![Overview](${image.url})![Overview](${image.url})\n`);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(editor.getMarkdown()).toBe("Intro\n");
  });

  it("never injects into code or a replaced, disabled or destroyed editor", async () => {
    const code = await open("~~~\ncommand\n~~~\n");
    expect(code.editor.prepareImageInsertion()).toBeNull();
    const { editor } = await open("Before\n");
    const stale = editor.prepareImageInsertion();
    editor.replaceMarkdown("After\n");
    expect(stale?.([image])).toBe(false);
    const disabled = editor.prepareImageInsertion();
    editor.setEditable(false);
    expect(disabled?.([image])).toBe(false);
    expect(editor.prepareImageInsertion()).toBeNull();
    editor.setEditable(true);
    expect(editor.getMarkdown()).toBe("After\n");
    const late = editor.prepareImageInsertion();
    await editor.destroy();
    opened.splice(opened.indexOf(editor), 1);
    expect(late?.([image])).toBe(false);
  });
});
