import { expect, it, vi } from "vitest";
import { editorOpening } from "@/server/editor-opening";
import { extractOutline } from "@/shared/markdown/outline";

const request = vi.hoisted(() => ({ destination: "empty", parse: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "sec-fetch-dest": request.destination }) }));
vi.mock("@/shared/markdown/parse", async importOriginal => {
  const actual = await importOriginal<typeof import("@/shared/markdown/parse")>();
  return { ...actual, parseMarkdown: (text: string) => { request.parse(); return actual.parseMarkdown(text); } };
});

const blocks = ["# First", ...Array.from({ length: 350 }, (_, i) => "Note " + i + ". " + "Some **context**. ".repeat(6)), "## Final"];
const markdown = blocks.join("\n\n");

it("bounds the temporary stand-in, keeps the complete outline and invalidates on changed text", async () => {
  request.destination = "empty";
  const expected = extractOutline(markdown);
  request.parse.mockClear();
  const first = await editorOpening(markdown);
  expect(first.outline).toEqual(expected);
  expect(first.standIn).toBe(blocks.slice(0, 64).join("\n\n"));
  expect(await editorOpening(markdown)).toEqual(first);
  expect(request.parse).toHaveBeenCalledTimes(1);
  expect((await editorOpening(markdown + " update")).outline.at(-1)?.text).toBe("Final update");
});

it("keeps the entire article on reloads, in complex documents and when later blocks affect the opening", async () => {
  request.destination = "document";
  expect((await editorOpening(markdown)).standIn).toBe(markdown);
  request.destination = "empty";
  for (const full of ["Short", "[topic]\n\n" + markdown + "\n\n[topic]: /url", "<details>\n\n" + markdown + "\n\n</details>", "- item\n\n" + markdown]) {
    expect((await editorOpening(full)).standIn).toBe(full);
  }
});

it("cuts mixed notes only after complete code and table blocks on client navigation", async () => {
  const group = ["## Section", "Some text ".repeat(25), "```js\nconst n = 1;\n```", "| A | B |\n| --- | --- |\n| a | b |"];
  const mixed = Array.from({ length: 60 }, () => group).flat().join("\n\n");
  expect(mixed.length).toBeLessThan(32_000);
  request.destination = "empty";
  const result = await editorOpening(mixed);
  expect(result.standIn).toBe(Array.from({ length: 16 }, () => group).flat().join("\n\n"));
  expect(result.outline).toEqual(extractOutline(mixed));
  request.destination = "document";
  expect((await editorOpening(mixed)).standIn).toBe(mixed);
});
