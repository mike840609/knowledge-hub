import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The composer is a client component, so everything it imports is sent to the browser — including
 * on the pages people open to write, where the reader's Markdown stack is of no use. Its stand-in
 * while the editor loads arrives as a server-rendered prop from the page (`standIn`), so the client
 * graph must not reach the reader's renderer, the Markdown stack, the highlighter or the copy
 * button — except through the code block's module (`inline-code-preview.tsx`), which it loads on
 * demand once a draft holds a fence (live code block spec, decision 9). It reads the imports, so it
 * fails when the import is added rather than when someone measures. (`authored-title` still parses one line with mdast for the H1 rule — that is the only
 * Markdown parsing the composer ships, and it is small.)
 */
const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?\sfrom\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']/g;

function resolve(specifier: string, from: string): string | null {
  const base = specifier.startsWith("@/") ? path.join("src", specifier.slice(2)) : specifier.startsWith(".") ? path.join(path.dirname(from), specifier) : null;
  if (base === null) return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx"), base]) {
    if (existsSync(candidate) && /\.tsx?$/.test(candidate)) return candidate;
  }
  return null;
}

/** Every source file reachable from `entry` through imports that are not type-only, and every package name they name. */
function reachable(entry: string, followDynamic = true, past: string[] = []): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    // A file named in `past` is reached, and the walk goes no further into it.
    if (past.includes(path.basename(file))) continue;
    for (const match of readFileSync(file, "utf8").matchAll(IMPORT)) {
      // match[2] is `import()`: the editor chunk, loaded on demand. First-load
      // assertions walk static imports only; the full walk covers both.
      if (match[2] && !followDynamic) continue;
      const specifier = match[1] ?? match[2] ?? match[3];
      const next = resolve(specifier, file);
      if (next) pending.push(next);
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) packages.add(specifier);
    }
  }
  return { files, packages };
}

describe("what the composer sends to the browser", () => {
  // The full walk follows `import()` into the on-demand editor chunk: the reader's renderer, the
  // highlighter and the copy button must be in neither, outside the code block's own module, which a
  // draft with a fence loads. The Markdown stack must not even be in the static first-load walk —
  // the stand-in arrives as a server-rendered prop.
  const CODE_MODULE = "inline-code-preview.tsx";
  const full = reachable(path.join("src", "components", "knowledge", "document-composer.tsx"), true, [CODE_MODULE]);
  const firstLoad = reachable(path.join("src", "components", "knowledge", "document-composer.tsx"), false);
  const names = [...firstLoad.files].map((file) => path.basename(file));

  it("is really being read: both walks reach the composer's own files", () => {
    // Without this, a resolver that walked nothing would pass the checks below.
    expect(names).toContain("authored-title.ts");
    expect(names).toContain("persistent-draft.ts");
    expect(firstLoad.files.size).toBeGreaterThan(10);
    expect([...full.files].map((file) => path.basename(file))).toContain("editor-core.ts");
    expect([...full.files].map((file) => path.basename(file))).toContain(CODE_MODULE);
  });

  it("reaches the code block's module only on demand, never in the first load", () => {
    expect(names).not.toContain(CODE_MODULE);
  });

  it("sends no Markdown stack in the first load", () => {
    for (const forbidden of ["markdown-renderer.tsx", "markdown-article.tsx", "markdown-base.tsx"]) {
      expect(names, forbidden).not.toContain(forbidden);
    }
    for (const forbidden of ["react-markdown", "remark-gfm"]) {
      expect([...firstLoad.packages], forbidden).not.toContain(forbidden);
    }
  });

  it("does not reach the reader's renderer, the highlighter or the copy button but through the code block's module", () => {
    const allNames = [...full.files].map((file) => path.basename(file));
    for (const forbidden of ["markdown-renderer.tsx", "code-highlight.ts", "copy-code-button.tsx"]) {
      expect(allNames, forbidden).not.toContain(forbidden);
    }
  });

  it("does not reach lowlight or highlight.js but through the code block's module", () => {
    expect([...full.packages].filter((name) => /^(lowlight|highlight\.js)(\/|$)/.test(name))).toEqual([]);
  });

  it("does not reach the diagram block, its queue or mermaid but through the code block's module", () => {
    const allNames = [...full.files].map((file) => path.basename(file));
    for (const forbidden of ["mermaid-block.tsx", "mermaid-queue.ts"]) expect(allNames, forbidden).not.toContain(forbidden);
    expect([...full.packages].filter((name) => /^mermaid(\/|$)/.test(name))).toEqual([]);
  });
});

describe("what the reader sends to the browser for a diagram", () => {
  const entry = path.join("src", "components", "knowledge", "markdown-renderer.tsx");

  it("is really being read: the walk reaches the queue, and through its import() reaches mermaid", () => {
    expect([...reachable(entry).files].map((file) => path.basename(file))).toContain("mermaid-queue.ts");
    expect([...reachable(entry).packages]).toContain("mermaid");
  });

  it("is not mermaid until a diagram asks: no static import reaches it", () => {
    expect([...reachable(entry, false).packages].filter((name) => /^mermaid(\/|$)/.test(name))).toEqual([]);
  });
});

