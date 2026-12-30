import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A component that is fetched when it is needed must not wait through Suspense, as `React.lazy` and `next/dynamic` do.
 * Without a boundary of its own its first render suspends into the nearest one above it: on a document that is the
 * page's own (`loading.tsx`), whose fallback is the whole page's skeleton. Opening Compare changes hid the
 * editor behind it, and in development (Strict Mode) ran the editor's effects again, so the dialog closed itself and
 * the page could claim a recovered draft (edit-mode scan, 2026-12-24). With one, React keeps the fallback it has
 * shown for 300 ms, also when it is empty and the code is already here: the side preview, the share and move dialogs
 * and the palette's preview took a third of a second to open the first time. `onDemand` waits in state.
 */
function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const sources = filesUnder("src").map((file) => ({ file: path.relative("src", file), text: readFileSync(file, "utf8") }));

describe("components fetched when they are needed", () => {
  it("are fetched through onDemand", () => {
    const files = sources.filter(({ text }) => /\bonDemand(<[^>]*>)?\(/.test(text)).map(({ file }) => path.basename(file));
    expect(files).toEqual(expect.arrayContaining(["editable-document.tsx", "peek-host.tsx", "revision-restore.tsx", "document-links-panel.tsx", "agent-selection.tsx"]));
  });

  it("never wait through Suspense", () => {
    const waiting = sources.filter(({ text }) => /from "next\/dynamic"|import\("next\/dynamic"\)|\blazy\b[^;]*from "react"|\bReact\.lazy\b/.test(text));
    expect(waiting.map(({ file }) => file)).toEqual([]);
  });

  it("rests on React keeping a fallback it has shown for 300 ms", () => {
    const react = readFileSync("node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.development.js", "utf8");
    expect(react).toMatch(/FALLBACK_THROTTLE_MS = 300\b/);
  });
});
