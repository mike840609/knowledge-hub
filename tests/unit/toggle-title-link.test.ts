// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import type { Node as ProseNode, Schema } from "@milkdown/kit/prose/model";
import { DOMParser as PMDOMParser, Fragment } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canTurnInto, turnBlockInto, turnInto } from "@/components/knowledge/editor/block-actions";
import { convertBlockToDetails, handleDetailsBackspace, handleDetailsForwardDelete } from "@/components/knowledge/editor/details-toggle";
import { summaryMarkdownChildren } from "@/components/knowledge/editor/details-node";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { summaryFromInline } from "@/components/knowledge/editor/summary-content";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";

// docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decisions 2–3 and 8.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; });

async function open(markdown = "") {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => true,
  });
  opened.push(editor);
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  return { editor, view, schema: view.state.schema };
}

function toggle(summary: ProseNode, schema: Schema): ProseNode {
  return schema.nodes.details.create({ open: true }, [summary, schema.nodes.details_body.create(null, schema.nodes.paragraph.create())]);
}

const summaryOf = (content: ProseNode[] | Fragment, schema: Schema): ProseNode => schema.nodes.details_summary.create(null, content);

/** The Markdown the editor writes for a document it is given, without the Markdown reader's help. */
async function write(build: (schema: Schema) => ProseNode): Promise<string> {
  const { editor } = await open();
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const block = build(view.state.schema);
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, block));
  });
  return editor.getMarkdown();
}

const text = (schema: Schema, value: string) => schema.text(value);
const linked = (schema: Schema, value: string, href: string) => schema.text(value, [schema.marks.link.create({ href })]);

describe("the summary schema", () => {
  it("accepts the link mark", async () => {
    const { schema } = await open();
    const summary = summaryOf([text(schema, "Outer "), linked(schema, "words", "https://example.com"), text(schema, " here")], schema);
    const doc = schema.nodes.doc.create(null, [toggle(summary, schema)]);
    expect(() => doc.check()).not.toThrow();
    expect(summary.firstChild!.marks).toHaveLength(0);
    expect(summary.child(1).marks.map((entry) => entry.type.name)).toEqual(["link"]);
  });

  it.each([
    ["bold", (schema: Schema) => schema.text("x", [schema.marks.strong.create()])],
    ["italic", (schema: Schema) => schema.text("x", [schema.marks.emphasis.create()])],
    ["inline code", (schema: Schema) => schema.text("x", [schema.marks.inlineCode.create()])],
    ["a wiki_link", (schema: Schema) => schema.nodes.wiki_link.create({ raw: "[[Page]]" })],
    ["an image", (schema: Schema) => schema.nodes.image.create({ src: "x.png", alt: "alt" })],
  ])("rejects %s", async (_name, make) => {
    const { schema } = await open();
    const doc = schema.nodes.doc.create(null, [toggle(summaryOf([make(schema)], schema), schema)]);
    expect(() => doc.check()).toThrow();
  });
});

