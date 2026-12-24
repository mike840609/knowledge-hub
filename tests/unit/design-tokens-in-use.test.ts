import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";

/**
 * `tailwind.config.ts` replaces the type, radius, elevation, motion, spacing and max-width scales (design contract
 * §3, §4), so a utility spelled from Tailwind's default scale — `rounded`, `shadow-sm`, `text-sm`, `duration-150`,
 * `mt-8`, `max-w-xs` — compiles to nothing.
 * It renders as if it were not there: a "rounded" control with square corners and a square focus ring, a floating
 * button with no elevation. Nothing else fails, so this reads every string in the UI and checks each such utility
 * against the scales the config actually names.
 */
const theme = config.theme as Record<string, Record<string, unknown>>;
const keys = (scale: string) => new Set(Object.keys(theme[scale]));
const radius = keys("borderRadius");
const shadow = keys("boxShadow");
const type = keys("fontSize");
const duration = keys("transitionDuration");
const easing = keys("transitionTimingFunction");
const padding = keys("padding");
const margin = keys("margin");
const gap = keys("gap");
const space = keys("space");
const maxWidth = keys("maxWidth");

/** Tailwind's own font sizes; `text-<anything else>` is a colour, an alignment or a wrap, not a size. */
const DEFAULT_TYPE = new Set(["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"]);
const SIDES = "(?:-(?:t|r|b|l|s|e|tl|tr|br|bl|ss|se|es|ee))?";
const VARIANTS = "(?<![\\w\\-\\[])(?:[a-z0-9\\-\\[\\]&>:*@/]+:)*";
const KEY = "([a-z0-9]+(?:\\.[0-9]+)?(?:-[a-z0-9]+)*)"; // 0.5 and 2.5; hyphenated keys too: ease-in-out, max-w-screen-sm
const UTILITY = new RegExp(`${VARIANTS}(?:(rounded${SIDES})|(shadow)|(text)|(duration)|(ease))(?:-${KEY})?(?![\\w\\-\\].])`, "g");
/** Padding, margin (negatives derive), gap and space read the rhythm scale; `max-w` reads the container widths. */
const SPACING = new RegExp(`${VARIANTS}-?(?:(p[xytrblse]?)|(m[xytrblse]?)|(gap(?:-[xy])?)|(space-[xy])|(max-w))-${KEY}(?![\\w\\-\\].])`, "g");

/** The utilities in one string that name a value their replaced scale does not have. */
export function deadUtilities(value: string): string[] {
  const dead: string[] = [];
  for (const match of value.matchAll(UTILITY)) {
    const [whole, rounded, shadowed, text, timed, eased, key] = match;
    const bad =
      rounded ? !radius.has(key ?? "DEFAULT")
      : shadowed ? key !== undefined ? !shadow.has(key) && /^(?:sm|md|lg|xl|2xl|inner)$/.test(key) : !shadow.has("DEFAULT")
      : text ? key !== undefined && DEFAULT_TYPE.has(key) && !type.has(key)
      : timed ? key !== undefined && !duration.has(key)
      : eased ? key !== undefined && !easing.has(key)
      : false;
    if (bad) dead.push(whole);
  }
  for (const match of value.matchAll(SPACING)) {
    const [whole, padded, margined, gapped, spaced, capped, key] = match;
    const bad =
      padded ? !padding.has(key)
      : margined ? !margin.has(key)
      : gapped ? !gap.has(key)
      : spaced ? key !== "reverse" && !space.has(key)
      : capped ? !maxWidth.has(key)
      : false;
    if (bad) dead.push(whole);
  }
  return dead;
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap(name => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Every string and template piece in a file: where class names live, and nothing a comment says. */
function strings(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) found.push(node.text);
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("utilities in use exist in the replaced scales", () => {
  it("names no radius, elevation, type size, motion, spacing or max width the config does not have", () => {
    const root = path.resolve(__dirname, "../..");
    const offenders = ["src/components", "src/app"].flatMap(dir => files(path.join(root, dir)))
      .flatMap(file => strings(file).flatMap(value => deadUtilities(value).map(utility => `${path.relative(root, file)}: ${utility}`)));
    expect(offenders).toEqual([]);
  });

  it("knows a dead spelling from a named one", () => {
    expect(deadUtilities("kh-focus-ring rounded px-2")).toEqual(["rounded"]);
    expect(deadUtilities("rounded-md rounded-t-lg hover:rounded-sm")).toEqual([]);
    expect(deadUtilities("shadow-sm md:shadow-lg")).toEqual(["shadow-sm", "md:shadow-lg"]);
    expect(deadUtilities("shadow-popover shadow-none")).toEqual([]);
    expect(deadUtilities("text-sm text-xs text-body text-kh-text text-left text-caption")).toEqual(["text-sm", "text-xs"]);
    expect(deadUtilities("duration-150 duration-120 ease-in ease-out ease-linear ease-in-out")).toEqual(["duration-150", "ease-in", "ease-in-out"]);
    expect(deadUtilities("py-10 -mx-6 mt-12 gap-8 space-y-6 space-x-reverse p-px mx-auto p-16 m-16 hover:-mt-2 sm:pt-8 gap-x-3")).toEqual(["py-10", "mt-12", "gap-8", "m-16", "sm:pt-8"]);
    expect(deadUtilities("max-w-0 max-w-xs max-w-page max-w-full max-w-screen-sm max-w-[12rem]")).toEqual(["max-w-0", "max-w-xs", "max-w-screen-sm"]);
    // Words that only look like utilities are not read as them.
    expect(deadUtilities("em-dash top-8 w-8 h-10 inset-x-0 translate-y-2 my-space.zip p-0.5 gap-2.5")).toEqual([]);
    // An arbitrary value is design/contract's to judge.
    expect(deadUtilities("rounded-[3px] p-[3px]")).toEqual([]);
  });
});
