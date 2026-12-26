import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { workspaceLandingHref } from "@/lib/workspace-landing";

/** Frontend design language, "A page's header is one line": what every page inside the shell owes it. */
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".tsx")).map((name) => join(dir, name));
const WORKSPACE = "src/app/w/[workspaceId]";
const SHELL = join("src", "components", "shell", "app-shell.tsx");

describe("pages inside the shell", () => {
  it("leave the one <main> to the shell", () => {
    const inside = [...files("src/app/w"), ...files("src/app/(personal)"), ...files("src/app/help"), ...files("src/components"), "src/app/s/[token]/shared-folder-page.tsx"];
    expect(inside.filter((file) => /<main[\s>]|role="main"/.test(readFileSync(file, "utf8")))).toEqual([SHELL]);
  });

  it("name the tab, unless they only redirect", () => {
    const settings = join(WORKSPACE, "settings");
    const unnamed = files(WORKSPACE).filter((file) => file.endsWith("page.tsx") && !file.includes("@modal") && !file.startsWith(settings)).filter((file) =>
      !/export const metadata|export async function generateMetadata|<TabTitle /.test(readFileSync(file, "utf8")));
    // Listed, not guessed from the source: a page may redirect on one branch and draw on another.
    expect(unnamed.map((file) => file.slice(WORKSPACE.length + 1, -"/page.tsx".length)).sort()).toEqual([
      "help", "knowledge/[sourceId]/[documentId]/edit", "link-check", "profile/sync", "sources/health", "sources/import/guide", "tasks/setup",
    ]);
    // Settings' tabs are one page to the reader: their layout names them all.
    expect(readFileSync(join(settings, "layout.tsx"), "utf8")).toContain("export const metadata");
    expect(readFileSync("src/app/help/page.tsx", "utf8")).toContain("export async function generateMetadata");
  });

  it("keeps My Space on Home and a Team on its scoped knowledge page in either URL mode", () => {
    const id = "0199f100-0000-7000-8000-000000000001";
    vi.stubEnv("KM_TEAM_WORKSPACES_ENABLED", "false");
    try {
      vi.stubEnv("KM_COMPACT_URLS_ENABLED", "true");
      expect(workspaceLandingHref({ id, type: "PERSONAL" })).toBe("/");
      expect(workspaceLandingHref({ id, type: "TEAM" })).toBe(`/w/${id}/knowledge`);
      vi.stubEnv("KM_COMPACT_URLS_ENABLED", "false");
      expect(workspaceLandingHref({ id, type: "PERSONAL" })).toBe(`/w/${id}/home`);
      expect(workspaceLandingHref({ id, type: "TEAM" })).toBe(`/w/${id}/knowledge`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lead from the workspace's name to where that workspace opens", () => {
    expect(workspaceLandingHref({ id: "ws", type: "PERSONAL" })).toBe("/w/ws/home");
    expect(workspaceLandingHref({ id: "ws", type: "TEAM" })).toBe("/w/ws/knowledge");
    // `/w/<id>` has no page of its own: a link to it is a 404.
    const bare = [...files("src/app/w"), ...files("src/components")].filter((file) => /[hH]ref=\{`\/w\/\$\{[^}]+\}`\}/.test(readFileSync(file, "utf8")));
    expect(bare).toEqual([]);
  });
});