describe("the summary writer", () => {
  it("writes text, a link and text exactly", async () => {
    const markdown = await write((schema) => toggle(summaryOf([text(schema, "Outer "), linked(schema, "words", "https://example.com"), text(schema, " here")], schema), schema));
    expect(markdown).toContain('<summary>Outer <a href="https://example.com">words</a> here</summary>');
  });

  it("writes a link at the title's start and at its end", async () => {
    const start = await write((schema) => toggle(summaryOf([linked(schema, "Outer", "https://example.com"), text(schema, " words")], schema), schema));
    expect(start).toContain('<summary><a href="https://example.com">Outer</a> words</summary>');
    const end = await write((schema) => toggle(summaryOf([text(schema, "See "), linked(schema, "notes", "notes/other.md")], schema), schema));
    expect(end).toContain('<summary>See <a href="notes/other.md">notes</a></summary>');
  });

  it("writes two links", async () => {
    const markdown = await write((schema) => toggle(summaryOf([linked(schema, "a", "https://a.example"), text(schema, " and "), linked(schema, "b", "https://b.example")], schema), schema));
    expect(markdown).toContain('<summary><a href="https://a.example">a</a> and <a href="https://b.example">b</a></summary>');
  });

  it("writes adjacent runs with the same mark as one anchor", async () => {
    const markdown = await write((schema) => {
      const mark = schema.marks.link.create({ href: "https://example.com" });
      return toggle(summaryOf([schema.text("Outer "), schema.text("wo", [mark]), schema.text("rds", [mark]), schema.text(" here")], schema), schema);
    });
    expect(markdown).toContain('<summary>Outer <a href="https://example.com">words</a> here</summary>');
  });

  it("escapes text and an href", async () => {
    const markdown = await write((schema) => toggle(summaryOf([text(schema, "a & b < c > d "), linked(schema, 'a & b "c" <d>', 'https://e.example/x?a=1&b="c"<d>')], schema), schema));
    expect(markdown).toContain("<summary>a &amp; b &lt; c &gt; d ");
    expect(markdown).toContain('a href="https://e.example/x?a=1&amp;b=&quot;c&quot;&lt;d&gt;"');
    expect(markdown).toContain('>a &amp; b "c" &lt;d&gt;</a></summary>');
    expect(markdown.match(/href="[^"]*"/)![0]).not.toMatch(/[<>]/);
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,x"],
    ["a protocol-relative address", "//evil.example/x"],
    ["a backslash address", "/\\evil.example"],
    ["a control character", "java\nscript:alert(1)"],
    ["a leading space", " https://example.com"],
    ["a trailing space", "https://example.com "],
    ["an upper-case scheme", "HTTPS://E.EXAMPLE"],
    ["tel:", "tel:123"],
    ["ftp:", "ftp://example.com"],
    ["irc:", "irc://example.com"],
  ])("writes the words of an unsafe href (%s) as text, with no anchor", async (_name, href) => {
    const markdown = await write((schema) => toggle(summaryOf([text(schema, "Outer "), linked(schema, "words", href), text(schema, " here")], schema), schema));
    expect(markdown).toContain("<summary>Outer words here</summary>");
    expect(markdown).not.toContain("<a ");
  });

  it("writes an href with an inner space exactly, without trimming it", async () => {
    const markdown = await write((schema) => toggle(summaryOf([text(schema, "See "), linked(schema, "notes", "notes/my file.md")], schema), schema));
    expect(markdown).toContain('<summary>See <a href="notes/my file.md">notes</a></summary>');
  });

  it("writes a plain title exactly as before", async () => {
    const markdown = await write((schema) => toggle(summaryOf([text(schema, "Outer words")], schema), schema));
    expect(markdown).toContain("<summary>Outer words</summary>");
    expect(markdown).not.toContain("<a ");
  });
});

describe("summaryFromInline", () => {
  it("keeps text and a link, drops every other mark", async () => {
    const { schema } = await open();
    const link = schema.marks.link.create({ href: "notes/other.md" });
    const content = Fragment.fromArray([
      schema.text("See ", [schema.marks.strong.create()]),
      schema.text("notes", [link, schema.marks.emphasis.create()]),
    ]);
    const out = summaryFromInline(content, schema);
    expect(out.textBetween(0, out.size)).toBe("See notes");
    expect(out.firstChild!.marks).toHaveLength(0);
    expect(out.lastChild!.marks.map((mark) => mark.type.name)).toEqual(["link"]);
  });

  it("writes a hard break as a space", async () => {
    const { schema } = await open();
    const content = Fragment.fromArray([schema.text("a"), schema.nodes.hardbreak.create(), schema.text("b")]);
    const out = summaryFromInline(content, schema);
    expect(out.textBetween(0, out.size)).toBe("a b");
    expect(out.firstChild!.type.name).toBe("text");
  });

  it("writes a wiki_link as its raw text and an image as its alt text", async () => {
    const { schema } = await open();
    const content = Fragment.fromArray([
      schema.nodes.wiki_link.create({ raw: "[[Page]]" }),
      schema.text(" "),
      schema.nodes.image.create({ src: "x.png", alt: "the alt" }),
    ]);
    const out = summaryFromInline(content, schema);
    expect(out.textBetween(0, out.size)).toBe("[[Page]] the alt");
    expect(out.firstChild!.type.name).toBe("text");
  });

  it("drops a link's title and keeps its href", async () => {
    const { schema } = await open();
    const content = Fragment.fromArray([schema.text("words", [schema.marks.link.create({ href: "https://e.example", title: "x" })])]);
    const out = summaryFromInline(content, schema);
    const link = out.firstChild!.marks.find((mark) => mark.type.name === "link")!;
    expect(link.attrs.href).toBe("https://e.example");
    expect(link.attrs.title ?? null).toBeNull();
  });

  it("drops a link mark whose href the writer could not write", async () => {
    const { schema } = await open();
    const content = Fragment.fromArray([schema.text("call", [schema.marks.link.create({ href: "tel:123" })])]);
    const out = summaryFromInline(content, schema);
    expect(out.firstChild!.marks).toHaveLength(0);
    expect(out.textBetween(0, out.size)).toBe("call");
  });
});

// docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decision 8.
describe("every path that makes or reads a summary keeps a link", () => {
  const LINKED = '<details open>\n<summary>See <a href="https://example.com">notes</a></summary>\n\nBody\n\n</details>\n';
  const firstSummary = (doc: ProseNode): ProseNode => {
    let found: ProseNode | null = null;
    doc.descendants(node => { if (!found && node.type.name === "details_summary") found = node; return !found; });
    if (!found) throw new Error("no summary");
    return found as ProseNode;
  };
  const linkedText = (doc: ProseNode) => {
    const found: string[] = [];
    doc.descendants(node => {
      const mark = node.marks.find(entry => entry.type.name === "link");
      if (node.isText && mark) found.push(`${node.text}->${mark.attrs.href}`);
    });
    return found;
  };

  it("dissolves with Backspace at the title's start, keeps the link, and typing after it is not linked", async () => {
    const { editor, view } = await open(LINKED);
    const original = view.state.doc;
    const { undo } = await import("@milkdown/kit/prose/history");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(handleDetailsBackspace(view)).toBe(true);
    expect(editor.getMarkdown()).toBe("See [notes](https://example.com)\n\nBody\n");
    expect(view.state.storedMarks).toEqual([]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);

    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(handleDetailsBackspace(view)).toBe(true);
    view.dispatch(view.state.tr.insertText("x"));
    expect(linkedText(view.state.doc)).toEqual(["notes->https://example.com"]);
    expect(editor.getMarkdown()).toContain("xSee [notes](https://example.com)");
  });

  it("dissolves with Delete at the title's end and clears the stored marks", async () => {
    const { editor, view } = await open(LINKED);
    const original = view.state.doc;
    const { undo } = await import("@milkdown/kit/prose/history");
    const end = 2 + firstSummary(view.state.doc).content.size;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    expect(handleDetailsForwardDelete(view)).toBe(true);
    expect(editor.getMarkdown()).toBe("See [notes](https://example.com)\n\nBody\n");
    expect(view.state.storedMarks).toEqual([]);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(original)).toBe(true);

    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    expect(handleDetailsForwardDelete(view)).toBe(true);
    view.dispatch(view.state.tr.insertText("x"));
    expect(linkedText(view.state.doc)).toEqual(["notes->https://example.com"]);
    expect(editor.getMarkdown()).toContain("See [notes](https://example.com)x");
  });

  it("converts a paragraph with a link and keeps it, through every Turn-into entry", async () => {
    for (const change of ["convert", "turnBlockInto", "turnInto"] as const) {
      const { editor, view } = await open("See [notes](notes/other.md)\n");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      if (change === "convert") expect(convertBlockToDetails(view)).toBe(true);
      else if (change === "turnBlockInto") expect(turnBlockInto(view, 0, "toggle")).toBe(true);
      else {
        const tr = view.state.tr;
        expect(turnInto(tr, 0, "toggle")).not.toBeNull();
        view.dispatch(tr);
      }
      expect(editor.getMarkdown()).toContain('<summary>See <a href="notes/other.md">notes</a></summary>');
      expect(() => view.state.doc.check()).not.toThrow();
    }
  });

  it("convertBlockToDetails refuses a paragraph whose link the title cannot write", async () => {
    const { view } = await open("[call](tel:123)\n");
    const before = view.state.doc;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    expect(convertBlockToDetails(view)).toBe(false);
    expect(view.state.doc.eq(before)).toBe(true);
  });

  it("canTurnInto offers a link-only paragraph and refuses bold, an unrepresentable link, a wiki_link or an image", async () => {
    for (const [markdown, expected] of [
      ["See [notes](notes/other.md)\n", true],
      ["a [b](https://example.com) c\n", true],
      ["a  \nb [c](https://example.com)\n", true],
      ["**bold** and [notes](notes/other.md)\n", false],
      ["[call](tel:123)\n", false],
      ["[call](HTTPS://E.EXAMPLE)\n", false],
      ['[call](https://e.example "a title")\n', true],
      ["see [[Page]]\n", false],
      ["![alt](x.png)\n", false],
    ] as const) {
      const { view } = await open(markdown);
      expect(canTurnInto(view.state.doc.firstChild!, "toggle"), markdown).toBe(expected);
    }
  });

  it("restores a refilled toggle heading's title with its link", async () => {
    const heading = '<details open>\n<summary>\n\n## Setup\n\n</summary>\n\nBody\n\n</details>\n';
    const { view } = await open(heading);
    const schema = view.state.schema;
    const details = view.state.doc.firstChild!;
    const titlePos = 1;
    expect(details.firstChild!.type.name).toBe("details_heading");
    const replacement = schema.nodes.details_summary.create(null, [
      schema.text("See "),
      schema.text("notes", [schema.marks.link.create({ href: "notes/other.md" })]),
    ]);
    view.dispatch(view.state.tr.replaceWith(titlePos, titlePos + details.firstChild!.nodeSize, replacement));
    const restored = view.state.doc.firstChild!.firstChild!;
    expect(restored.type.name).toBe("details_heading");
    expect(restored.firstChild!.type.name).toBe("heading");
    expect(linkedText(restored)).toEqual(["notes->notes/other.md"]);
    expect(() => view.state.doc.check()).not.toThrow();
  });
});

