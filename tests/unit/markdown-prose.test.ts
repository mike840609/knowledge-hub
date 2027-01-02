import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";
import { MARKDOWN_PROSE } from "@/components/knowledge/markdown-prose";

// docs/superpowers/specs/2026-10-20-reader-measure-and-heading-scale-design.md
const classes = MARKDOWN_PROSE.split(/\s+/);
const fontSize = (config.theme as { fontSize: Record<string, [string, { lineHeight: string }]> }).fontSize;

describe("the prose measure", () => {
  it("holds running text to the measure", () => {
    expect(classes).toContain("[&_:is(p,ul,ol,dl,blockquote,h1,h2,h3,h4,h5,h6)]:max-w-measure");
  });

  it("leaves tables and code the whole reading column", () => {
    expect(classes.filter((name) => name.includes("max-w-"))).toEqual(["[&_:is(p,ul,ol,dl,blockquote,h1,h2,h3,h4,h5,h6)]:max-w-measure"]);
  });
});

describe("the heading scale", () => {
  // Reader typography spec (2026-12-10) §3: Notion's 30/24/20 for h1–h3, more room above a heading than
  // below it, so a heading sits on its own section; all semibold, since size and room now tell h2 from h3.
  it.each([
    ["h1", "text-display-lg", "mt-6"],
    ["h2", "text-display", "mt-6"],
    ["h3", "text-heading", "mt-5"],
    ["h4", "text-subheading", "mt-4"],
    ["h5", "text-reading", "mt-4"],
    ["h6", "text-reading", "mt-4"],
  ])("sets %s in %s with %s above and mb-1 below, semibold", (level, size, above) => {
    expect(classes).toEqual(expect.arrayContaining([`[&_${level}]:${size}`, `[&_${level}]:${above}`, `[&_${level}]:mb-1`, `[&_${level}]:font-semibold`]));
  });

  it("no longer sets h3 medium", () => {
    expect(classes).not.toContain("[&_h3]:font-medium");
  });

  // Paragraph spacing amendment (2026-12-10): a paragraph break has to read larger than a line break. Notion's
  // block pitch is a third more than its 24px line; on our 26px line that is 8px between blocks, not 4.
  it("keeps 8px between blocks of text and 4px between list items", () => {
    for (const tag of ["p", "ul", "ol"]) expect(classes).toContain(`[&_${tag}]:my-2`);
    expect(classes).toContain("[&_li]:my-1");
    expect(classes).not.toContain("[&_p]:my-1");
  });

  it("centres a to-do's native box on a 26px line", () => {
    expect(classes).toContain("[&_li.task-list-item_input]:top-[6px]");
  });

  it("hangs a to-do's native box in the gutter, as the editor's drawn box is", () => {
    expect(classes).toContain("[&_li.task-list-item_input]:absolute");
    expect(classes).toContain("[&_li.task-list-item_input]:left-[var(--kh-task-left)]");
  });

  it("sets no heading in a UI size smaller than body text", () => {
    for (const level of ["h1", "h2", "h3", "h4", "h5", "h6"]) {
      const size = classes.find((name) => name.startsWith(`[&_${level}]:text-`) && name.slice(`[&_${level}]:text-`.length) in fontSize)!;
      expect(parseInt(fontSize[size.slice(`[&_${level}]:text-`.length)][0])).toBeGreaterThanOrEqual(parseInt(fontSize.reading[0]));
    }
  });

  it("tells h6 from h5 by colour", () => {
    expect(classes).toContain("[&_h6]:text-kh-text-muted");
  });

  it("sets body text 16 on 26", () => {
    expect(fontSize.reading).toEqual(["16px", expect.objectContaining({ lineHeight: "26px" })]);
  });

  it("has a 30px h1 step on the 2px grid", () => {
    expect(fontSize["display-lg"]).toEqual(["30px", expect.objectContaining({ lineHeight: "38px" })]);
  });
});

describe("quotes", () => {
  // Reader typography spec (2026-12-10) §5: a quote is content, so it keeps the text colour, and its rule is
  // drawn in that colour. A callout is a quote in the editor's DOM and keeps its own rule.
  it("draws a quote with a text-coloured rule and unmuted text, and never a callout", () => {
    const quote = "[&_blockquote:not([data-callout])]";
    expect(classes).toEqual(expect.arrayContaining([`${quote}:border-l-[3px]`, `${quote}:border-current`, `${quote}:text-kh-text`]));
    expect(classes).not.toContain("[&_blockquote]:text-kh-text-muted");
    expect(classes).not.toContain("[&_blockquote]:border-kh-border");
  });
});

describe("inline code", () => {
  it("is a chip only outside a code block, where its padding would indent the block's first line", () => {
    expect(classes.filter((name) => name.startsWith("[&_code]"))).toEqual([]);
    expect(classes).toContain("[&_:not(pre)>code]:px-1");
  });
});

// The margin and padding scales are replaced (tailwind.config.ts): a step not on the ladder, like `mt-8`, compiles to
// nothing, and a class-string test alone would not notice (editor page polish, review round 3).
it("uses only margin and padding steps the replaced scales define", () => {
  const theme = config.theme as { margin: Record<string, string>; padding: Record<string, string> };
  const spacing = classes.map(name => name.split(":").pop()!).map(name => /^-?(m|p)[trblxy]?-(.+)$/.exec(name)).filter(match => match !== null);
  expect(spacing.length).toBeGreaterThan(10);
  for (const [name, kind, step] of spacing) expect(Object.keys(kind === "m" ? theme.margin : theme.padding), name).toContain(step);
});

// Chromium can invalidate every paragraph on an unrelated [hidden] change
// when the :has() check for the discussions rail targets individual blocks.
it("applies Full width once on the column for every element using the prose measure", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // The toolbar can opt out while Markdown hides an open rail. The rule must
  // still end at the column, with no descendant combinator after it.
  const columns = css.match(/\[data-full-width\][^{]*:not\(:has\([^{]*data-review-open[^{]*\.kh-reading-column(?::where\(:not\(\[data-comments-suspended\]\)\))?\s*\{[^}]*--kh-prose-measure:\s*none/g);
  expect(columns).toHaveLength(1);
  expect(css).not.toMatch(/:has\([^{]*\.kh-reading-column :is\(p,/);
});

// A toggle heading's summary takes its heading's size, so the chevron's 1lh is the heading's line; the two lists
// drifted apart once (reader typography spec, 2026-12-10, review), so they are read side by side here.
it("sizes a toggle heading's summary as the prose sizes its heading", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const level of ["h1", "h2", "h3"]) {
    const summary = new RegExp(`summary\\.kh-toggle-heading:has\\(> ${level}\\) \\{\\s*@apply (text-[\\w-]+);`).exec(css)?.[1];
    expect(summary, level).toBeDefined();
    expect(classes, level).toContain(`[&_${level}]:${summary}`);
  }
});
