import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function run(script: string, args: string[] = [], env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env } as NodeJS.ProcessEnv,
  });
  return { status: result.status, stdout: result.stdout.trim() };
}

describe("vercel-ignore.mjs", () => {
  it("skips preview and development builds", () => {
    expect(run("scripts/vercel-ignore.mjs", [], { VERCEL_ENV: "preview" }).status).toBe(0);
    expect(run("scripts/vercel-ignore.mjs", [], { VERCEL_ENV: "development" }).status).toBe(0);
  });
  it("builds production and unset environments", () => {
    expect(run("scripts/vercel-ignore.mjs", [], { VERCEL_ENV: "production" }).status).toBe(1);
    expect(run("scripts/vercel-ignore.mjs").status).toBe(1);
  });
});

describe("vercel-build.mjs --dry-run", () => {
  it("migrates in production when a direct URL is available", () => {
    const result = run("scripts/vercel-build.mjs", ["--dry-run"], {
      VERCEL_ENV: "production", KM_DB_MIGRATE_URL: "mysql://direct/db", KM_DB_URL: "mysql://pooled/db",
    });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      build: true,
      buildScript: "scripts/build.mjs",
      migrate: true,
      reindex: true,
      migrationUrlSource: "direct",
      authProvider: "local",
      authErrors: [],
    });
  });
  it("skips migrations outside production or when disabled", () => {
    expect(JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "preview", KM_DB_URL: "mysql://pooled/db" }).stdout)).toMatchObject({ migrate: false });
    expect(JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "production", KM_MIGRATE_ON_BUILD: "0", KM_DB_URL: "mysql://pooled/db" }).stdout)).toMatchObject({ migrate: false });
  });
  it("repairs the link index only after a migration, unless disabled (deploy link reindex spec §1, §3)", () => {
    const dry = (env: Record<string, string>) => JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { KM_DB_URL: "mysql://pooled/db", ...env }).stdout);
    expect(dry({ VERCEL_ENV: "production", KM_REINDEX_ON_BUILD: "0" })).toMatchObject({ migrate: true, reindex: false });
    expect(dry({ VERCEL_ENV: "production", KM_MIGRATE_ON_BUILD: "0" })).toMatchObject({ migrate: false, reindex: false });
    expect(dry({ VERCEL_ENV: "preview" })).toMatchObject({ migrate: false, reindex: false });
  });
  it("reports the application-URL fallback", () => {
    const out = JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "production", KM_DB_URL: "mysql://pooled/db" }).stdout);
    expect(out).toMatchObject({ migrate: true, migrationUrlSource: "app" });
  });
  it("ignores the build hook on Vercel and honors it elsewhere", () => {
    const onVercel = JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "production", VERCEL: "1", KM_VERCEL_BUILD_SCRIPT: "/tmp/fake-build.mjs", KM_DB_URL: "mysql://pooled/db" }).stdout);
    expect(onVercel.buildScript).toBe("scripts/build.mjs");
    const local = JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "preview", KM_VERCEL_BUILD_SCRIPT: "/tmp/fake-build.mjs" }).stdout);
    expect(local.buildScript).toBe("/tmp/fake-build.mjs");
  });
  it("fails when production migration has no URL", () => {
    expect(run("scripts/vercel-build.mjs", ["--dry-run"], { VERCEL_ENV: "production" }).status).toBe(1);
  });
});

describe("vercel.json", () => {
  it("builds through the migration-aware script and targets the database region", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(config).toMatchObject({
      framework: "nextjs",
      installCommand: "npm ci",
      buildCommand: "node scripts/vercel-build.mjs",
      ignoreCommand: "node scripts/vercel-ignore.mjs",
      skipMiddlewareRequestBody: true,
      regions: ["iad1"],
    });
  });
});