// An independent review's Medium: a summary written on its own lines must not lose its title (or link).
describe("a multi-line summary", () => {
  const firstSummary = (view: { state: { doc: ProseNode } }): ProseNode => {
    let found: ProseNode | null = null;
    view.state.doc.descendants((node) => { if (!found && node.type.name === "details_summary") found = node; return !found; });
    if (!found) throw new Error("no summary");
    return found as ProseNode;
  };
  const linked = (view: { state: { doc: ProseNode } }): { text: string; href: string }[] => {
    const found: { text: string; href: string }[] = [];
    firstSummary(view).descendants((node) => {
      const mark = node.marks.find((entry) => entry.type.name === "link");
      if (node.isText && mark) found.push({ text: node.text!, href: String(mark.attrs.href) });
    });
    return found;
  };

  it("keeps its words and writes them on one line, with no parser error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { editor, view } = await open("<details open>\n<summary>\nOuter words\n</summary>\n\nBody\n\n</details>\n");
      expect(firstSummary(view).textContent).toBe("Outer words");
      const markdown = editor.getMarkdown();
      expect(markdown).toContain("<summary>Outer words</summary>");
      expect(markdown).not.toContain("<summary></summary>");
      expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
    } finally {
      error.mockRestore();
    }
  });

  it("keeps a link in a multi-line summary, with its href", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { editor, view } = await open('<details open>\n<summary>\nOuter <a href="https://example.com">words</a>\n</summary>\n\nBody\n\n</details>\n');
      expect(firstSummary(view).textContent).toBe("Outer words");
      expect(linked(view)).toEqual([{ text: "words", href: "https://example.com" }]);
      const markdown = editor.getMarkdown();
      expect(markdown).toContain('<summary>Outer <a href="https://example.com">words</a></summary>');
      expect(markdown).not.toContain("<summary></summary>");
      expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
    } finally {
      error.mockRestore();
    }
  });

  it("writes an inner line break as a space", async () => {
    const { editor, view } = await open("<details open>\n<summary>Outer\nwords</summary>\n\nBody\n\n</details>\n");
    expect(firstSummary(view).textContent).toBe("Outer words");
    expect(editor.getMarkdown()).toContain("<summary>Outer words</summary>");
  });

  it("keeps text around a link in the extractor's own multi-line shape", async () => {
    const { editor, view } = await open('<details open>\n<summary>\nSee <a href="notes/other.md">notes</a> here\n</summary>\n\nBody\n\n</details>\n');
    expect(firstSummary(view).textContent).toBe("See notes here");
    expect(linked(view)).toEqual([{ text: "notes", href: "notes/other.md" }]);
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('<summary>See <a href="notes/other.md">notes</a> here</summary>');
    expect(markdown).not.toContain("<summary></summary>");
  });
});