describe("what the ⌘K palette sends to every workspace page", () => {
  // The palette is mounted by the workspace topbar, so its static imports are in every workspace page's
  // first load. Its preview imports the reader's renderer only when a preview is first shown.
  const entry = path.join("src", "components", "search", "quick-search.tsx");
  const firstLoad = reachable(entry, false);
  const names = [...firstLoad.files].map((file) => path.basename(file));

  it("is really being read: the full walk reaches the preview and renderer on demand", () => {
    expect(names).not.toContain("search-preview.tsx");
    expect([...reachable(entry).files].map((file) => path.basename(file))).toContain("search-preview.tsx");
    expect([...reachable(entry).files].map((file) => path.basename(file))).toContain("markdown-renderer.tsx");
  });

  it("sends no Markdown stack, highlighter or diagram code in the first load", () => {
    for (const forbidden of ["markdown-renderer.tsx", "markdown-base.tsx", "code-highlight.ts", "mermaid-block.tsx", "review-selection.ts"]) {
      expect(names, forbidden).not.toContain(forbidden);
    }
    expect([...firstLoad.packages].filter((name) => /^(react-markdown|remark-gfm|lowlight|highlight\.js|mermaid)(\/|$)/.test(name))).toEqual([]);
  });
});

describe("what a workspace page sends before anything is opened", () => {
  // The shell is on every page: it asks for the unread count and names the sidebar's rows. Neither it nor these views
  // shows a document or a discussion until one is opened, so their first load holds no Markdown parser and no discussions.
  it.each([
    ["shell/app-shell", ["review-request.ts", "untitled.ts"]],
    ["knowledge/personal-home", ["untitled.ts"]],
    ["knowledge/share-management-view", ["review-request.ts"]],
    ["knowledge/inbox-activity-view", ["review-request.ts"]],
  ])("is no Markdown parser and no discussion, for %s", (entry, reached) => {
    const { files, packages } = reachable(path.join("src", "components", `${entry}.tsx`), false);
    const names = [...files].map((file) => path.basename(file));
    expect(names).toEqual(expect.arrayContaining(reached));
    for (const forbidden of ["review-thread-list.tsx", "review-anchor.ts", "parse.ts", "authored-title.ts", "markdown-renderer.tsx"]) {
      expect(names, forbidden).not.toContain(forbidden);
    }
    expect([...packages].filter((name) => /^(unified|mdast-|micromark|remark-|react-markdown|lowlight|highlight\.js)/.test(name))).toEqual([]);
  });
});

describe("optional workspace tools", () => {
  for (const [entry, deferred] of [
    ["shell/app-shell", ["peek-pane.tsx", "peek-dialog.tsx", "feedback-report.tsx", "code-highlight.ts"]],
    ["knowledge/workspace-knowledge-navigation", ["move-dialog.tsx", "share-link-dialog.tsx"]],
    ["knowledge/document-inspector", ["graph-canvas.tsx"]],
    ["knowledge/editable-document", ["recovery-comparison.tsx"]],
    ["knowledge/inbox-activity-view", ["inbox-discussion.tsx", "owner-review-panel.tsx", "markdown-renderer.tsx"]],
    ["knowledge/revision-restore", ["revision-changes.tsx"]],
    ["knowledge/editor/selection-toolbar.ts", ["agent-dialog.tsx"]],
  ] as const) {
    it(`loads optional tools in ${entry} on demand`, () => {
      const file = path.join("src/components", entry.endsWith(".ts") ? entry : entry + ".tsx");
      const names = (dynamic: boolean) => [...reachable(file, dynamic).files].map(name => path.basename(name));
      expect(names(true)).toEqual(expect.arrayContaining([...deferred]));
      const initial = names(false);
      for (const name of deferred) expect(initial).not.toContain(name);
    });
  }
});

describe("what a writer who never picks an image is not sent", () => {
  const images = path.join("src", "components", "knowledge", "image-upload");

  it.each(["document-composer", "editable-document"])("is what recognises, prepares and sends one, from %s", (entry) => {
    const names = (dynamic: boolean) => [...reachable(path.join("src", "components", "knowledge", `${entry}.tsx`), dynamic).files].map((file) => path.basename(file));
    const pipeline = ["prepare-image.ts", "inspect-image.ts", "send-image.ts"];
    expect(names(true)).toEqual(expect.arrayContaining(pipeline));
    const initial = names(false);
    for (const name of pipeline) expect(initial).not.toContain(name);
  });

  it("is the HEIC decoder: one worker knows its address, one module starts that worker, and nothing imports either", () => {
    // `new URL(…, import.meta.url)` is no import. The bundler puts such a file beside the others, as it is, and leaves
    // only its address. An import would compile the decoder into a script of ours, where nobody could put another
    // version in its place, as its licence lets them.
    const sources = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|tsx|css)$/.test(file)).map((file) => path.join("src", file));
    const naming = (text: string) => sources.filter((file) => readFileSync(file, "utf8").includes(text));
    const worker = path.join(images, "prepare.worker.ts");
    expect(naming("libheif-js")).toEqual([worker]);
    expect(naming("prepare.worker")).toEqual([path.join(images, "prepare-image.ts")]);
    expect([...reachable(worker).packages]).toEqual([]);
    expect([...readFileSync(worker, "utf8").matchAll(/new URL\("(libheif-js[^"]*)", import\.meta\.url\)/g)].map((match) => match[1]))
      .toEqual(["libheif-js/libheif-wasm/libheif.js", "libheif-js/libheif-wasm/libheif.wasm"]);
  });
});
