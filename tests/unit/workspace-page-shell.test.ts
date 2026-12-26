import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workspaceLandingHref } from "@/lib/workspace-landing";

/** Frontend design language, "A page's header is one line": what every page inside the shell owes it. */
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".tsx")).map((name) => join(dir, name));
const WORKSPACE = "src/app/w/[workspaceId]";
const SHELL = join("src", "components", "shell", "app-shell.tsx");

describe("pages inside the shell", () => {
  it("leave the one <main> to the shell", () => {
    const inside = [...files("src/app/w"), ...files("src/app/help"), ...files("src/components")];
    expect(inside.filter((file) => /<main[\s>]/.test(readFileSync(file, "utf8")))).toEqual([SHELL]);
  });

  it("name the tab, unless they only redirect", () => {
    const settings = join(WORKSPACE, "settings");
    const unnamed = files(WORKSPACE).filter((file) => file.endsWith("page.tsx") && !file.includes("@modal")).filter((file) => {
      const source = readFileSync(file, "utf8");
      const named = /export const metadata|export async function generateMetadata|<TabTitle /.test(source);
      const onlyRedirects = /\bredirect\(/.test(source) && !/return\s*\(?\s*</.test(source);
      // Settings' tabs are one page to the reader: their layout names them all.
      return !named && !onlyRedirects && !file.startsWith(settings);
    });
    expect(unnamed).toEqual([]);
    expect(readFileSync(join(settings, "layout.tsx"), "utf8")).toContain("export const metadata");
  });

  it("lead from the workspace's name to where that workspace opens", () => {
    expect(workspaceLandingHref({ id: "ws", type: "PERSONAL" })).toBe("/w/ws/home");
    expect(workspaceLandingHref({ id: "ws", type: "TEAM" })).toBe("/w/ws/knowledge");
    // `/w/<id>` has no page of its own: a link to it is a 404.
    const bare = [...files("src/app/w"), ...files("src/components")].filter((file) => /[hH]ref=\{`\/w\/\$\{[^}]+\}`\}/.test(readFileSync(file, "utf8")));
    expect(bare).toEqual([]);
  });
});
