import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const CLI = path.join(process.cwd(), "tools/linkwell/bin/linkwell.mjs");
// @ts-expect-error -- the CLI is plain JavaScript with no type declarations
const dirs = () => import("../../tools/linkwell/src/project-config.mjs");
// @ts-expect-error -- the CLI is plain JavaScript with no type declarations
const exportMod = () => import("../../tools/linkwell/src/export.mjs");

afterEach(() => vi.unstubAllEnvs());

describe("linkwell CLI compatibility", () => {
  it("keeps knowledge-hub and kh as bins of the same entry", () => {
    const { bin } = JSON.parse(readFileSync("tools/linkwell/package.json", "utf8"));
    expect(bin).toEqual({ linkwell: "bin/linkwell.mjs", "knowledge-hub": "bin/linkwell.mjs", kh: "bin/linkwell.mjs" });
  });

  it("installs over an earlier knowledge-hub install, which owns the knowledge-hub and kh links", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lw-npm-"));
    const prefix = path.join(root, "prefix");
    const old = path.join(root, "old");
    mkdirSync(path.join(old, "bin"), { recursive: true });
    writeFileSync(path.join(old, "bin", "knowledge-hub.mjs"), "#!/usr/bin/env node\n");
    writeFileSync(path.join(old, "package.json"), JSON.stringify({ name: "knowledge-hub", version: "0.0.1", bin: { "knowledge-hub": "bin/knowledge-hub.mjs", kh: "bin/knowledge-hub.mjs" } }));
    const npm = (...args: string[]) => spawnSync("npm", ["install", "-g", "--prefix", prefix, "--offline", "--no-audit", "--no-fund", ...args], { encoding: "utf8" });
    expect(npm(old).status).toBe(0);
    const out = path.join(root, "out");
    expect(spawnSync(process.execPath, ["scripts/pack-cli.mjs", out], { encoding: "utf8" }).status).toBe(0);
    const upgrade = npm(path.join(out, "linkwell.tgz"));
    expect(upgrade.stderr).not.toMatch(/EEXIST/);
    expect(upgrade.status).toBe(0);
    expect(existsSync(path.join(prefix, "bin", "linkwell"))).toBe(true);
  }, 60_000);

  it("uses an existing knowledge-hub config directory and creates no linkwell one", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "lw-cfg-"));
    mkdirSync(path.join(root, "knowledge-hub"));
    writeFileSync(path.join(root, "knowledge-hub", "profiles.json"), "{}");
    vi.stubEnv("XDG_CONFIG_HOME", root);
    expect((await dirs()).userDirs().config.endsWith("knowledge-hub")).toBe(true);
    spawnSync(process.execPath, [CLI, "configure", "--hub-url", "https://example.test", "--binding-id", "b1", "--token", "khx_x"], {
      env: { ...process.env, XDG_CONFIG_HOME: root }, encoding: "utf8", input: "",
    });
    expect(existsSync(path.join(root, "linkwell"))).toBe(false);
  });

  it("uses linkwell when no old directory exists", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(path.join(tmpdir(), "lw-cfg-")));
    expect((await dirs()).userDirs().config.endsWith("linkwell")).toBe(true);
  });

  it("honours KNOWLEDGE_HUB_TIMEOUT_MS when LINKWELL_TIMEOUT_MS is unset", async () => {
    vi.stubEnv("KNOWLEDGE_HUB_TIMEOUT_MS", "1234");
    expect((await exportMod()).timeoutMs()).toBe(1234);
    vi.stubEnv("LINKWELL_TIMEOUT_MS", "99");
    expect((await exportMod()).timeoutMs()).toBe(99);
  });
});
