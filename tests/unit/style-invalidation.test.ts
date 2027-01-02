// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import postcss, { type Rule } from "postcss";
import tailwindcss from "tailwindcss";
import { beforeAll, describe, expect, it } from "vitest";
import config from "../../tailwind.config";

/**
 * When an element is put in or taken out, a browser asks which rules may now apply to the elements after it. A rule like
 * `.list > :not([hidden]) ~ :not([hidden])` names nothing on either side of its `~`, so the answer is all of them, with
 * everything inside: one such rule anywhere in the stylesheet made each Enter in a note of 60,000 characters take 130 ms
 * more (page weight design, "Typing").
 */
const names = (compound: string) => /^[a-z]|[.#[]/i.test(compound.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ""));
export function restylesEverySibling(selector: string): boolean {
  const plain = selector.replace(/\\./g, "");
  return [...plain.matchAll(/((?:[^\s>+~(),]|\([^()]*\))+)\s*[+~]\s*((?:[^\s>+~(),]|\([^()]*\))+)/g)].some(([, before, after]) => !names(before) && !names(after));
}

const rules: Rule[] = [];
beforeAll(async () => {
  const from = "src/app/globals.css";
  const { root } = await postcss([tailwindcss(config)]).process(readFileSync(from, "utf8"), { from });
  if (root.type === "root") root.walkRules((rule) => { rules.push(rule); });
}, 60_000);

describe("what a browser restyles when an element is put in or taken out", () => {
  it("knows a rule that names nothing on either side of a sibling combinator", () => {
    for (const selector of [".a > :not([hidden]) ~ :not([hidden])", "* + *", ".a > * ~ *", ".\\[\\&_ul\\]\\:b ul > :not([hidden]) ~ :not([hidden])"]) expect(restylesEverySibling(selector), selector).toBe(true);
    for (const selector of [".a + p", "p ~ .b", ".a:is(.b[c] ~ *)", ":has(+ [data-a]) .b", ".a > :not([hidden]):not(:first-child)", "[data-a] + [data-a]"]) expect(restylesEverySibling(selector), selector).toBe(false);
  });

  it("has no such rule in the app's stylesheet", () => {
    expect(rules.length).toBeGreaterThan(1000);
    expect(rules.flatMap((rule) => rule.selectors).filter(restylesEverySibling)).toEqual([]);
  });
});

describe("what a browser restyles when a block is chosen", () => {
  // ProseMirror puts this class on the whole editor while a block, an image or table cells are chosen. A rule that hangs
  // on it restyles every element of the note, 170 ms at 60,000 characters, when one is chosen and again when it is let go.
  it("is the block, not the editor", () => {
    expect(rules.map((rule) => rule.selector).filter((selector) => selector.includes("ProseMirror-hideselection"))).toEqual([]);
  });

  it("still hides the browser's own selection there", () => {
    const hides = (property: string, value: RegExp) => rules.filter((rule) => rule.nodes.some((node) => node.type === "decl" && node.prop === property && value.test(node.value))).flatMap((rule) => rule.selectors);
    const chosen = ".kh-editor :is(.ProseMirror-selectednode, .selectedCell)";
    expect(hides("background-color", /^transparent$/)).toEqual(expect.arrayContaining([`${chosen}::selection`, `${chosen} *::selection`]));
    // And its caret, as beside a row's first picture, where the stylesheet draws one the picture does not cover.
    expect(hides("caret-color", /^transparent$/)).toEqual([chosen, ".kh-editor.ProseMirror-focused [data-kh-row-caret]"]);
  });
});

describe("the space and the line between the children of a list", () => {
  const compile = async (className: string) => (await postcss([tailwindcss({ ...config, content: [{ raw: className }] })]).process("@tailwind utilities;", { from: undefined })).css;
  async function shown(className: string, children: string) {
    document.head.innerHTML = `<style>${await compile(className + children)}</style>`;
    document.body.innerHTML = `<ul class="${className}">${children}</ul>`;
    return [...document.body.firstElementChild!.children].map((child) => getComputedStyle(child));
  }

  it("goes above every child but the first, in place of a margin or a border the child has below", async () => {
    const spaced = await shown("space-y-2", `<li class="mb-3"></li>`.repeat(3));
    expect(spaced.map(({ marginTop, marginBottom }) => [marginTop, marginBottom])).toEqual([["0", "0.75rem"], ["0.5rem", "0px"], ["0.5rem", "0px"]]);
    const ruled = await shown("divide-y", `<li class="border-y-2"></li>`.repeat(3));
    expect(ruled.map(({ borderTopWidth, borderBottomWidth }) => [borderTopWidth, borderBottomWidth])).toEqual([["2px", "2px"], ["1px", "0px"], ["1px", "0px"]]);
    expect(await compile("divide-kh-border")).toMatch(/\.divide-kh-border > \S+ \{\s*border-color: var\(--kh-border\)/);
  });

  it("leaves a hidden child out", async () => {
    expect((await shown("space-y-2", "<li></li><li hidden></li><li></li>")).map(({ marginTop }) => marginTop)).toEqual(["0", "0", "0.5rem"]);
  });
});
