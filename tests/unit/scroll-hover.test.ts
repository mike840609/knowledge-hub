import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Chrome-side side panes that stand beside the page's text all the time keep their scrollbar thumb invisible until the
// pointer is over them (frontend design language, "Scrollbars"). The page's own scroll, horizontal overflow and
// popups keep theirs: there the thumb is the only sign that more is out of view.
const css = readFileSync("src/app/globals.css", "utf8");
const source = (path: string) => readFileSync(`src/components/${path}`, "utf8");

// One entry per scroll container: the file, and a class fragment that is unique to that container.
const HOVER_ONLY: [string, string][] = [
  ["knowledge/source-sidebar.tsx", "relative min-h-0 flex-1 space-y-1 overflow-y-auto"],
  ["shell/app-shell.tsx", "min-h-0 overflow-y-auto overscroll-contain ${compact"],
  ["knowledge/document-inspector.tsx", "overflow-y-auto overscroll-contain break-words px-4 py-3"],
  ["knowledge/inbox-activity-view.tsx", "min-h-0 flex-1 space-y-5 overflow-y-auto"],
  ["knowledge/inbox-discussion.tsx", "min-h-0 flex-1 overflow-y-auto px-6 py-4"],
  ["knowledge/shared-folder-tree.tsx", "max-h-[70vh] overflow-y-auto border-b"],
  ["knowledge/document-outline.tsx", "overflow-y-auto"],
];

describe("hover-only scrollbars", () => {
  it("hides the thumb at rest and shows it under the pointer", () => {
    expect(css).toMatch(/\.kh-scroll-hover \{ scrollbar-color: transparent transparent; \}/);
    expect(css).toMatch(/\.kh-scroll-hover:hover \{ scrollbar-color: var\(--kh-border-strong\) transparent; \}/);
  });

  it.each(HOVER_ONLY)("%s marks its scroll container", (file, fragment) => {
    const text = source(file);
    const at = text.indexOf(fragment);
    expect(at, `${fragment} not found in ${file}`).toBeGreaterThanOrEqual(0);
    // The class is in the same className attribute as the fragment: from the nearest `className` before it to its end.
    expect(text.slice(text.lastIndexOf("className", at), at + fragment.length), file).toContain("kh-scroll-hover");
  });

  it("leaves the page's own scroll and the popups on the platform's thumb", () => {
    for (const file of ["knowledge/document-pane.tsx", "knowledge/code-block.tsx", "ui/select-menu.tsx", "ui/drawer.tsx", "knowledge/move-dialog.tsx"]) {
      expect(source(file), file).not.toContain("kh-scroll-hover");
    }
  });
});