// Clipboard HTML: the summary now allows the link mark, so the link mark's own `a[href]` parser applies.
describe("a link in a summary from clipboard HTML", () => {
  it("parses into the details_summary with the link mark on its words", async () => {
    const { view } = await open();
    const dom = document.createElement("div");
    dom.innerHTML = '<details open><summary>Outer <a href="https://example.com">words</a> here</summary><div data-details-body><p>Body</p></div></details>';
    const doc = PMDOMParser.fromSchema(view.state.schema).parse(dom);
    expect(doc.firstChild?.type.name).toBe("details");
    const summary = doc.firstChild!.firstChild!;
    expect(summary.type.name).toBe("details_summary");
    expect(summary.textContent).toBe("Outer words here");
    const links: { text: string; href: string }[] = [];
    summary.descendants((node) => {
      const mark = node.marks.find((entry) => entry.type.name === "link");
      if (node.isText && mark) links.push({ text: node.text!, href: String(mark.attrs.href) });
    });
    expect(links).toEqual([{ text: "words", href: "https://example.com" }]);
    expect(() => doc.check()).not.toThrow();
  });
});

// A newline inside the anchor's own text is a break in the link's children, which `text*` rejects; the link text
// is normalized to one line before the editor sees it.
describe("a newline inside a summary link's text", () => {
  const firstSummary = (view: { state: { doc: ProseNode } }): ProseNode => {
    let found: ProseNode | null = null;
    view.state.doc.descendants((node) => { if (!found && node.type.name === "details_summary") found = node; return !found; });
    if (!found) throw new Error("no summary");
    return found as ProseNode;
  };

  it("keeps the title and the link, with no parser error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { editor, view } = await open('<details open>\n<summary>See <a href="notes/other.md">\nnotes\n</a> here</summary>\n\nBody\n\n</details>\n');
      expect(firstSummary(view).textContent).toContain("notes");
      const links: { text: string; href: string }[] = [];
      firstSummary(view).descendants((node) => {
        const mark = node.marks.find((entry) => entry.type.name === "link");
        if (node.isText && mark) links.push({ text: node.text!, href: String(mark.attrs.href) });
      });
      expect(links.map(({ text, href }) => [text.trim(), href])).toEqual([["notes", "notes/other.md"]]);
      const markdown = editor.getMarkdown();
      expect(markdown).toContain('<summary>See <a href="notes/other.md"> notes </a> here</summary>');
      expect(markdown).not.toContain("<summary></summary>");
      expect(error.mock.calls.flat().join(" ")).not.toContain("Cannot create node");
    } finally {
      error.mockRestore();
    }
  });
});

