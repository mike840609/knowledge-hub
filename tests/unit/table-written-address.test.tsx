// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { MarkdownBase } from "@/components/knowledge/markdown-base";

// Fixes from the interface review, §9 (2026-12-27). In a table a word is kept whole and a web address written out may
// break anywhere; the reader and the editor must agree on which is which, or the table changes its columns when the
// one hands over to the other.
const ADDRESS = "https://example.com/a/very/long/path";
const table = (cell: string) => `| Subject | Where |\n| --- | --- |\n| Leave | ${cell} |\n`;
const editors: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of editors.splice(0)) await editor.destroy(); document.body.replaceChildren(); });

const written = (root: Element) => [...root.querySelectorAll(".kh-written-address")].map((element) => element.textContent?.replace(" (opens in a new tab)", ""));

function reader(markdown: string): Element {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(<MarkdownBase markdown={markdown} />);
  return root;
}

async function editor(markdown: string): Promise<Element> {
  const root = document.body.appendChild(document.createElement("div"));
  editors.push(await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit() {}, onMarkdown() {}, allowImage: () => false }));
  return root;
}

describe.each([["the reader", async (markdown: string) => reader(markdown)], ["the editor", editor]] as const)("%s", (_, open) => {
  it.each([
    ["written out", ADDRESS, [ADDRESS]],
    ["in angle brackets", `<${ADDRESS}>`, [ADDRESS]],
    ["without its scheme", "www.example.com/a/very/long/path", ["www.example.com/a/very/long/path"]],
  ])("marks an address %s", async (_, cell, expected) => {
    expect(written(await open(table(cell)))).toEqual(expected);
  });

  it.each([
    ["a label on an address", `[attendance_daily_rollup](${ADDRESS})`],
    ["an e-mail address", "someone.with.a.long.name@example.com"],
    ["a word", "headcount_daily_rollup"],
  ])("leaves %s a word", async (_, cell) => {
    expect(written(await open(table(cell)))).toEqual([]);
  });
});
