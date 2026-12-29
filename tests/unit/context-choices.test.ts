import { expect, it } from "vitest";
import { choiceCatalog, expandChoices } from "@/lib/context-choices";

it("sends a source once and preserves picker order, paths and duplicate names through JSON", () => {
  const choices = Array.from({ length: 800 }, (_, i) => ({
    documentId: `d${800 - i}`, sourceId: `s${i % 3}`,
    title: i % 2 ? "Untitled" : "摘要 📌 </script>",
    sourceName: i % 3 ? "Same name" : "筆記",
    sourcePath: i % 3 ? "reports/報告.md" : null,
  }));
  const catalog = choiceCatalog(choices);
  expect(catalog.sources).toHaveLength(3);
  expect(expandChoices(JSON.parse(JSON.stringify(catalog)))).toEqual(choices);
  expect(expandChoices(choiceCatalog([]))).toEqual([]);
});