// A toggle list's title is raw HTML: `[[x]]` there is literal in the reader, the index and the editor.
describe("a wikilink written in a toggle list's title", () => {
  const countWikiNodes = (doc: ProseNode) => {
    let found = 0;
    doc.descendants((node) => { if (node.type.name === "wiki_link") found += 1; });
    return found;
  };
  const summaryWikiNodes = (doc: ProseNode) => {
    let found = 0;
    doc.descendants((node) => {
      if (node.type.name === "details_summary") node.descendants((child) => { if (child.type.name === "wiki_link") found += 1; });
    });
    return found;
  };
  it.each([
    ["alone", "<details open>\n<summary>See [[NotALink]]</summary>\n\nBody\n\n</details>\n"],
    ["twice", "<details open>\n<summary>[[NotALink]] and [[NotALink|alias]]</summary>\n\nBody\n\n</details>\n"],
    ["beside a title link", '<details open>\n<summary><a href="notes/other.md">notes</a> and [[NotALink]]</summary>\n\nBody\n\n</details>\n'],
    ["inside a title link's text", '<details open>\n<summary><a href="notes/other.md">[[NotALink]]</a></summary>\n\nBody\n\n</details>\n'],
    ["beside a body wikilink", "<details open>\n<summary>[[NotALink]]</summary>\n\nBody [[BodyLink]]\n\n</details>\n"],
  ])("stays text and saves byte for byte: %s", async (_name, markdown) => {
    const { editor, view } = await open(markdown);
    expect(summaryWikiNodes(view.state.doc)).toBe(0);
    expect(editor.getMarkdown()).toBe(markdown);
    const expected = extractDocumentLinks(markdown).map(({ kind, target }) => [kind, target]);
    expect(extractDocumentLinks(editor.getMarkdown()).map(({ kind, target }) => [kind, target])).toEqual(expected);
  });

  it("keeps a toggle heading's title wikilink as a node and an edge", async () => {
    const markdown = "<details open>\n<summary>\n\n## See [[Page]]\n\n</summary>\n\nBody\n\n</details>\n";
    const { editor, view } = await open(markdown);
    expect(countWikiNodes(view.state.doc)).toBe(1);
    expect(editor.getMarkdown()).toBe(markdown);
    expect(extractDocumentLinks(markdown).map(({ kind, target }) => [kind, target])).toEqual([["WIKI", "Page"]]);
  });
});


