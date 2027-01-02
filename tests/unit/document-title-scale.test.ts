import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { titleFieldClasses } from "@/components/knowledge/use-wrapping-title";

// Reader typography spec (2026-12-10) §4: a document's own title is one scale wherever the document is shown as a
// page, whether it is a title field, a header heading, or the opening `#` that the opening-H1 rule in globals.css
// draws. The Inbox's discussion pane shows the whole document in a reading column, where that rule already reaches
// an opening `#`, so its fallback heading takes the same scale (review finding, 2026-12-10).
const PAGE_TITLE = "text-page-title sm:text-document-title font-bold";

describe("the page's own title", () => {
  it.each([
    "src/components/knowledge/document-header.tsx",
    "src/components/knowledge/editable-document.tsx",
    "src/components/knowledge/document-composer.tsx",
    "src/components/knowledge/new-note-starter.tsx",
    "src/components/knowledge/shared-reading.tsx",
    "src/components/knowledge/inbox-discussion.tsx",
  ])("is drawn at the document-title scale in %s", (path) => {
    const source = readFileSync(path, "utf8").replaceAll("className={titleFieldClasses}", titleFieldClasses);
    expect(source).toContain(PAGE_TITLE);
    // Every page-title in these files is the narrow half of the pair, so no second title falls back alone.
    expect(source.match(/text-page-title(?! sm:text-document-title font-bold)/g)).toBeNull();
  });
});
