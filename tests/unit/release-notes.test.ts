import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

function preview(repository: string, tag = "v1.2.3") {
  const cwd = mkdtempSync(path.join(tmpdir(), "linkwell-release-"));
  try {
    const version = "1.2.3";
    writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ version }));
    writeFileSync(path.join(cwd, "package-lock.json"), JSON.stringify({ version, packages: { "": { version } } }));
    const url = `https://github.com/${repository}/releases/tag/${tag}`;
    writeFileSync(path.join(cwd, "CHANGELOG.md"), `## Unreleased\n\n## [${version}](${url}) — 2026-12-18\n\nRelease notes.\n`);
    return spawnSync(process.execPath, [path.resolve("scripts/release-notes.mjs"), "v1.2.3"], { cwd, encoding: "utf8" });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

it.each(["linkwell", "knowledge-hub"])("previews a release linked to mike840609/%s", name => {
  const result = preview(`mike840609/${name}`);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.trim()).toBe("Release notes.");
});

it("still rejects a different repository or tag", () => {
  expect(preview("other/linkwell").status).toBe(1);
  expect(preview("mike840609/knowledge-hub", "v1.2.30").status).toBe(1);
});
