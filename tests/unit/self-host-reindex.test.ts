import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("self-hosted link index repair", () => {
  it("bundles the reindex CLI into the runtime image and smoke-tests its entrypoint", () => {
    const dockerfile = read("Dockerfile");
    expect(dockerfile).toContain("COPY scripts/db/migrate.ts scripts/db/reindex-document-links.ts scripts/db/");
    expect(dockerfile).toMatch(
      /esbuild scripts\/db\/reindex-document-links\.ts[\s\S]*?--outfile=reindex\.mjs && node reindex\.mjs --help/,
    );
    expect(dockerfile).toMatch(/COPY --from=build \/app\/migrate\.mjs \/app\/reindex\.mjs \/app\/LICENSE \.\//);
    expect(read(".dockerignore")).toContain("!scripts/db/reindex-document-links.ts");
  });

  it("exposes a self-host target distinct from the development reindex target", () => {
    const makefile = read("Makefile");
    expect(makefile).toMatch(/^db-reindex-links:.*\n\t\$\(RUN\) run db:reindex-document-links/m);
    expect(makefile).toMatch(/^reindex-links:.*\n\t@bash scripts\/self-host-ops\.sh reindex-links/m);
  });

  it("runs the bundled CLI in the app container and only repairs as part of upgrade or the manual target", () => {
    const ops = read("scripts/self-host-ops.sh");
    expect(ops).toMatch(/reindex_links\(\) \{\n(?:.*\n)*?  compose exec -T app node reindex\.mjs\n\}/);
    expect(ops).toMatch(/reindex-links\)\s*\n\s*reindex_links \|\|\s*\n\s*fail "[^"]*rerun 'make reindex-links'[^"]*"/);
    const upgrade = ops.slice(ops.indexOf("upgrade() {"), ops.indexOf("\ncase "));
    const start = upgrade.indexOf("compose up -d --wait");
    const repair = upgrade.indexOf("if ! reindex_links; then");
    const doctor = upgrade.lastIndexOf("doctor");
    expect(start).toBeGreaterThan(-1);
    expect(repair).toBeGreaterThan(start);
    expect(doctor).toBeGreaterThan(repair);
    expect(upgrade).toContain("Link index repair failed. The upgraded app is running; do not roll back or downgrade it.");
    expect(upgrade).toContain("rerun 'make reindex-links'");
    expect(ops).not.toMatch(/compose up[^\n]*node reindex\.mjs/);
    expect(ops).not.toContain("compose start app\n  reindex_links");
  });

  it("runs a disposable self-host repair check before the backup gate in CI", () => {
    const workflow = read(".github/workflows/container.yml");
    const step = "      - name: Repair stale link rows with the bundled self-host CLI\n        run: node scripts/test/self-host-reindex.mjs\n";
    expect(workflow).toContain(step);
    expect(workflow.indexOf("node scripts/test/self-host-reindex.mjs")).toBeLessThan(
      workflow.indexOf("Exercise backup, safe recovery and upgrade on disposable data"),
    );
    const script = read("scripts/test/self-host-reindex.mjs");
    expect(script).toContain("See [note](notes/b&#37;2Emd#top).");
    expect(script).toContain("extractor_version = 2, link_count = 0");
    expect(script).toContain("0\\tPATH\\tnotes/b.md\\ttop\\tnote\\t1");
    expect(script).toContain("indexed, 0 skipped");
    expect(script).toContain("async function manualRepair()");
  });

  it("prepares an independently stale document and verifies upgrade repairs it automatically", () => {
    const workflow = read(".github/workflows/container.yml");
    const lines = workflow.split("\n");
    const upgradeLine = lines.findIndex((line) => line.trim() === "KH_IMAGE=knowledge-hub:local make upgrade");
    expect(upgradeLine).toBeGreaterThan(-1);
    expect(lines[upgradeLine - 1]?.trim()).toBe("reindex_document=$(node scripts/test/self-host-reindex.mjs --prepare)");
    expect(lines[upgradeLine + 1]?.trim()).toBe('node scripts/test/self-host-reindex.mjs --verify "$reindex_document"');

    const restoredStart = workflow.indexOf("export COMPOSE_PROJECT_NAME=kh-restore-test");
    const upgradeAt = workflow.indexOf("KH_IMAGE=knowledge-hub:local make upgrade", restoredStart);
    expect(restoredStart).toBeGreaterThan(-1);
    expect(upgradeAt).toBeGreaterThan(restoredStart);
    expect(workflow.slice(restoredStart, upgradeAt)).not.toContain("make reindex-links");

    const script = read("scripts/test/self-host-reindex.mjs");
    expect(script).toContain("--prepare");
    expect(script).toContain("--verify");
    expect(script).toMatch(/mode === "--prepare"\) \{\n  const documentId = await prepareStaleDocument\(\);\n  console\.log\(documentId\);\n\}/);
    expect(script).toContain("verifyRepaired(documentIdArg)");
  });

  it("documents the self-hosted and Vercel operator paths in both languages", () => {
    for (const path of ["docs/operations/self-hosting.md", "docs/operations/self-hosting.zh-TW.md"]) {
      const doc = read(path);
      expect(doc).toContain("make reindex-links");
      expect(doc).toContain("make upgrade");
      expect(doc).toContain("node /app/reindex.mjs");
      expect(doc).toContain("self-host.sh up");
    }
    const rollout = read("docs/operations/document-link-index-rollout.md");
    expect(rollout).toContain("make reindex-links");
    expect(rollout).toContain("Link index up to date");
    expect(rollout).toContain("vercel-build: repairing the link index.");
  });
});
