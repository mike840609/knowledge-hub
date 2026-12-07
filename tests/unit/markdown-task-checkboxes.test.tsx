import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownBase } from "@/components/knowledge/markdown-base";

/**
 * The reader's first paint is server HTML. GFM draws a disabled checkbox for each to-do; before
 * hydration there is no button to name it, so the input itself needs an accessible name or axe
 * reports three unlabeled controls on every document with tasks.
 */
describe("server-rendered task checkboxes", () => {
  it("names a checked and an unchecked box in the HTML, without making them interactive", () => {
    const html = renderToStaticMarkup(<MarkdownBase markdown={"- [x] done\n- [ ] todo\n"} />);
    expect(html).toContain('aria-label="Completed task"');
    expect(html).toContain('aria-label="Incomplete task"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("disabled");
  });
});
