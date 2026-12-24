import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GuideContentBlock } from "@/components/imports/import-guide";
import { CALLOUTS } from "@/components/knowledge/markdown-callout";

/**
 * A note in the user guide is a `note` callout (design contract, "Callouts"): the quote's 2px line in the note's
 * colour, no fill and no box, and a title row of the note's glyph and name, with the body in the text colour.
 */
describe("a guide note", () => {
  const note = { kind: "note" as const, text: "Rename and edit in one sync and it becomes a `new` document." };
  const classesOf = (html: string) => html.match(/<div role="note" class="([^"]*)"/)?.[1].split(" ") ?? [];

  it("is drawn as a note callout: the line, no fill, no box", () => {
    const html = renderToStaticMarkup(<GuideContentBlock block={note} caption="Limits" />);
    const classes = classesOf(html);
    expect(classes).toEqual(expect.arrayContaining(["border-l-2", CALLOUTS.note.line, "text-kh-text"]));
    expect(classes.filter(name => /^(?:bg-|rounded)/.test(name))).toEqual([]);
    expect(classes).not.toContain("border-kh-primary");
  });

  it("names its kind in a title row with the note's glyph, and keeps the body's inline code", () => {
    const html = renderToStaticMarkup(<GuideContentBlock block={note} caption="Limits" />);
    const glyph = html.match(/<svg[^>]*>/)?.[0] ?? "";
    expect(glyph).toContain('aria-hidden="true"');
    expect(glyph).toContain("lucide-info");
    expect(glyph).toContain(CALLOUTS.note.glyph);
    expect(html).toContain(">Note</div>");
    expect(html).toMatch(/<p class="mt-1">Rename and edit in one sync and it becomes a <code[^>]*>new<\/code> document\.<\/p>/);
  });

  it("takes the title in the guide's own language", () => {
    const html = renderToStaticMarkup(<GuideContentBlock block={note} caption="限制" noteTitle="附註" />);
    expect(html).toContain(">附註</div>");
    expect(html).not.toContain(">Note</div>");
  });
});
