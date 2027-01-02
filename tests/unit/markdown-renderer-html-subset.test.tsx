import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { withoutReviewPaths } from "../fixtures/rendered-markdown";
import { MarkdownBase } from "@/components/knowledge/markdown-base";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { linkLookupKey } from "@/modules/knowledge/domain/link-graph";
import { extractOutline } from "@/shared/markdown/outline";

const render = (markdown: string) => withoutReviewPaths(renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />));
/** The page without the wrapper and without the classes and whitespace that are not the point. */
const shape = (markdown: string) =>
  render(markdown)
    .replace(/^<div[^>]*>|<\/div>$/g, "")
    .replace(/ class="[^"]*"/g, "")
    .replace(/>\s+</g, "><")
    .trim();
const tags = (html: string) => new Set([...html.matchAll(/<([a-z][a-z0-9]*)/gi)].map((match) => match[1].toLowerCase()));

describe("image layout comments", () => {
  const id = "0199f000-0000-7000-8000-000000000011";
  const image = "![Plan](/api/assets/" + id + ")";

  it("renders caption text once below a shared image and keeps linked images free of buttons", () => {
    const marker = "<!-- kh-image caption=照片 %3Cscript%3E%26%3C%2Fscript%3E -->";
    const html = renderToStaticMarkup(<MarkdownBase markdown={image + marker} sharedImages={{ token: "read" }} />);
    expect(html).toContain("/s/read/assets/" + id);
    expect(html).toMatch(/<img [^>]*alt="Plan"[^>]*>.*<\/button>.*>照片 &lt;script&gt;&amp;&lt;\/script&gt;<\/span>/);
    expect(html).not.toContain("<script");
    const linked = render("[" + image + marker + "](/here)");
    expect(linked).toContain('href="/here"');
    expect(linked).toContain("data-kh-caption-text");
    expect(linked).not.toContain("<button");
  });

  it.each(["%00", "x%0Aline", "%GG", "%EE", "x--y", "x%23<img>", 'x" onclick="y'])(
    "does not interpret a malformed caption %s or apply its neighboring layout", value => {
      const html = render(image + "<!-- kh-image width=50% align=right caption=" + value + " -->");
      expect(html).not.toMatch(/data-kh-caption|width:50%|onclick=/);
    },
  );

  it("sizes the preview button and the linked image and keeps shared URLs", () => {
    const markdown = image + "<!-- kh-image width=75% align=right -->\n\n[![Map][pic]<!-- kh-image width=auto align=center -->](/plan)\n\n[pic]: /map.png";
    const html = renderToStaticMarkup(<MarkdownBase markdown={markdown} sharedImages={{ token: "share" }} />);
    expect(html).toContain('/s/share/assets/' + id);
    expect(html).toMatch(/<button [^>]*style="[^"]*width:75%[^"]*"/);
    expect(html).toMatch(/<img [^>]*alt="Map"[^>]*style="[^"]*margin-left:auto[^"]*margin-right:auto/);
    expect(html).not.toContain("kh-image");
  });

  it.each(["width=24% align=center", "width=101% align=right", "width=2.5% align=left",
    "width=50% align=top", 'width=75% align=center" onload="alert(1)', "width=50%;position:fixed align=center",
  ])("rejects invalid layout %s", value => {
    const html = render(image + "<!-- kh-image " + value + " -->");
    expect(html).not.toMatch(/style=|onload=|kh-image/);
  });

  it("ignores nonadjacent markers and never unblocks images", () => {
    const layout = "<!-- kh-image width=50% align=left -->";
    expect(render(image + " " + layout)).not.toContain("width:50%");
    expect(render("![Plan](https://outside.test/plan)" + layout)).not.toContain("<img");
    expect(render("`" + image + layout + "`")).toContain("&lt;!-- kh-image");
  });
});

/**
 * The HTML the reader understands beyond `<br>` and comments
 * (docs/superpowers/specs/2026-10-12-reader-html-subset-design.md): seven tags, written bare. What
 * it does not recognise it shows as the text it was written as — it never lets markup through.
 */
describe("the HTML subset in the rendered document", () => {
  describe("inline tags", () => {
    it.each([["u"], ["sub"], ["sup"], ["kbd"], ["mark"]])("draws <%s> around what it holds", (tag) => {
      expect(shape(`a <${tag}>b</${tag}> c\n`)).toBe(`<p>a <${tag}>b</${tag}> c</p>`);
    });

    it.each([
      ["in upper case", "a <KBD>b</KBD> c\n", "<p>a <kbd>b</kbd> c</p>"],
      ["around Markdown", "<u>**b** and `c`</u>\n", "<p><u><strong>b</strong> and <code>c</code></u></p>"],
      ["nested", "H<sub>2<sup>x</sup></sub>O\n", "<p>H<sub>2<sup>x</sup></sub>O</p>"],
      ["twice in a line", "<kbd>Ctrl</kbd>+<kbd>S</kbd>\n", "<p><kbd>Ctrl</kbd>+<kbd>S</kbd></p>"],
      ["inside emphasis", "**a <mark>b</mark>**\n", "<p><strong>a <mark>b</mark></strong></p>"],
      ["in a list item", "- a <u>b</u>\n", "<ul><li>a <u>b</u></li></ul>"],
      ["in a heading", "## a <u>b</u>\n", '<h2 id="a-b">a <u>b</u></h2>'],
    ])("reads them %s", (_name, markdown, html) => {
      expect(shape(markdown)).toBe(html);
    });

    it("reads them in a table cell", () => {
      expect(shape("| a |\n| - |\n| x<sup>2</sup> |\n")).toContain("<td>x<sup>2</sup></td>");
    });

    it.each([
      ["a tag that is never closed", "a <u>b c\n", "<p>a &lt;u&gt;b c</p>"],
      ["a closing tag with nothing open", "a b</u> c\n", "<p>a b&lt;/u&gt; c</p>"],
      ["a tag closed by another's", "a <u>b</sub> c\n", "<p>a &lt;u&gt;b&lt;/sub&gt; c</p>"],
      ["a tag with an attribute", 'a <u class="x">b</u> c\n', "<p>a &lt;u class=&quot;x&quot;&gt;b&lt;/u&gt; c</p>"],
      ["a tag with a space in it", "a <u >b</u > c\n", "<p>a &lt;u &gt;b&lt;/u &gt; c</p>"],
      ["a self-closing tag", "a <u/> c\n", "<p>a &lt;u/&gt; c</p>"],
      ["a tag that opens in one paragraph and closes in the next", "a <u>b\n\nc</u> d\n", "<p>a &lt;u&gt;b</p><p>c&lt;/u&gt; d</p>"],
      ["a tag outside the subset", "a <span>b</span> <b>c</b>\n", "<p>a &lt;span&gt;b&lt;/span&gt; &lt;b&gt;c&lt;/b&gt;</p>"],
      ["angle brackets that were never HTML to the author", "List<String> and <your-token>\n", "<p>List&lt;String&gt; and &lt;your-token&gt;</p>"],
    ])("leaves %s as the text it was written as", (_name, markdown, html) => {
      expect(shape(markdown)).toBe(html);
    });

    it("keeps an inner tag that was not closed as text, inside the outer one that was", () => {
      expect(shape("<u>a <sub>b</u>\n")).toBe("<p><u>a &lt;sub&gt;b</u></p>");
    });

    it("is inline: around whole paragraphs it stays text", () => {
      const html = render("<u>\n\na\n\n</u>\n");
      expect(tags(html).has("u")).toBe(false);
      expect(html).toContain("&lt;u&gt;");
    });

    it("leaves them as text inside code", () => {
      expect(shape("`<u>a</u>`\n")).toBe("<p><code>&lt;u&gt;a&lt;/u&gt;</code></p>");
    });
  });

  describe("<details>", () => {
    const folded = (open: string, body = "Body **here**.") => `${open}\n\n${body}\n\n</details>\n`;

    it("is a disclosure: its summary, and its body as Markdown", () => {
      expect(shape(folded("<details>\n<summary>More</summary>"))).toBe("<details><summary>More</summary><div><p>Body <strong>here</strong>.</p></div></details>");
    });

    it.each([
      ["with the summary on the opening line", "<details><summary>More</summary>"],
      ["with the summary in a block of its own", "<details>\n\n<summary>More</summary>"],
      ["in upper case", "<DETAILS>\n<SUMMARY>More</SUMMARY>"],
      ["with space around the summary's text", "<details>\n<summary>  More  </summary>"],
    ])("reads the opening %s", (_name, open) => {
      expect(shape(folded(open))).toBe("<details><summary>More</summary><div><p>Body <strong>here</strong>.</p></div></details>");
    });

    it("starts open when written <details open>, and takes no other attribute", () => {
      expect(shape(folded("<details open>\n<summary>More</summary>"))).toMatch(/^<details open=""><summary>More<\/summary>/);
    });

    it("is given a summary when it has none, so it is drawn like the others and not as the browser's own", () => {
      expect(shape(folded("<details>"))).toBe("<details><summary>Details</summary><div><p>Body <strong>here</strong>.</p></div></details>");
      expect(shape(folded("<details>\n<summary></summary>"))).toBe("<details><summary>Details</summary><div><p>Body <strong>here</strong>.</p></div></details>");
    });

    it("holds whatever Markdown its body is, a callout and another <details> included", () => {
      const html = shape(folded("<details>\n<summary>Outer</summary>", "- one\n- two\n\n> [!NOTE]\n> note\n\n<details>\n<summary>Inner</summary>\n\ninner body\n\n</details>"));
      expect(html).toMatch(/^<details><summary>Outer<\/summary><div><ul><li>one<\/li><li>two<\/li><\/ul>/);
      expect(html).toContain('data-callout="note"');
      expect(html).toContain("<details><summary>Inner</summary><div><p>inner body</p></div></details></div></details>");
    });

    it("is found inside a list item", () => {
      expect(shape("- item\n\n  <details>\n  <summary>More</summary>\n\n  body\n\n  </details>\n")).toContain("<details><summary>More</summary><div><p>body</p></div></details>");
    });

    it("has a summary the keyboard can reach and see", () => {
      expect(render(folded("<details>\n<summary>More</summary>"))).toMatch(/<summary class="[^"]*\bkh-focus-ring\b/);
    });

    it.each([
      ["that is never closed", "<details>\n<summary>More</summary>\n\nbody\n"],
      ["with an attribute", '<details class="x">\n<summary>More</summary>\n\nbody\n\n</details>\n'],
      ["with an event handler", '<details ontoggle="alert(1)">\n<summary>More</summary>\n\nbody\n\n</details>\n'],
      ["whose summary holds a tag", "<details>\n<summary><b>More</b></summary>\n\nbody\n\n</details>\n"],
      ["whose summary has an attribute", '<details>\n<summary onclick="x()">More</summary>\n\nbody\n\n</details>\n'],
      ["written without blank lines, which Markdown reads as one piece of HTML", "<details>\n<summary>More</summary>\nbody\n</details>\n"],
    ])("leaves one %s as the text it was written as", (_name, markdown) => {
      const html = render(markdown);
      expect(tags(html).has("details")).toBe(false);
      expect(tags(html).has("summary")).toBe(false);
      expect(html).toContain("&lt;details");
    });

    it("leaves a closing tag with nothing open as text", () => {
      const html = render("a\n\n</details>\n");
      expect(tags(html).has("details")).toBe(false);
      expect(html).toContain("&lt;/details&gt;");
    });

    it("is a block: written inside a line of text it stays text", () => {
      const html = render("a <details> b </details> c\n");
      expect(tags(html).has("details")).toBe(false);
      expect(html).toContain("&lt;details&gt;");
    });
  });

  // docs/superpowers/specs/2026-12-05-toggle-heading-design.md, decisions 1–3.
  describe("a toggle heading", () => {
    const toggle = (opening: string, title = "## Setup", body = "Body **here**.") => `${opening}\n\n${title}\n\n</summary>\n\n${body}\n\n</details>\n`;
    const drawn = '<details><summary><h2 id="setup">Setup</h2></summary><div><p>Body <strong>here</strong>.</p></div></details>';

    it("is a disclosure whose summary holds the heading, with its anchor, and whose body is Markdown", () => {
      expect(shape(toggle("<details>\n<summary>"))).toBe(drawn);
    });

    it.each([
      ["with <summary> in a block of its own", "<details>\n\n<summary>"],
      ["on one line", "<details><summary>"],
      ["in upper case", "<DETAILS>\n<SUMMARY>"],
    ])("reads the opening %s", (_name, opening) => {
      expect(shape(toggle(opening).replace("</summary>", opening === "<DETAILS>\n<SUMMARY>" ? "</SUMMARY>" : "</summary>"))).toBe(drawn);
    });

    it.each([[1], [2], [3]])("draws a level %i heading as that heading", (level) => {
      expect(shape(toggle("<details>\n<summary>", `${"#".repeat(level)} Setup`))).toContain(`<summary><h${level} id="setup">Setup</h${level}></summary>`);
    });

    it("starts open when written <details open>", () => {
      expect(shape(toggle("<details open>\n<summary>"))).toMatch(/^<details open=""><summary><h2/);
    });

    it("gives its summary the class that draws it, and the keyboard's focus ring", () => {
      expect(render(toggle("<details>\n<summary>"))).toMatch(/<summary class="[^"]*\bkh-focus-ring\b[^"]*\bkh-toggle-heading\b/);
      expect(render("<details>\n<summary>More</summary>\n\nbody\n\n</details>\n")).not.toContain("kh-toggle-heading");
    });

    it("keeps the heading's Markdown: emphasis, code and a wikilink as text where there are no links", () => {
      expect(shape(toggle("<details>\n<summary>", "## A *b* `c` [[Page]]"))).toContain('<summary><h2 id="a-b-c-page">A <em>b</em><code>c</code><span>Page</span></h2></summary>');
    });

    it("is listed in the outline like any heading, with the anchor the page gives it", () => {
      const markdown = `## Before\n\n${toggle("<details>\n<summary>", "## Setup", "### Inside")}`;
      expect(extractOutline(markdown).map((entry) => [entry.text, entry.slug])).toEqual([["Before", "before"], ["Setup", "setup"], ["Inside", "inside"]]);
      const ids = [...render(markdown).matchAll(/<h[23][^>]*\bid="([^"]*)"/g)].map((match) => match[1]);
      expect(ids).toEqual(["before", "setup", "inside"]);
    });

    it("nests in a toggle list, a list item and another toggle heading", () => {
      expect(shape(`<details>\n<summary>Outer</summary>\n\n${toggle("<details>\n<summary>")}\n</details>\n`)).toBe(`<details><summary>Outer</summary><div>${drawn}</div></details>`);
      expect(shape(toggle("<details>\n<summary>", "## Outer", toggle("<details>\n<summary>", "### Inner", "x")))).toContain('<summary><h3 id="inner">Inner</h3></summary><div><p>x</p></div></details></div></details>');
      expect(shape("- item\n\n  <details>\n  <summary>\n\n  ## Setup\n\n  </summary>\n\n  body\n\n  </details>\n")).toContain('<details><summary><h2 id="setup">Setup</h2></summary><div><p>body</p></div></details>');
    });

    it.each([
      ["whose heading is level 4", toggle("<details>\n<summary>", "#### Setup")],
      ["whose heading is level 6", toggle("<details>\n<summary>", "###### Setup")],
      ["whose title is seven hashes, which is no heading", toggle("<details>\n<summary>", "####### Setup")],
      ["whose title is a paragraph", toggle("<details>\n<summary>", "Setup")],
      ["whose summary holds a heading and a paragraph", toggle("<details>\n<summary>", "## Setup\n\nmore")],
      ["whose summary holds two headings", toggle("<details>\n<summary>", "## A\n\n## B")],
      ["whose summary is empty", "<details>\n<summary>\n\n</summary>\n\nbody\n\n</details>\n"],
      ["whose summary is never closed", "<details>\n<summary>\n\n## Setup\n\nbody\n\n</details>\n"],
      ["that is never closed", "<details>\n<summary>\n\n## Setup\n\n</summary>\n\nbody\n"],
      ["with text after <summary>", toggle("<details>\n<summary>x")],
      ["with an attribute on <details>", toggle('<details class="x">\n<summary>')],
      ["with an event handler on <details>", toggle('<details ontoggle="alert(1)">\n<summary>')],
      ["with an attribute on <summary>", toggle('<details>\n<summary onclick="alert(1)">')],
      ["with an attribute on </summary>", toggle("<details>\n<summary>").replace("</summary>", '</summary class="x">')],
      ["with a space in <summary>", toggle("<details>\n<summary >")],
    ])("leaves one %s as the text it was written as", (_name, markdown) => {
      const html = render(markdown);
      expect(tags(html).has("details")).toBe(false);
      expect(tags(html).has("summary")).toBe(false);
      expect(html).toContain("&lt;details");
    });

    it("is no heading when written without blank lines around it: Markdown reads that as one piece of HTML, a plain summary", () => {
      const html = shape("<details>\n<summary>\n## Setup\n</summary>\n\nbody\n\n</details>\n");
      expect(html).toBe("<details><summary>## Setup</summary><div><p>body</p></div></details>");
    });

    it("decides an opening that is not one before pairing, so the toggle around it keeps its closing tag", () => {
      const html = shape(`<details>\n<summary>Outer</summary>\n\n${toggle("<details>\n<summary>", "#### Deep", "body").replace(/<\/details>\n$/, "")}\n</details>\n`);
      expect(html).toMatch(/^<details><summary>Outer<\/summary><div>&lt;details&gt;/);
      expect(html).toContain('<h4 id="deep">Deep</h4>');
      expect(html.match(/<details>/g)).toHaveLength(1);
    });
  });

  // docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decision 3a.
  describe("a link in a toggle list's title", () => {
    const folded = (open: string, body = "Body **here**.") => `${open}\n\n${body}\n\n</details>\n`;
    const anchor = (href: string, text = "words") => `<a href="${href}">${text}</a>`;
    const summaryInner = (markdown: string) => /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(render(markdown))?.[1] ?? "";
    const linked = { [linkLookupKey("PATH", "notes/other.md")]: { status: "RESOLVED" as const, basePath: "/w/ws/knowledge/src/doc", title: "Other", ambiguousWith: 0 } };

    it("draws text, a link and text, the link as an external link", () => {
      const html = render(folded(`<details>\n<summary>Outer ${anchor("https://example.com")} here</summary>`));
      expect(summaryInner(folded(`<details>\n<summary>Outer ${anchor("https://example.com")} here</summary>`))).toContain("Outer ");
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noreferrer noopener"');
      expect(html).toContain(">words");
      expect(html).toMatch(/<\/a>\s* here<\/summary>/);
    });

    it("draws a relative .md link through the document path, with and without links", () => {
      const markdown = folded('<details>\n<summary>See <a href="notes/other.md">notes</a></summary>');
      expect(summaryInner(markdown)).toContain("See ");
      expect(shape(markdown)).toContain("<summary>See <span>notes</span></summary>");
      const rendered = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} links={linked} />);
      expect(rendered).toContain('href="/w/ws/knowledge/src/doc"');
      expect(rendered).toContain(">notes</a>");
    });

    it("reads escaped text and an escaped href back as the characters", () => {
      const html = render(folded('<details>\n<summary>a &amp; b <a href="https://e.example/x?a=1&amp;b=2">a &amp; b</a></summary>'));
      expect(html).toContain("a &amp; b ");
      expect(html).toContain('href="https://e.example/x?a=1&amp;b=2"');
      expect(summaryInner(folded('<details>\n<summary>a &amp; b <a href="https://e.example/x?a=1&amp;b=2">a &amp; b</a></summary>'))).toContain("a &amp; b");
    });

    it("round-trips an escaped href: an angle bracket and a quote decode before the URL policy", () => {
      const resolved = {
        [linkLookupKey("PATH", "notes/a<b.md")]: { status: "RESOLVED" as const, basePath: "/w/ws/a", title: "A", ambiguousWith: 0 },
        [linkLookupKey("PATH", 'x"y.md')]: { status: "RESOLVED" as const, basePath: "/w/ws/x", title: "X", ambiguousWith: 0 },
      };
      for (const [escaped, base] of [["notes/a&lt;b.md", "/w/ws/a"], ["x&quot;y.md", "/w/ws/x"]]) {
        const markdown = folded(`<details>\n<summary><a href="${escaped}">words</a></summary>`);
        expect(shape(markdown), escaped).toContain("<details><summary>");
        expect(renderToStaticMarkup(<MarkdownRenderer markdown={markdown} links={resolved} />), escaped).toContain(`href="${base}"`);
      }
    });

    it.each([
      ["on the opening line", "<details><summary>Outer <a href=\"https://example.com\">words</a></summary>"],
      ["in a block of its own", "<details>\n\n<summary>Outer <a href=\"https://example.com\">words</a></summary>"],
    ])("reads a summary %s", (_name, open) => {
      const html = shape(folded(open));
      expect(summaryInner(folded(open))).toContain("Outer ");
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain("<details>");
    });

    it("reads two links and a link at either end", () => {
      const two = shape(folded('<details>\n<summary><a href="https://a.example">a</a> and <a href="https://b.example">b</a></summary>'));
      expect(two.match(/<a /g)).toHaveLength(2);
      expect(two).toContain('href="https://a.example"');
      expect(two).toContain('href="https://b.example"');
      const start = shape(folded('<details>\n<summary><a href="https://example.com">Outer</a> words</summary>'));
      expect(start).toMatch(/<summary><a [^>]*href="https:\/\/example.com"[^>]*>Outer/);
      const end = shape(folded('<details>\n<summary>See <a href="https://example.com">notes</a></summary>'));
      expect(end).toMatch(/See <a [^>]*href="https:\/\/example.com"[^>]*>notes<.*<\/a><\/summary>/);
    });

    it("marks a toggle list's summary in mdast data, never as an author-visible attribute", () => {
      const html = render(folded('<details>\n<summary>Outer words</summary>'));
      expect(html).not.toContain("khToggleListSummary");
    });

    it("still reads an empty summary as Details", () => {
      expect(shape(folded("<details>\n<summary></summary>"))).toBe("<details><summary>Details</summary><div><p>Body <strong>here</strong>.</p></div></details>");
      expect(shape(folded("<details>\n<summary>   </summary>"))).toBe("<details><summary>Details</summary><div><p>Body <strong>here</strong>.</p></div></details>");
    });

    it("keeps the outer shell case-insensitive and the inner anchor exact", () => {
      expect(shape(folded("<DETAILS>\n<SUMMARY>Outer <a href=\"https://example.com\">words</a></SUMMARY>"))).toContain('href="https://example.com"');
      const upper = render(folded('<DETAILS>\n<SUMMARY>Outer <A HREF="https://example.com">words</A></SUMMARY>'));
      expect(tags(upper).has("details")).toBe(false);
      expect(tags(upper).has("summary")).toBe(false);
      expect(upper).toContain("&lt;DETAILS&gt;");
    });

    it("keeps the summary and draws the words as text for an unsafe href", () => {
      for (const href of ["javascript:alert(1)", "data:text/html,x", "//evil.example/x"]) {
        const markdown = folded(`<details>\n<summary>Outer <a href="${href}">words</a> here</summary>`);
        const html = render(markdown);
        expect(tags(html).has("details"), href).toBe(true);
        expect(summaryInner(markdown), href).toContain("Outer words here");
        expect(html, href).not.toContain(`href="${href}"`);
      }
    });

    it.each([
      ["an attribute on the anchor", '<a href="https://e.example" onclick="x()">words</a>'],
      ["a second attribute", '<a href="https://e.example" target="_blank">words</a>'],
      ["an upper-case anchor", '<A HREF="https://e.example">words</A>'],
      ["a single-quoted href", "<a href='https://e.example'>words</a>"],
      ["an empty link text", '<a href="https://e.example"></a>'],
      ["a nested tag", "<a href=\"https://e.example\"><b>words</b></a>"],
      ["a nested summary", '<summary><a href="https://e.example">words</a></summary>'],
      ["a raw ampersand entity", '<a href="jav&#x61;script:alert(1)">words</a>'],
    ])("leaves a whole <details> as text in the opening-line form for %s", (_name, inner) => {
      const html = render(folded(`<details>\n<summary>Outer ${inner}</summary>`));
      expect(tags(html).has("details")).toBe(false);
      expect(tags(html).has("summary")).toBe(false);
      expect(html).toContain("&lt;details");
    });

    it.each([
      ["an attribute on the anchor", '<a href="https://e.example" onclick="x()">words</a>'],
      ["a second attribute", '<a href="https://e.example" target="_blank">words</a>'],
      ["an upper-case anchor", '<A HREF="https://e.example">words</A>'],
      ["a single-quoted href", "<a href='https://e.example'>words</a>"],
      ["an empty link text", '<a href="https://e.example"></a>'],
      ["a nested tag", "<a href=\"https://e.example\"><b>words</b></a>"],
      ["a nested summary", '<summary><a href="https://e.example">words</a></summary>'],
      ["a raw ampersand entity", '<a href="jav&#x61;script:alert(1)">words</a>'],
    ])("keeps the Details fallback in the block form for %s", (_name, inner) => {
      const html = shape(folded(`<details>\n\n<summary>Outer ${inner}</summary>`));
      expect(html).toMatch(/^<details><summary>Details<\/summary><div>/);
      expect(html).toContain("&lt;summary");
    });

    it("leaves a literal [x](y) in a summary as text", () => {
      expect(summaryInner(folded("<details>\n<summary>[x](y)</summary>"))).toBe("[x](y)");
    });

    it("rejects a 10,000-character unterminated summary linearly", () => {
      const started = Date.now();
      const html = render(`<details>\n<summary>${"x".repeat(10_000)}`);
      expect(tags(html).has("details")).toBe(false);
      expect(Date.now() - started).toBeLessThan(2_000);
    });
  });

  describe("lets no markup through", () => {
    // Elements the renderer itself makes from this Markdown: a paragraph, the subset, and nothing else.
    const allowed = new Set(["div", "p", "u", "sub", "sup", "kbd", "mark", "details", "summary", "br"]);
    it.each([
      ["<script>alert(1)</script>"],
      ["<img src=x onerror=alert(1)>"],
      ["<iframe src=\"https://example.com\"></iframe>"],
      ["<svg onload=alert(1)><circle /></svg>"],
      ["<a href=\"javascript:alert(1)\">x</a>"],
      ["<u onclick=\"alert(1)\">x</u>"],
      ["<u\nonclick=alert(1)>x</u>"],
      ["<u/onclick=alert(1)>x</u>"],
      ["<kbd style=\"position:fixed\">x</kbd>"],
      ["<mark><script>alert(1)</script></mark>"],
      ["<u><img src=x onerror=alert(1)></u>"],
      ["<details open ontoggle=alert(1)>\n<summary>x</summary>\n\nbody\n\n</details>"],
      ["<details open=\"\" id=x>\n\nbody\n\n</details>"],
      ["<details>\n<summary><img src=x onerror=alert(1)></summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>x</summary><script>alert(1)</script>\n\nbody\n\n</details>"],
      ["<DeTaIlS oNtOgGlE=alert(1) open>\n\nbody\n\n</DeTaIlS>"],
      ["<style>body{display:none}</style>"],
      ["<form action=\"https://example.com\"><input name=q></form>"],
      ["<base href=\"https://example.com/\">"],
      ["<u>x</u><!-- --><script>alert(1)</script>"],
      // Toggle headings (2026-12-05 toggle heading spec): a heading is the one block a summary may hold.
      ["<details>\n<summary>\n\n## x <script>alert(1)</script>\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n## x <img src=x onerror=alert(1)>\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n<script>alert(1)</script>\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n## x\n\n<script>alert(1)</script>\n\n</summary>\n\nbody\n\n</details>"],
      ["<details ontoggle=alert(1)>\n<summary>\n\n## x\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary onclick=alert(1)>\n\n## x\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n## x\n\n</summary onclick=alert(1)>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n## x\n\n</summary>\n\n<details>\n<summary>\n\n## y\n\n</summary>\n\nbody"],
      ["<details>\n<summary>\n\n## x\n\n</summary>\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n####### x\n\n</summary>\n\nbody\n\n</details>"],
      ["<details>\n<summary>\n\n<h2 onclick=alert(1)>x</h2>\n\n</summary>\n\nbody\n\n</details>"],
    ])("%s", (markdown) => {
      const html = render(`${markdown}\n`);
      // A toggle heading's title is the Markdown heading it was written as; the renderer makes it, not the author.
      for (const tag of tags(html)) expect([...allowed, "h2", "h3", "h4"], `<${tag}> in ${html}`).toContain(tag);
      expect(html).not.toMatch(/<(script|img|iframe|svg|a|style|form|input|base)\b/i);
      // The only attributes are the wrapper's and the elements' classes, `open`, and a heading's anchor (the slug's
      // alphabet: letters, numbers, `_` and `-`, so nothing an attribute could be smuggled in).
      expect(html.replace(/ class="[^"]*"/g, "").replace(/<details open="">/g, "<details>").replace(/(<h[1-6]) id="[\p{L}\p{M}\p{N}_-]*"/gu, "$1")).not.toMatch(/<[a-z][a-z0-9]*\s[^>]*>/i);
    });
  });

  it("is not drawn where the editor's look is stood in for: there the tags are the text the editor shows", () => {
    const html = renderToStaticMarkup(<MarkdownBase markdown={"a <u>b</u>\n\n<details>\n\nbody\n\n</details>\n"} />);
    expect(tags(html).has("u")).toBe(false);
    expect(tags(html).has("details")).toBe(false);
    expect(html).toContain("&lt;u&gt;b&lt;/u&gt;");
  });

  it("keeps the tags out of the outline, and the page's ids the outline's", () => {
    const markdown = "## Press <kbd>Ctrl</kbd> twice\n\n## H<sub>2</sub>O\n";
    const outline = extractOutline(markdown);
    expect(outline.map((entry) => entry.text)).toEqual(["Press Ctrl twice", "H2O"]);
    const ids = [...render(markdown).matchAll(/<h2[^>]*\bid="([^"]*)"/g)].map((match) => match[1]);
    expect(ids).toEqual(outline.map((entry) => entry.slug));
  });
});

