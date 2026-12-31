import { describe, expect, it } from "vitest";
import { LINK_MARKDOWN_FIXTURES, linkFixture } from "../fixtures/link-markdown";
import {
  extractDocumentLinks,
  extractRevisionReferences,
  MAX_LINKS_PER_DOCUMENT,
  mayLinkToADocument,
  parseDocumentHref,
  parseWikiLinkBody,
} from "@/modules/knowledge/domain/document-links";

const links = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target, fragment, display }) => ({ kind, target, fragment, display }));
const revisionLinks = (markdown: string) => extractRevisionReferences(markdown).links.map(({ kind, target, fragment, display }) => ({ kind, target, fragment, display }));

describe("parseWikiLinkBody", () => {
  it("splits target, heading and alias", () => {
    expect(parseWikiLinkBody("Note")).toEqual({ target: "Note", fragment: null, alias: null });
    expect(parseWikiLinkBody("Note|shown")).toEqual({ target: "Note", fragment: null, alias: "shown" });
    expect(parseWikiLinkBody("Note#Setup")).toEqual({ target: "Note", fragment: "Setup", alias: null });
    expect(parseWikiLinkBody("Note#Setup|shown")).toEqual({ target: "Note", fragment: "Setup", alias: "shown" });
    expect(parseWikiLinkBody("Folder/Note")).toEqual({ target: "Folder/Note", fragment: null, alias: null });
  });

  it("keeps a pipe inside the alias", () => {
    expect(parseWikiLinkBody("Note|a|b")).toEqual({ target: "Note", fragment: null, alias: "a|b" });
  });

  it("trims and treats empty parts as absent", () => {
    expect(parseWikiLinkBody("  Note  #  Setup  |  shown  ")).toEqual({ target: "Note", fragment: "Setup", alias: "shown" });
    expect(parseWikiLinkBody("Note|")).toEqual({ target: "Note", fragment: null, alias: null });
    expect(parseWikiLinkBody("Note#")).toEqual({ target: "Note", fragment: null, alias: null });
  });

  it("drops a block id but keeps the link", () => {
    expect(parseWikiLinkBody("Note#^abc123")).toEqual({ target: "Note", fragment: null, alias: null });
  });

  it("has no edge without a target", () => {
    expect(parseWikiLinkBody("#Heading")).toBeNull();
    expect(parseWikiLinkBody("|alias")).toBeNull();
    expect(parseWikiLinkBody("   ")).toBeNull();
  });
});

describe("parseDocumentHref", () => {
  it("accepts a relative path to a Markdown file", () => {
    expect(parseDocumentHref("note.md")).toEqual({ target: "note.md", fragment: null });
    expect(parseDocumentHref("../notes/b.md")).toEqual({ target: "../notes/b.md", fragment: null });
    expect(parseDocumentHref("./b.markdown")).toEqual({ target: "./b.markdown", fragment: null });
    expect(parseDocumentHref("/root/b.MD")).toEqual({ target: "/root/b.MD", fragment: null });
  });

  it("splits the fragment and drops a query", () => {
    expect(parseDocumentHref("b.md#Local-Setup")).toEqual({ target: "b.md", fragment: "Local-Setup" });
    expect(parseDocumentHref("b.md?plain=1#x")).toEqual({ target: "b.md", fragment: "x" });
  });

  it("decodes escapes, and keeps a stray percent sign", () => {
    expect(parseDocumentHref("My%20Note.md")).toEqual({ target: "My Note.md", fragment: null });
    expect(parseDocumentHref("%E8%AB%8B%E5%81%87.md#%E6%B5%81%E7%A8%8B")).toEqual({ target: "請假.md", fragment: "流程" });
    expect(parseDocumentHref("100%.md")).toEqual({ target: "100%.md", fragment: null });
  });

  it("is not a document link for anything else", () => {
    for (const url of ["https://example.com/a.md", "http://x/a.md", "mailto:a@b.c", "//cdn.example.com/a.md", "#section", "", "image.png", "report.pdf", "dir/", "notes", "a.mdx"]) {
      expect(parseDocumentHref(url), url).toBeNull();
    }
  });
});