// The parse runner's second guard: a link stays a link node (its own mark runner applies), and any other child
// becomes the text it was written as. A helper test, because `replaceWikiLinks` normally keeps a title free of nodes.
describe("summaryMarkdownChildren", () => {
  it("keeps a link as a link node and turns any other child into its written text", () => {
    const out = summaryMarkdownChildren([
      { type: "text", value: "Outer " },
      { type: "link", url: "https://e.example", children: [{ type: "text", value: "words" }] },
      { type: "wikiLink", value: "[[x]]" },
      { type: "emphasis", children: [{ type: "text", value: "em" }] },
      { type: "text", value: "" },
    ]);
    expect(out).toEqual([
      { type: "text", value: "Outer " },
      { type: "link", url: "https://e.example", children: [{ type: "text", value: "words" }] },
      { type: "text", value: "[[x]]" },
      { type: "text", value: "em" },
    ]);
    expect(out[1].type).toBe("link");
  });

  it("the summary parse runner hands a link node on, and an unexpected child as text", async () => {
    const { view } = await open();
    const type = view.state.schema.nodes.details_summary;
    const seen: unknown[] = [];
    const state = {
      openNode: () => state,
      next: (nodes: unknown[]) => { seen.push(...nodes); return state; },
      closeNode: () => state,
    };
    (type.spec.parseMarkdown as { runner: (state: unknown, node: unknown, type: unknown) => void }).runner(state, {
      type: "khElement",
      data: { hName: "summary" },
      children: [
        { type: "text", value: "Outer " },
        { type: "link", url: "https://e.example", children: [{ type: "text", value: "words" }] },
        { type: "wikiLink", value: "[[NotALink]]" },
        { type: "emphasis", children: [{ type: "text", value: "em" }] },
      ],
    }, type);
    expect(seen).toEqual([
      { type: "text", value: "Outer " },
      { type: "link", url: "https://e.example", children: [{ type: "text", value: "words" }] },
      { type: "text", value: "[[NotALink]]" },
      { type: "text", value: "em" },
    ]);
  });

  it("drops a boundary break, writes an inner one as a space, and drops an empty link", () => {
    const out = summaryMarkdownChildren([
      { type: "break" },
      { type: "text", value: "a" },
      { type: "break" },
      { type: "text", value: "b" },
      { type: "link", url: "https://e.example", children: [] },
      { type: "break" },
    ]);
    expect(out).toEqual([{ type: "text", value: "a" }, { type: "text", value: " " }, { type: "text", value: "b" }]);
  });
});