describe("Google auth build policy", () => {
  it("validates Google auth env only when that provider is selected", () => {
    const local = JSON.parse(run("scripts/vercel-build.mjs", ["--dry-run"], { KM_IDENTITY_PROVIDER: "local" }).stdout);
    expect(local.authErrors).toEqual([]);

    const missing = run("scripts/vercel-build.mjs", ["--dry-run"], { KM_IDENTITY_PROVIDER: "google" });
    expect(missing.status).toBe(1);
    expect(JSON.parse(missing.stdout).authErrors).toEqual(expect.arrayContaining(["AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"]));

    const complete = run("scripts/vercel-build.mjs", ["--dry-run"], {
      KM_IDENTITY_PROVIDER: "google",
      AUTH_SECRET: "secret", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "google-secret",
      AUTH_URL: "https://km.example.com", KM_PUBLIC_ORIGIN: "https://km.example.com",
    });
    expect(complete.status).toBe(0);
    expect(JSON.parse(complete.stdout).authErrors).toEqual([]);
  });

  it("rejects a mismatched AUTH_URL and KM_PUBLIC_ORIGIN", () => {
    const result = run("scripts/vercel-build.mjs", ["--dry-run"], {
      KM_IDENTITY_PROVIDER: "google",
      AUTH_SECRET: "secret", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "google-secret",
      AUTH_URL: "https://a.example.com", KM_PUBLIC_ORIGIN: "https://b.example.com",
    });
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).authErrors).toContain("AUTH_URL must match KM_PUBLIC_ORIGIN");
  });

  it("rejects an unknown provider instead of failing on every request", () => {
    const result = run("scripts/vercel-build.mjs", ["--dry-run"], { KM_IDENTITY_PROVIDER: "Google" });
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).authErrors).toContain(
      "KM_IDENTITY_PROVIDER must be one of local, company-sso, google",
    );
  });

  it("normalizes surrounding whitespace in the provider name", () => {
    const result = run("scripts/vercel-build.mjs", ["--dry-run"], {
      KM_IDENTITY_PROVIDER: " google ",
      AUTH_SECRET: "secret", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "google-secret",
      AUTH_URL: "https://km.example.com", KM_PUBLIC_ORIGIN: "https://km.example.com",
    });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ authProvider: "google", authErrors: [] });
  });

  it("rejects the site password together with Google", () => {
    const result = run("scripts/vercel-build.mjs", ["--dry-run"], {
      KM_IDENTITY_PROVIDER: "google", KM_SITE_PASSWORD: "hunter2",
      AUTH_SECRET: "secret", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "google-secret",
      AUTH_URL: "https://km.example.com", KM_PUBLIC_ORIGIN: "https://km.example.com",
    });
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).authErrors).toContain(
      "KM_SITE_PASSWORD must be unset when the Google provider is selected",
    );
  });

  it("requires https and a root path in production", () => {
    const base = {
      VERCEL_ENV: "production", KM_MIGRATE_ON_BUILD: "0", KM_IDENTITY_PROVIDER: "google",
      AUTH_SECRET: "secret", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "google-secret",
    };
    const http = run("scripts/vercel-build.mjs", ["--dry-run"], {
      ...base, AUTH_URL: "http://km.example.com", KM_PUBLIC_ORIGIN: "http://km.example.com",
    });
    expect(http.status).toBe(1);
    expect(JSON.parse(http.stdout).authErrors).toContain("AUTH_URL must use https in production");

    const withPath = run("scripts/vercel-build.mjs", ["--dry-run"], {
      ...base, AUTH_URL: "https://km.example.com/app", KM_PUBLIC_ORIGIN: "https://km.example.com/app",
    });
    expect(withPath.status).toBe(1);
    expect(JSON.parse(withPath.stdout).authErrors).toContain("AUTH_URL and KM_PUBLIC_ORIGIN must not include a path");
  });
});

describe("upload exclusions", () => {
  it("keeps credentials, dumps, and local tooling out of Vercel uploads and git", () => {
    const vercelIgnore = readFileSync(".vercelignore", "utf8").split(/\r?\n/);
    for (const pattern of [
      ".env", ".env.*", "*.sql",
      ".opencode", ".playwright-mcp", ".cache", "coverage", "blob-report", "*.log", ".DS_Store", "docs/ui-comparisons",
    ]) {
      expect(vercelIgnore).toContain(pattern);
    }
    expect(readFileSync(".gitignore", "utf8").split(/\r?\n/)).toContain("*.sql");
  });
});