describe("extractDocumentLinks", () => {
  // The rule table: each case is Markdown plus the links it holds. The same list is what the
  // editor's round trip is held to (`editor-wikilinks.test.ts`), so a rule is written once.
  it.each(LINK_MARKDOWN_FIXTURES)("finds exactly the links of: $name", ({ markdown, links: expected }) => {
    expect(links(markdown)).toEqual(expected);
  });

  it("returns links in reading order across both syntaxes", () => {
    const found = extractDocumentLinks(linkFixture("a wikilink and a relative link, in reading order").markdown);
    expect(found.map((link) => [link.ordinal, link.target])).toEqual([[0, "One"], [1, "two.md"], [2, "Three"]]);
  });

  it("numbers lines within the body", () => {
    const found = extractDocumentLinks("first\n\nsecond [[A]]\nthird [[B]]\n\n[c](c.md)");
    expect(found.map((link) => [link.target, link.line])).toEqual([["A", 3], ["B", 4], ["c.md", 6]]);
  });

  it("numbers lines for a link late in a multi-line paragraph", () => {
    const found = extractDocumentLinks("line one\nline two\nline three with [[Late]]");
    expect(found[0].line).toBe(3);
  });

  describe("the parse is skipped for a document that cannot link (a superset check, never a filter)", () => {
    it("still finds every spelling of a link to a Markdown file", () => {
      for (const markdown of [
        "[a](b.md)",
        "[a](b.MD)",
        "[a](dir/b.markdown#top)",
        "[a](<My Note.md>)",
        "[a][r]\n\n[r]: c.md",
        "[a](b%2Emd)",
        "[a](b.%6Dd)",
        "[[Wiki]]",
        "text [[Wiki|alias]] text",
      ]) {
        expect(extractDocumentLinks(markdown).length, markdown).toBeGreaterThan(0);
      }
    });

    it("finds a relative Markdown link whose extension holds an HTML character reference", () => {
      for (const markdown of [
        "See [note](notes/b&#46;md#top).",
        "See [note](notes/b&#x2E;md#top).",
        "See [note](notes/b&#X2E;md#top).",
        "See [note](notes/b&period;md#top).",
        "See [note](notes/b&#46;&#109;d#top).",
        "See [note](notes/b&period;&#x6D;&#100;#top).",
      ]) {
        expect(links(markdown), markdown).toEqual([
          { kind: "PATH", target: "notes/b.md", fragment: "top", display: "note" },
        ]);
      }
      expect(links("See [note](notes/b.mark&#100;own#top).")).toEqual([
        { kind: "PATH", target: "notes/b.markdown", fragment: "top", display: "note" },
      ]);
    });

    it("still finds percent-escaped Markdown extensions in every supported position", () => {
      for (const [markdown, target] of [
        ["[a](b%2Emd)", "b.md"],
        ["[a](b.%6Dd)", "b.md"],
        ["[a](b.m%64)", "b.md"],
        ["[a](b%2E%6D%64)", "b.md"],
        ["[a](b&#46;m%64)", "b.md"],
      ]) {
        expect(links(markdown), markdown).toEqual([
          { kind: "PATH", target, fragment: null, display: "a" },
        ]);
      }
    });

    it("finds Markdown extensions that mix HTML references and percent escapes", () => {
      for (const markdown of [
        "[a](b&#37;2Emd)",
        "[a](b%&#50;Emd)",
        "[a](b.&#37;6Dd)",
        "[a](b&#37;&#50;&#69;md)",
      ]) {
        expect(mayLinkToADocument(markdown), markdown).toBe(true);
        expect(links(markdown), markdown).toEqual([
          { kind: "PATH", target: "b.md", fragment: null, display: "a" },
        ]);
      }
    });

    it("finds encoded extensions after escaped percents", () => {
      for (const [markdown, target] of [
        ["[a](100%25%2Emd#top)", "100%.md"],
        ["[a](100&#37;.md#top)", "100%.md"],
        ["[a](100&#37;2Emd#top)", "100.md"],
      ]) {
        expect(mayLinkToADocument(markdown), markdown).toBe(true);
        expect(links(markdown), markdown).toEqual([
          { kind: "PATH", target, fragment: "top", display: "a" },
        ]);
      }
    });

    it("finds encoded Markdown extensions in link references", () => {
      for (const [markdown, target] of [
        ["[a][r]\n\n[r]: notes/b&#37;2Emd#top", "notes/b.md"],
        ["[a][r]\n\n[r]: notes/b&#46;md#top", "notes/b.md"],
      ]) {
        expect(mayLinkToADocument(markdown), markdown).toBe(true);
        expect(links(markdown), markdown).toEqual([
          { kind: "PATH", target, fragment: "top", display: "a" },
        ]);
      }
    });

    it("uses the same entity-aware candidate rule for saved revision references", () => {
      for (const markdown of [
        "See [note](notes/b&#46;md#top).",
        "See [note](notes/b&period;&#x6E;ote&#46;md#top).",
        "![pic](pic.png) See [note](notes/b&#x2E;md#top).",
        "![pic](pic.png) See [note](notes/b.m%64#top).",
        "![pic](pic.png) See [note](notes/b&#37;2Emd#top).",
      ]) {
        expect(revisionLinks(markdown), markdown).toEqual(links(markdown));
        expect(revisionLinks(markdown), markdown).not.toEqual([]);
        expect(extractRevisionReferences(markdown).links, markdown).toEqual(extractDocumentLinks(markdown));
      }
    });

    it("finds the link and image of a revision with an encoded link and a managed image", () => {
      const image = "0199f000-0000-7000-8000-000000000011";
      const markdown = `![pic](/api/assets/${image}) See [note](notes/b&#37;2Emd#top).`;
      const { links: found, imageIds } = extractRevisionReferences(markdown);
      expect(found.map(({ kind, target, fragment, display }) => ({ kind, target, fragment, display }))).toEqual([
        { kind: "PATH", target: "notes/b.md", fragment: "top", display: "note" },
      ]);
      expect(found).toEqual(extractDocumentLinks(markdown));
      expect(imageIds).toEqual([image]);
    });

    it("never creates edges for code, images, embeds, external targets or non-Markdown destinations", () => {
      for (const markdown of [
        "See [note](notes/b&#46;png).",
        "See [note](notes/b&#37;2Epng).",
        "See [note](notes/b&#46md).",
        "See [note](notes/b&amp;md).",
        "See `[note](notes/b&#46;md)`.",
        "See `[note](notes/b&#37;2Emd)`.",
        "```\n[note](notes/b&#46;md)\n```",
        "```\n[note](notes/b&#37;2Emd)\n```",
        "![pic](notes/b&#46;md)",
        "![pic](notes/b&#37;2Emd)",
        "![[notes/b&#46;md]]",
        "![[notes/b&#37;2Emd]]",
        "See [site](https://example.com/b&#46;md).",
        "See [site](https://example.com/b&#37;2Emd).",
        "See [site](//example.com/b&#46;md).",
        "See [site](//example.com/b&#37;2Emd).",
        "See [anchor](&#35;top).",
      ]) {
        expect(links(markdown), markdown).toEqual([]);
        expect(revisionLinks(markdown), markdown).toEqual([]);
      }
    });

    it("finds nothing, and does not need to look, in a document with no [[ and no .md", () => {
      expect(extractDocumentLinks("# Title\n\n- [ ] a task\n- [x] done\n\n[site](https://example.com) and [pic](a.png) and `code`.")).toEqual([]);
    });

    it("does not widen the candidate check to ordinary prose with ampersands or percent signs", () => {
      for (const markdown of [
        "R&D and 100% done.",
        "A &amp; B &period; not a link %20",
        "Cost is $5 &mdash; cheap.",
      ]) {
        expect(mayLinkToADocument(markdown), markdown).toBe(false);
        expect(extractDocumentLinks(markdown), markdown).toEqual([]);
      }
    });

    it("may parse prose with a bracket and an entity, but still finds no edge", () => {
      const markdown = "[not a link] A &amp; B";
      expect(mayLinkToADocument(markdown)).toBe(true);
      expect(extractDocumentLinks(markdown)).toEqual([]);
    });
  });

  it("returns nothing for text with no brackets, without parsing", () => {
    expect(extractDocumentLinks("plain text with no links")).toEqual([]);
    expect(extractDocumentLinks("")).toEqual([]);
  });

  it("caps a document's links", () => {
    const many = Array.from({ length: MAX_LINKS_PER_DOCUMENT + 50 }, (_, index) => `[[Note ${index}]]`).join(" ");
    const found = extractDocumentLinks(many);
    expect(found).toHaveLength(MAX_LINKS_PER_DOCUMENT);
    expect(found.at(-1)?.ordinal).toBe(MAX_LINKS_PER_DOCUMENT - 1);
  });

  it("skips a target too long to store and truncates an overlong alias on a code point", () => {
    const longTarget = "x".repeat(513);
    const alias = "😀".repeat(600);
    const found = extractDocumentLinks(`[[${longTarget}]] [[Ok|${alias}]]`);
    expect(found).toHaveLength(1);
    expect(found[0].target).toBe("Ok");
    expect(Array.from(found[0].display ?? "")).toHaveLength(512);
  });

  it("is deterministic", () => {
    const markdown = "[[A]] [b](b.md) [[C#D|e]]";
    expect(extractDocumentLinks(markdown)).toEqual(extractDocumentLinks(markdown));
  });
});

// docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decision 5.
describe("a link in a toggle list's summary", () => {
  const linksAt = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target, fragment, display, line }) => ({ kind, target, fragment, display, line }));

  it("is a PATH link with its line, display and fragment", () => {
    const markdown = "Intro\n\n<details open>\n<summary>See <a href=\"notes/other.md#Setup\">notes</a></summary>\n\nBody\n\n</details>\n";
    expect(linksAt(markdown)).toEqual([{ kind: "PATH", target: "notes/other.md", fragment: "Setup", display: "notes", line: 4 }]);
  });

  it("reads a summary in a block of its own", () => {
    const markdown = "Intro\n\n<details open>\n\n<summary>See <a href=\"notes/other.md\">notes</a></summary>\n\nBody\n\n</details>\n";
    expect(linksAt(markdown)).toEqual([{ kind: "PATH", target: "notes/other.md", fragment: null, display: "notes", line: 5 }]);
  });

  it("counts the summary's own leading whitespace in the link's line", () => {
    const markdown = "<details open>\n\n<summary>\n  See <a href=\"notes/other.md\">notes</a></summary>\n\nBody\n\n</details>\n";
    expect(linksAt(markdown)).toEqual([{ kind: "PATH", target: "notes/other.md", fragment: null, display: "notes", line: 4 }]);
  });

  it("reads a summary link inside a list item with its line", () => {
    const markdown = "- item\n\n  <details open>\n  <summary>See <a href=\"notes/other.md\">notes</a></summary>\n\n  Body\n\n  </details>\n";
    expect(linksAt(markdown)).toEqual([{ kind: "PATH", target: "notes/other.md", fragment: null, display: "notes", line: 4 }]);
  });

  it("does not index a .md href the title's exact policy refuses", () => {
    const markdown = '<details open>\n<summary>See <a href=" notes/other.md">notes</a></summary>\n\nBody\n\n</details>\n';
    expect(extractDocumentLinks(markdown)).toEqual([]);
  });

  it("does not make an edge of an external address, an unsafe scheme, or a protocol-relative one", () => {
    for (const href of ["https://example.com", "javascript:alert(1)", "//evil.example/x"]) {
      // A `.md` link in the same document puts the parse (and the wiki walk) on the path that would read
      // the summary's raw HTML; without it `mayLinkToADocument` skips the parse and the assertion is vacuous.
      const markdown = `<details open>\n<summary>See <a href="${href}">words</a></summary>\n\nBody [other](other.md)\n\n</details>\n`;
      expect(linksAt(markdown).map(({ target }) => target), href).toEqual(["other.md"]);
    }
  });

  it("reads two anchors in order, and two identical anchors get their own lines", () => {
    const two = "<details open>\n<summary><a href=\"a.md\">a</a> and <a href=\"b.md\">b</a></summary>\n\nBody\n\n</details>\n";
    expect(linksAt(two).map(({ target, line }) => [target, line])).toEqual([["a.md", 2], ["b.md", 2]]);
    const lines = "<details open>\n<summary><a href=\"a.md\">same</a>\n<a href=\"a.md\">same</a></summary>\n\nBody\n\n</details>\n";
    expect(linksAt(lines).map(({ target, line }) => [target, line])).toEqual([["a.md", 2], ["a.md", 3]]);
  });

  it("finds the edge when a comment or a block-id marker sits between <details> and its summary", () => {
    for (const gap of ["<!-- -->", "<!-- kh-block-12345678-1234-1234-1234-123456789abc -->"]) {
      const markdown = `<details>\n\n${gap}\n\n<summary>See <a href="notes/other.md">notes</a></summary>\n\nBody\n\n</details>\n`;
      expect(linksAt(markdown), gap).toEqual([{ kind: "PATH", target: "notes/other.md", fragment: null, display: "notes", line: 5 }]);
    }
  });

  it("has no edge for a bare summary or an unclosed <details>, as the page draws neither", () => {
    expect(extractDocumentLinks("<summary>See <a href=\"notes/other.md\">notes</a></summary>\n")).toEqual([]);
    expect(extractDocumentLinks("<details>\n<summary>See <a href=\"notes/other.md\">notes</a></summary>\n\nBody\n")).toEqual([]);
  });

  it("does not read [[x]] in a toggle list's summary as an edge, but keeps a toggle heading's", () => {
    expect(extractDocumentLinks("<details>\n<summary>see [[Page]]</summary>\n\nBody\n\n</details>\n")).toEqual([]);
    const heading = "<details>\n<summary>\n\n## See [[Page]]\n\n</summary>\n\nBody\n\n</details>\n";
    expect(extractDocumentLinks(heading).map(({ kind, target }) => [kind, target])).toEqual([["WIKI", "Page"]]);
  });

  it("pins the extractor version at 3", async () => {
    const { LINK_EXTRACTOR_VERSION } = await import("@/modules/knowledge/domain/document-links");
    expect(LINK_EXTRACTOR_VERSION).toBe(3);
  });
});
