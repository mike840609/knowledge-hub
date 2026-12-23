import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A component `next/dynamic` loads gets a Suspense boundary of its own only when it is given `loading` or
 * `ssr: false`. Without one, its first render after hydration suspends into the nearest boundary above it:
 * on a document that is the page's own (`knowledge-layout.tsx`), whose fallback is the whole page's skeleton.
 * Opening Compare changes hid the editor behind it, and in development (Strict Mode) ran the editor's effects
 * again, so the dialog closed itself and the page could claim a recovered draft (edit-mode scan, 2026-12-24).
 */
function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/** The argument text of each `dynamic(…)` call, by balanced parentheses. */
function dynamicCalls(source: string): string[] {
  const calls: string[] = [];
  for (const match of source.matchAll(/\bdynamic\(/g)) {
    let depth = 1;
    let at = match.index + match[0].length;
    const start = at;
    for (; at < source.length && depth > 0; at++) {
      if (source[at] === "(") depth++;
      else if (source[at] === ")") depth--;
    }
    calls.push(source.slice(start, at - 1));
  }
  return calls;
}

const sites = filesUnder("src")
  .filter((file) => /from "next\/dynamic"/.test(readFileSync(file, "utf8")))
  .flatMap((file) => dynamicCalls(readFileSync(file, "utf8")).map((call) => ({ file, call })));

describe("lazily loaded components", () => {
  it("finds the call sites this was written against", () => {
    const files = new Set(sites.map((site) => path.basename(site.file)));
    for (const name of ["editable-document.tsx", "revision-restore.tsx", "document-links-panel.tsx", "agent-selection.tsx"]) {
      expect(files).toContain(name);
    }
  });

  it("each has a Suspense boundary of its own", () => {
    const unbounded = sites.filter(({ call }) => !/\bloading\s*:/.test(call) && !/\bssr\s*:\s*false\b/.test(call));
    expect(unbounded.map(({ file, call }) => `${path.relative("src", file)}: dynamic(${call.slice(0, 60)}…)`)).toEqual([]);
  });

  it("rests on next/dynamic giving a boundary only for `loading` or `ssr: false`", () => {
    const loadable = readFileSync("node_modules/next/dist/shared/lib/lazy-dynamic/loadable.js", "utf8");
    expect(loadable).toMatch(/hasSuspenseBoundary = !opts\.ssr \|\| !!opts\.loading/);
  });
});