describe("vercel-build.mjs ordering", () => {
  it.skipIf(process.platform === "win32")("builds before migrating and never migrates after a failed build", () => {
    const dir = mkdtempSync(join(tmpdir(), "km-vercel-build-"));
    const build = join(dir, "build.mjs");
    const npm = join(dir, "npm");
    try {
      writeFileSync(build, 'console.log("BUILD"); process.exit(0);\n');
      writeFileSync(npm, '#!/bin/sh\necho MIGRATE\nexit 0\n');
      chmodSync(npm, 0o755);
      const env = {
        ...process.env,
        PATH: `${dir}:${process.env.PATH ?? ""}`,
        VERCEL_ENV: "production",
        KM_MIGRATE_ON_BUILD: "1",
        KM_DB_MIGRATE_URL: "mysql://direct/db",
        KM_VERCEL_BUILD_SCRIPT: build,
      };
      const ok = spawnSync(process.execPath, ["scripts/vercel-build.mjs"], { encoding: "utf8", env });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain("BUILD");
      expect(ok.stdout.indexOf("MIGRATE")).toBeGreaterThan(ok.stdout.indexOf("BUILD"));

      const fallbackEnv: Record<string, string | undefined> = { ...env, KM_DB_URL: "mysql://pooled/db" };
      delete fallbackEnv.KM_DB_MIGRATE_URL;
      const fallback = spawnSync(process.execPath, ["scripts/vercel-build.mjs"], { encoding: "utf8", env: fallbackEnv as NodeJS.ProcessEnv });
      expect(fallback.status).toBe(0);
      expect(fallback.stderr).toContain("falling back");

      writeFileSync(build, 'console.log("BUILD"); process.exit(3);\n');
      const failed = spawnSync(process.execPath, ["scripts/vercel-build.mjs"], { encoding: "utf8", env });
      expect(failed.status).toBe(3);
      expect(failed.stdout).not.toContain("MIGRATE");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Deploy link reindex spec §1–§2: build, migrate, then repair the link index; a failed repair never fails the deploy.
  it.skipIf(process.platform === "win32")("repairs the link index after the migration, and a failed repair leaves the deploy green", () => {
    const dir = mkdtempSync(join(tmpdir(), "km-vercel-build-"));
    const build = join(dir, "build.mjs");
    const npm = join(dir, "npm");
    // The stub `npm` names the script it was asked to run, the URL it was given, and fails a script listed in FAIL.
    // `exec sleep` for a script listed in SLOW: the build's SIGKILL then ends the sleep itself, not a shell around it.
    // The stub stands for npm passing the backstop's SIGTERM on to its script, as npm does.
    const stub = (fail: string, slow = "none") => `#!/bin/sh\necho "NPM $2 $KM_DB_URL limit=$KM_REINDEX_TIMEOUT_MS"\ncase "$2" in ${fail}) exit 4;; ${slow}) exec sleep 20;; esac\nexit 0\n`;
    try {
      writeFileSync(build, 'console.log("BUILD"); process.exit(0);\n');
      chmodSync(build, 0o755);
      const env = {
        ...process.env,
        PATH: `${dir}:${process.env.PATH ?? ""}`,
        VERCEL_ENV: "production",
        KM_DB_MIGRATE_URL: "mysql://direct/db",
        KM_DB_URL: "mysql://pooled/db",
        KM_VERCEL_BUILD_SCRIPT: build,
      };
      const go = (fail: string, extra: Record<string, string> = {}, slow?: string) => {
        writeFileSync(npm, stub(fail, slow));
        chmodSync(npm, 0o755);
        return spawnSync(process.execPath, ["scripts/vercel-build.mjs"], { encoding: "utf8", env: { ...env, ...extra } });
      };

      const ok = go("none");
      expect(ok.status).toBe(0);
      const order = ["BUILD", "NPM db:migrate mysql://direct/db", "NPM db:reindex-document-links mysql://direct/db limit=900000"].map(line => ok.stdout.indexOf(line));
      expect(order.every(index => index >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(ok.stderr).not.toContain("did not finish");

      const repairFails = go("db:reindex-document-links");
      expect(repairFails.status).toBe(0);
      expect(repairFails.stderr).toContain("did not finish (exit 4)");
      expect(repairFails.stderr).toContain("npm run db:reindex-document-links");

      // A repair that does not keep its limit is stopped by the backstop, at twice it, and the deploy still goes ahead.
      const started = Date.now();
      const hangs = go("none", { KM_REINDEX_TIMEOUT_MS: "500" }, "db:reindex-document-links");
      expect(hangs.status).toBe(0);
      expect(hangs.stdout).toContain("limit=500");
      expect(hangs.stderr).toContain("still running after 1000 ms, stopped");
      expect(Date.now() - started).toBeLessThan(15_000);

      // A limit that is not a whole number of milliseconds is the default, never a crash after the migration.
      for (const limit of ["1.5", "Infinity", "-1", "soon"]) {
        const odd = go("none", { KM_REINDEX_TIMEOUT_MS: limit });
        expect(odd.status).toBe(0);
        expect(odd.stdout).toContain("limit=900000");
      }

      const migrationFails = go("db:migrate");
      expect(migrationFails.status).toBe(4);
      expect(migrationFails.stdout).not.toContain("repairing the link index");
      expect(migrationFails.stdout).not.toContain("db:reindex-document-links");

      const off = go("none", { KM_REINDEX_ON_BUILD: "0" });
      expect(off.status).toBe(0);
      expect(off.stdout).toContain("NPM db:migrate");
      expect(off.stdout).not.toContain("NPM db:reindex-document-links");
      expect(off.stdout).toContain("KM_REINDEX_ON_BUILD=0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
