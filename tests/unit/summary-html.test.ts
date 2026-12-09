import { describe, expect, it } from "vitest";
import {
  decodeSummaryHref,
  decodeSummaryText,
  escapeSummaryHref,
  escapeSummaryText,
  summaryHrefAllowed,
  summaryInner,
  summarySegments,
} from "@/shared/markdown/summary-html";

describe("summary text and href escaping", () => {
  it("escapes only what the summary line cannot hold raw", () => {
    expect(escapeSummaryText("a & b < c > d")).toBe("a &amp; b &lt; c &gt; d");
    expect(escapeSummaryText("plain")).toBe("plain");
  });

  it("escapes an href's quote and angle brackets, and decodes them back once", () => {
    const href = `https://e.example/x?a=1&b="c"<d>`;
    const escaped = escapeSummaryHref(href);
    expect(escaped).toBe("https://e.example/x?a=1&amp;b=&quot;c&quot;&lt;d&gt;");
    expect(escaped).not.toContain('"');
    expect(escapeSummaryHref(href)).not.toMatch(/<|>/);
    expect(decodeSummaryHref(escaped)).toBe(href);
    expect(decodeSummaryText("a &amp; b &lt; c &gt; &quot;")).toBe('a & b < c > &quot;');
    expect(decodeSummaryHref("&amp;&lt;&gt;&quot;")).toBe('&<>"');
  });
});

describe("summaryHrefAllowed", () => {
  it.each([
    "/path",
    "./x",
    "../x",
    "notes/other.md",
    "notes/my file.md",
    "notes/a<b.md",
    'notes/a"b.md',
    "notes/a>b.md",
    "#heading",
    "?query",
    "a/b:c",
    "https://example.com",
    "http://example.com/a?b=1&c=2",
    "mailto:a@b.c",
    "&#x6a;avascript:x",
    "jav&#x61;script:alert(1)",
  ])("allows %j", (href) => {
    expect(summaryHrefAllowed(href)).toBe(true);
  });

  it.each([
    "",
    "   ",
    " https://example.com",
    "https://example.com ",
    "\u00a0https://example.com",
    "https://example.com\u00a0",
    "https://example.com\ufeff",
    "HTTPS://EXAMPLE.COM",
    "HTTPS://e.example",
    "Mailto:a@b.c",
    "JaVaScRiPt:alert(1)",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,x",
    "vbscript:x",
    "blob:https://e.example/x",
    "file:///etc/passwd",
    "tel:123",
    "ftp://example.com",
    "irc://example.com",
    "ircs://example.com",
    "xmpp:a@b.c",
    "//evil.example/x",
    "/\\evil.example",
    "http:\\\\evil.example",
    "https://e/a\\b",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "java script:alert(1)",
    "ja&vascript:alert(1)",
    "noscheme:but-a-colon",
  ])("rejects %j", (href) => {
    expect(summaryHrefAllowed(href)).toBe(false);
  });

  it("rejects a C0 control character anywhere, including a NUL, and DEL", () => {
    expect(summaryHrefAllowed("https://e.example/a\u0000b")).toBe(false);
    expect(summaryHrefAllowed("https://e.example/a\u007fb")).toBe(false);
  });
});

describe("summarySegments", () => {
  it("reads plain text as one segment", () => {
    expect(summarySegments("Outer words")).toEqual([{ kind: "text", text: "Outer words", offset: 0 }]);
  });

  it("reads text, a link and text, with each segment's own offset", () => {
    const inner = 'Outer <a href="https://example.com">words</a> here';
    expect(summarySegments(inner)).toEqual([
      { kind: "text", text: "Outer ", offset: 0 },
      { kind: "link", href: "https://example.com", text: "words", offset: 6, length: 39 },
      { kind: "text", text: " here", offset: 45 },
    ]);
  });

  it("decodes the writer's entities once", () => {
    expect(summarySegments('a &amp; b <a href="https://e.example/x?a=1&amp;b=2">a &amp; b</a>')).toEqual([
      { kind: "text", text: "a & b ", offset: 0 },
      { kind: "link", href: "https://e.example/x?a=1&b=2", text: "a & b", offset: 10, length: 55 },
    ]);
  });

  it("is empty for an empty summary, and never an empty text segment", () => {
    expect(summarySegments("")).toEqual([]);
  });

  it.each([
    ["a nested tag", "a <b>x</b>"],
    ["a nested summary", "<summary>x</summary>"],
    ["a single-quoted href", "<a href='https://e.example'>x</a>"],
    ["an upper-case anchor", '<A HREF="https://e.example">x</A>'],
    ["an extra attribute", '<a href="https://e.example" target="_blank">x</a>'],
    ["an event handler", '<a href="https://e.example" onclick="x()">x</a>'],
    ["an empty link text", '<a href="https://e.example"></a>'],
    ["a raw ampersand entity in the href", '<a href="jav&#x61;script:alert(1)">x</a>'],
    ["an unterminated anchor", '<a href="https://e.example">x'],
    ["a bare closing angle bracket", "a > b"],
  ])("rejects %s", (_name, inner) => {
    expect(summarySegments(inner)).toBeNull();
  });

  it("scans a 10,000-character unterminated anchor in linear time, without backtracking", () => {
    const started = Date.now();
    expect(summarySegments(`<a href="https://e.example">${"x".repeat(10_000)}`)).toBeNull();
    expect(summarySegments("x".repeat(10_000))).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("summaryInner", () => {
  it("finds a whole-line summary and its inner offset", () => {
    expect(summaryInner("<summary>Outer words</summary>")).toEqual({ inner: "Outer words", index: 9 });
  });

  it("finds a summary on a <details> opening line, with its offset in the whole line", () => {
    const html = '<details open>\n<summary>Outer <a href="https://example.com">words</a></summary>';
    const found = summaryInner(html);
    expect(found?.inner).toBe('Outer <a href="https://example.com">words</a>');
    expect(html.slice(found!.index)).toBe(found!.inner + "</summary>");
  });

  it("is case-insensitive about the outer shell", () => {
    expect(summaryInner("<DETAILS>\n<SUMMARY>More</SUMMARY>")).toEqual({ inner: "More", index: 19 });
  });

  it("is not a summary for an attribute on <summary> or a missing close, and a tag inside is not its text", () => {
    expect(summarySegments(summaryInner("<summary><b>x</b></summary>")!.inner)).toBeNull();
    expect(summaryInner('<summary class="x">x</summary>')).toBeNull();
    expect(summaryInner("<summary>x")).toBeNull();
    expect(summaryInner("plain text")).toBeNull();
  });

  it("does not backtrack on a 10,000-character unterminated summary", () => {
    const started = Date.now();
    expect(summaryInner(`<summary>${"x".repeat(10_000)}`)).toBeNull();
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
