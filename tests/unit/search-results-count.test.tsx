import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchResults } from "@/components/search/search-results";
import { SearchForm } from "@/components/search/search-form";
import type { SearchPageModel } from "@/server/search-read";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));

/** What a page of results says about the rest (2026-12-28-ui-review-second-round-design.md §5). */
const hit = (n: number) => ({ documentId: `d${n}`, sourceId: "s", workspaceId: "ws", title: `Page ${n}`, pageIcon: null, sourceName: "Notes", workspaceName: "My Space", snippet: "", status: "ACTIVE", updatedAt: new Date("2026-12-01T00:00:00Z") });
const draw = (page: number, count: number, total: number, hasNext: boolean) => renderToStaticMarkup(<SearchResults model={{
  q: "page", workspaceId: "ws", page, includeArchived: false, sources: [],
  result: { terms: ["page"], hits: Array.from({ length: count }, (_, n) => hit(n)), page, hasNext, tooLong: false, total },
} as unknown as SearchPageModel} />);

it("gives the total and the page", () => {
  const html = draw(1, 20, 47, true);
  expect(html).toContain("Showing 1–20 of 47 results · Page 1 of 3");
  expect(html).toContain(">Next</a>");
  expect(draw(3, 7, 47, false)).toContain("Showing 41–47 of 47 results · Page 3 of 3");
});

it("says only the count when everything is on the page", () => {
  expect(draw(1, 1, 1, false)).toContain(">1 result</p>");
  expect(draw(1, 7, 7, false)).toContain(">7 results</p>");
});

it("counts the pages that can be opened, and offers none after the last", () => {
  const html = draw(50, 20, 3000, true);
  expect(html).toContain("Page 50 of 50");
  expect(html).not.toContain(">Next</a>");
});

it("puts the cursor in the field only when nothing is asked", () => {
  const form = (q: string, sourceId: string | null = null) => renderToStaticMarkup(<SearchForm workspaceId="ws" q={q} sourceId={sourceId} includeArchived={false} sources={[]} />);
  expect(form("")).toMatch(/<input[^>]*id="search-q"[^>]*autofocus/i);
  expect(form("plan")).not.toMatch(/autofocus/i);
  expect(form("", "s")).not.toMatch(/autofocus/i);
});

it("renders links, locations and highlighted plain text in the initial HTML", () => {
  const row = { ...hit(1), folderPath: "Writing / Drafts", snippet: "**Page** [notes](https://example.com/notes) <!-- private marker -->" };
  const html = renderToStaticMarkup(<SearchResults model={{
    q: "page", workspaceId: "ws", page: 1, includeArchived: false, sources: [],
    result: { terms: ["page"], hits: [row], page: 1, hasNext: false, tooLong: false, total: 1 },
  } as unknown as SearchPageModel} />);
  expect(html).toContain('aria-label="Search results"');
  expect(html).toContain('href="/w/ws/knowledge/s/d1"');
  expect(html).toContain("Writing / Drafts");
  expect(html.match(/<mark[^>]*>Page<\/mark>/g)).toHaveLength(2);
  expect(html).toContain("notes");
  expect(html).not.toMatch(/private marker|example.com|\*\*/);
});
