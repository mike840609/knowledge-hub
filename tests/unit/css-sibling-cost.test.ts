import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * A rule that ends in `~ *` has the browser go back over every sibling before every element, so its cost grows with the
 * square of a page's length: one that matched nothing took half the time to open a page of 3000 headings (operation gaps
 * design, part 4). What the element is, or stands in, has to be asked first.
 */
it("no style asks every element of a page about all the elements before it", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((match) => match[1].split(/,(?![^(]*\))/)).map((selector) => selector.trim());
  expect(selectors.length).toBeGreaterThan(500);
  expect(selectors.filter((selector) => /~\s*\*$/.test(selector))).toEqual([]);
});