it('shows summary characters escaped by the editor as text, never markup', () => {
  const html = shape('<details>\n<summary>A &amp; B &lt;img src=x&gt;</summary>\n\nbody\n\n</details>');
  expect(html).toContain('<summary>A &amp; B &lt;img src=x&gt;</summary>');
  expect(tags(html).has('img')).toBe(false);
});

// The href policy through the whole reader: a strict-shape anchor whose href it refuses keeps the toggle and
// draws its words as text, in either placement (2026-12-08 spec, decision 4).
describe("the summary href policy in the reader", () => {
  const folded = (open: string) => `${open}\n\nBody\n\n</details>\n`;
  const summaryInner = (markdown: string) => /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(render(markdown))?.[1] ?? "";
  const REFUSED: [string, string][] = [
    ["a leading space", " https://e.example"],
    ["a trailing space", "https://e.example "],
    ["an upper-case scheme", "HTTPS://E.EXAMPLE"],
    ["a mixed-case scheme", "JaVaScRiPt:alert(1)"],
    ["a space before the scheme", " javascript:alert(1)"],
    ["a tab inside the scheme", "java\tscript:alert(1)"],
    ["a newline inside the scheme", "java\nscript:alert(1)"],
    ["a leading control character", "\u0001https://e.example"],
    ["vbscript", "vbscript:alert(1)"],
    ["a backslash path", "/\\evil"],
    ["a backslash scheme", "https:\\\\evil"],
    ["a space in the scheme", "java script:alert(1)"],
    ["tel", "tel:123"],
  ];

  it.each(REFUSED)("opening-line: refuses %s and keeps the words", (_name, href) => {
    const markdown = folded(`<details open>\n<summary>Outer <a href="${href}">words</a> here</summary>`);
    const html = render(markdown);
    expect(summaryInner(markdown)).toContain("Outer words here");
    expect(html).toContain("<details");
    expect(html).not.toContain(`href="${href}"`);
  });

  it.each(REFUSED)("block form: refuses %s and keeps the words", (_name, href) => {
    const markdown = folded(`<details open>\n\n<summary>Outer <a href="${href}">words</a> here</summary>`);
    const html = render(markdown);
    expect(summaryInner(markdown)).toContain("Outer words here");
    expect(html).toContain("<details");
    expect(html).not.toContain(`href="${href}"`);
  });

  it("draws a once-encoded entity only as the literal relative string it is", () => {
    const markdown = folded('<details open>\n<summary><a href="&amp;#x6a;avascript:x">words</a></summary>');
    const html = render(markdown);
    expect(html).toContain('href="&amp;#x6a;avascript:x"');
    expect(html).not.toContain("javascript:");
  });

  it("leaves a raw entity anchor structurally invalid, so the opening line stays text", () => {
    const html = render(folded('<details open>\n<summary>Outer <a href="jav&#x61;script:alert(1)">words</a> here</summary>'));
    expect(tags(html).has("details")).toBe(false);
    expect(html).toContain("&lt;details");
  });

  it("leaves a raw entity anchor in the block form to the Details fallback", () => {
    const html = shape(folded('<details open>\n\n<summary>Outer <a href="jav&#x61;script:alert(1)">words</a> here</summary>'));
    expect(html).toMatch(/^<details[^>]*><summary>Details<\/summary><div>/);
    expect(html).toContain("&lt;summary");
  });
});
