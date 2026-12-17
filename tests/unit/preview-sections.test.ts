import { expect, it } from "vitest";
import { previewSections } from "@/components/search/preview-sections";
import { firstSection } from "@/components/search/preview-window";

const intro = "A paragraph with **emphasis**.\n\n".repeat(100);

it("starts near a late match, keeps the full Markdown and never cuts through a code fence", () => {
  const code = "```ts\n" + "let a = 1;\n\n".repeat(300) + "```";
  const markdown = intro + code + "\n\nLate Target\n\n" + intro;
  const { offsets } = previewSections(markdown);
  const parts = offsets.map((offset, i) => markdown.slice(offset, offsets[i + 1]));
  expect(parts.join("")).toBe(markdown);
  expect(parts.some(part => part.includes(code))).toBe(true);
  const preview = { title: "Title", markdown, offsets };
  const first = firstSection(preview, ["target"]);
  expect(first).toBeGreaterThan(0);
  expect(parts[first]).toContain("Late Target");
  expect(firstSection(preview, ["title"])).toBe(0);
  expect(firstSection(preview, [])).toBe(0);
});

it("uses the intact reader for cross-section links, definitions and HTML containers", () => {
  for (const suffix of ["[Go](#anchor)", "[ref]: https://example.org", "<details>\n\nBody\n\n</details>"]) {
    expect(previewSections(intro + suffix)).toEqual({ offsets: [0], tableHeaders: {} });
  }
});
