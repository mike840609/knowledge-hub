import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ImportSummary } from "@/components/imports/import-summary";
import type { ImportPreview } from "@/modules/sources/application/reconcile-import-snapshot";

/** 2026-12-28-ui-review-third-round-design.md, part 2. */
const none = { documents: { added: 0, updated: 0, moved: 0, renamed: 0, archived: 0, restored: 0, unchanged: 0 }, folders: { added: 0, archived: 0, restored: 0 }, assets: { added: 0, updated: 0, removed: 0, unchanged: 0 }, warnings: 0, blockers: 0 };
const rows = (summary: object) => {
  const html = renderToStaticMarkup(<ImportSummary preview={{ sourceName: "Handbook", basedOnVersion: 3, summary: { ...none, ...summary } } as unknown as ImportPreview} />);
  return Object.fromEntries([...html.matchAll(/<dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)].map(match => [match[1], match[2]]));
};

it("writes only the counts there are, and only the rows that have one", () => {
  expect(rows({ documents: { ...none.documents, updated: 13, archived: 2, unchanged: 84 }, warnings: 1 })).toEqual({
    Source: "Handbook", "Based on": "Version 3", Documents: "13 updated · 2 archived · 84 unchanged", Diagnostics: "1 warning",
  });
});
it("says None for documents when nothing is left to count", () => {
  expect(rows({ assets: { ...none.assets, added: 2 }, blockers: 2 })).toMatchObject({ Documents: "None", Assets: "2 added", Diagnostics: "2 blockers" });
});
