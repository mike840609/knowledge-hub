import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UserGuideNavigation } from "@/components/help/user-guide-navigation";
import { OutlineDisclosure, OutlineRail } from "@/components/knowledge/document-outline";

const entries = [{ slug: "one", text: "One", level: 0 }, { slug: "two", text: "Two", level: 1 }] as never;
const text = (html: string) => html.replace(/<[^>]+>/g, "|");

describe("an outline that stands beside the page", () => {
  it("has a name for assistive technology and prints none", () => {
    const html = renderToStaticMarkup(<OutlineRail entries={entries} activeSlug="one" />);
    expect(html).toContain('aria-label="On this page"');
    expect(text(html)).not.toContain("On this page");
  });

  it("folded, says what opening it shows", () => {
    expect(text(renderToStaticMarkup(<OutlineDisclosure entries={entries} activeSlug="one" />))).toContain("On this page");
  });

  it("is the same in the guide", () => {
    const html = renderToStaticMarkup(<UserGuideNavigation locale="en" sections={[{ id: "sync", title: "Daily sync" }]} />);
    const [beside, folded] = [html.slice(0, html.indexOf("<details")), html.slice(html.indexOf("<details"))];
    expect(beside).toContain('aria-label="Guide sections"');
    expect(text(beside)).not.toContain("On this page");
    expect(text(folded)).toContain("On this page");
  });
});
