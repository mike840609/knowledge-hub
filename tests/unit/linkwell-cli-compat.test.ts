import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const CLI = path.join(process.cwd(), "tools/linkwell/bin/linkwell.mjs");
// @ts-expect-error -- the CLI is plain JavaScript with no type declarations
const dirs = () => import("../../tools/linkwell/src/project-config.mjs");
// @ts-expect-error -- the CLI is plain JavaScript with no type declarations
const exportMod = () => import("../../tools/linkwell/src/export.mjs");

const roots: string[] = [];
function tempRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "lw-compat-"));
  roots.push(root);
  return root;
}

function isolateDirs() {
  const root = tempRoot();
  for (const key of ["APPDATA", "XDG_CONFIG_HOME"]) vi.stubEnv(key, root);
  for (const key of ["LOCALAPPDATA", "XDG_STATE_HOME"]) vi.stubEnv(key, path.join(root, "state"));
  return root;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("linkwell CLI compatibility", () => {
  it("keeps knowledge-hub and kh as bins of the same entry", () => {
    const { bin } = JSON.parse(readFileSync("tools/linkwell/package.json", "utf8"));
    expect(bin).toEqual({ linkwell: "bin/linkwell.mjs", "knowledge-hub": "bin/linkwell.mjs", kh: "bin/linkwell.mjs" });
  });

  it("installs over an earlier knowledge-hub install, which owns the knowledge-hub and kh links", () => {
    const root = tempRoot();
    const prefix = path.join(root, "prefix");
    const old = path.join(root, "old");
    mkdirSync(path.join(old, "bin"), { recursive: true });
    writeFileSync(path.join(old, "bin", "knowledge-hub.mjs"), "#!/usr/bin/env node\n");
    writeFileSync(path.join(old, "package.json"), JSON.stringify({ name: "knowledge-hub", version: "0.1.0", bin: { "knowledge-hub": "bin/knowledge-hub.mjs", kh: "bin/knowledge-hub.mjs" } }));
    const npm = (...args: string[]) => spawnSync("npm", ["install", "-g", "--prefix", prefix, "--offline", "--no-audit", "--no-fund", ...args], { encoding: "utf8" });
    expect(npm(old).status).toBe(0);
    const out = path.join(root, "out");
    expect(spawnSync(process.execPath, ["scripts/pack-cli.mjs", out], { encoding: "utf8" }).status).toBe(0);
    const upgrade = npm(path.join(out, "linkwell.tgz"));
    expect(upgrade.stderr).not.toMatch(/EEXIST/);
    expect(upgrade.status).toBe(0);
    for (const bin of ["linkwell", "knowledge-hub", "kh"]) {
      const help = spawnSync(path.join(prefix, "bin", bin), ["--help"], { encoding: "utf8" });
      expect(help.status, help.stderr).toBe(0);
      expect(help.stdout).toContain("linkwell <command>");
    }
  }, 60_000);

  it("uses an existing knowledge-hub config directory and creates no linkwell one", async () => {
    const root = isolateDirs();
    const binding = "0192f0a4-1b2c-7d3e-8f40-0000000000b1";
    mkdirSync(path.join(root, "knowledge-hub"));
    writeFileSync(path.join(root, "knowledge-hub", "profiles.json"), "{}");
    expect((await dirs()).userDirs().config.endsWith("knowledge-hub")).toBe(true);
    const result = spawnSync(process.execPath, [CLI, "configure", "--hub-url", "https://example.test", "--binding-id", binding, "--token", "khx_x"], {
      env: { ...process.env, XDG_CONFIG_HOME: root }, encoding: "utf8", input: "",
    });
    expect(result.status, result.stderr).toBe(0);
    const legacy = path.join(root, "knowledge-hub");
    expect(JSON.parse(readFileSync(path.join(legacy, "profiles.json"), "utf8")).default.bindingId).toBe(binding);
    expect(JSON.parse(readFileSync(path.join(legacy, "credentials", `${binding}.json`), "utf8")).token).toBe("khx_x");
    expect(existsSync(path.join(root, "linkwell"))).toBe(false);
  });

  it("uses linkwell when no old directory exists", async () => {
    isolateDirs();
    expect((await dirs()).userDirs().config.endsWith("linkwell")).toBe(true);
  });

  it("honours KNOWLEDGE_HUB_TIMEOUT_MS when LINKWELL_TIMEOUT_MS is unset", async () => {
    vi.stubEnv("LINKWELL_TIMEOUT_MS", undefined);
    vi.stubEnv("KNOWLEDGE_HUB_TIMEOUT_MS", "1234");
    expect((await exportMod()).timeoutMs()).toBe(1234);
    vi.stubEnv("LINKWELL_TIMEOUT_MS", "99");
    expect((await exportMod()).timeoutMs()).toBe(99);
  });
});
