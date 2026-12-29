import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { readerLinks, readerOutline, remarkReaderParse } from "@/server/reader-markdown";
import { extractOutline } from "@/shared/markdown/outline";
import { parseMarkdown } from "@/shared/markdown/parse";

// One React server render. Outside a request React's cache() deliberately does nothing.
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  cache: <T,>(fn: (markdown: string) => T) => {
    const request = new Map<string, T>();
    return (text: string) => {
      if (!request.has(text)) request.set(text, fn(text));
      return request.get(text)!;
    };
  },
}));
vi.mock("@/shared/markdown/parse", async original => {
  const actual = await original<typeof import("@/shared/markdown/parse")>();
  return { ...actual, parseMarkdown: vi.fn(actual.parseMarkdown) };
});

it("shares one parse of the authorized text while each transform owns its changes", () => {
  const body = [
    "# Seeing [[one]]", "## Heading", "## Heading", "<!-- kh-block-aabbccdd-eeee-ffff-aaaa-bbccddeeff00 -->",
    "Body with **bold** and a [reference][path].", "[path]: ./notes.md",
    "<details><summary>See <a href=\"other.md\">other</a></summary>", "Inside [[two]].", "</details>",
    "| List | Due |\n| --- | --- |\n| Order | Friday |", "- [x] Done", "> [!NOTE]\n> A note", "<script>unsafe()</script>",
  ].join("\n\n");
  const links = extractDocumentLinks(body);
  const outline = extractOutline(body);
  const html = renderToStaticMarkup(<MarkdownRenderer markdown={body} />);
  vi.mocked(parseMarkdown).mockClear();
  const render = () => renderToStaticMarkup(<MarkdownRenderer markdown={body} readerParser={remarkReaderParse} />);
  expect(readerLinks(body)).toEqual(links);
  expect(readerOutline(body)).toEqual(outline);
  expect(render()).toBe(html);
  expect(render()).toBe(html);
  expect(readerLinks(body)).toEqual(links);
  expect(readerOutline(body)).toEqual(outline);
  expect(parseMarkdown).toHaveBeenCalledTimes(1);

  const edited = body.replace("[[one]]", "[[three]]");
  expect(readerOutline(edited)[0].text).toContain("three");
  expect(readerLinks(edited)[0].target).toBe("three");
  expect(parseMarkdown).toHaveBeenCalledTimes(2);
});

it("does not parse plain text to look for links or headings", () => {
  vi.mocked(parseMarkdown).mockClear();
  const body = "A normal follow-up.\n\nThe response code was x=2.";
  expect(readerOutline(body)).toEqual([]);
  expect(readerLinks(body)).toEqual([]);
  expect(parseMarkdown).not.toHaveBeenCalled();
});
