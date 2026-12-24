/**
 * Before/after screenshots for the 2026-12-24 UI review PRs.
 *
 *   tsx scripts/screenshots/ui-review-2026-12-24.ts <set> <before-ref> [after-ref]
 *
 * Each side is a ref exported with `git archive` (the after side defaults to the working tree), run in turn as
 * `next dev` against one isolated, synthetic database: the repository is public, so nothing from a developer's own
 * data reaches a PNG. The browser is in Asia/Taipei, so a timestamp shows the reader's zone. PNGs land in
 * docs/superpowers/verification/2026-12-24-<set>/.
 */
import "dotenv/config";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, request, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../db/test-database";
import { runMigrations } from "../db/migrate";
import { stageReadingFolder } from "../../tests/e2e/fixtures/folder-reading";

const project = process.cwd();
const logs = path.join(project, "coverage/agent-logs"); // gitignored; created on each run
const APP_FILES = ["src", "public", "next.config.ts", "next-env.d.ts", "tsconfig.json", "package.json", "postcss.config.mjs", "tailwind.config.ts"];

type Theme = "light" | "dark";
type DocRef = { sourceId: string; documentId: string };
/** `doc` is a synced document (it has a folder path); `outlined` has headings, so focus mode offers its outline. */
type Seed = { ws: string; sourceId: string; runId: string; doc: DocRef; outlined: DocRef; reference: DocRef };
type Scene = {
  name: string;
  themes?: Theme[];
  viewport?: { width: number; height: number };
  /** Opens the view and returns what to photograph; a clip pads the element by `pad` px. */
  shoot: (page: Page, seed: Seed) => Promise<Locator | "page">;
  pad?: number;
  /** Crop a tall element to its top this many CSS px. */
  maxHeight?: number;
};

/** The document, then hydration if it comes within a minute; slow images alone never fail a shot. */
async function open(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("load", { timeout: 60_000 }).catch(() => console.warn(`[ui-review] ${url}: no load event in 60s`));
}

async function focusVisibly(page: Page, target: Locator) {
  await page.keyboard.press("Tab"); // the last input was a key, so focus() shows the ring as Tab would
  await target.focus();
}

/** ⌘K, pressed until it answers (a key before hydration reaches no listener), with `query` typed and the list settled. */
async function palette(page: Page, query: string) {
  const field = page.getByRole("dialog").getByRole("combobox");
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(field).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.locator('[role="listbox"][aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  await field.fill(query);
  await page.waitForTimeout(400);
  return page.getByRole("dialog");
}

const primary = (page: Page) => page.getByRole("navigation", { name: "Primary" });

/** The page's own `main`, inside the shell's scrolling one. */
const pageMain = (page: Page) => page.locator("#kh-workspace-main main").first();

const phone = { width: 390, height: 844 };
const settled = async (page: Page) => { await expect(pageMain(page).locator("h1")).toBeVisible(); await page.mouse.move(0, 0); };

const SETS: Record<string, Scene[]> = {
  // The surfaces the three PRs changed, at phone width, in dark, under keyboard focus and with a long name.
  polish: [
    { name: "phone-agents", viewport: phone, shoot: async (page, { ws }) => { await open(page, `/w/${ws}/agents`); await settled(page); return "page"; } },
    { name: "phone-task-results", viewport: phone, shoot: async (page, { ws }) => { await open(page, `/w/${ws}/tasks`); await settled(page); return "page"; } },
    { name: "phone-sources-pending", viewport: phone, themes: ["light", "dark"], shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources?sync=pending`); await settled(page); return "page"; } },
    { name: "phone-sources-failed", viewport: phone, shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources?sync=failed`); await settled(page); return "page"; } },
    { name: "phone-insights-sync", viewport: phone, shoot: async (page, { ws }) => { await open(page, `/w/${ws}/profile`); await settled(page); const sync = pageMain(page).locator('section[aria-labelledby="sync-overview"]').filter({ visible: true }).first(); await sync.scrollIntoViewIfNeeded(); return sync; } },
    { name: "phone-palette", viewport: phone, shoot: async (page, { ws }) => { await open(page, `/w/${ws}/home`); await palette(page, "insights"); return "page"; } },
    { name: "sources-chip-focus", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources?sync=pending`); await settled(page); await focusVisibly(page, page.getByRole("link", { name: /^Remove filter/ })); return pageMain(page); }, maxHeight: 640 },
    { name: "sources-new-folder-hover", themes: ["light", "dark"], shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources?sync=pending`); await settled(page); const rows = page.getByRole("list", { name: "New folders awaiting Apply" }); await rows.locator("a").first().hover(); return rows; } },
    { name: "agents-tab-focus", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/agents`); await settled(page); await focusVisibly(page, page.getByRole("navigation", { name: "Agents", exact: true }).getByRole("link", { name: "Task results" })); return pageMain(page); }, maxHeight: 220 },
    { name: "task-results-lifecycle", themes: ["light", "dark"], shoot: async (page, { ws }) => { await open(page, `/w/${ws}/tasks`); await settled(page); return pageMain(page); }, maxHeight: 300 },
  ],
  "page-merges": [
    { name: "agents-overview", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/agents`); await expect(pageMain(page).locator("h1")).toBeVisible(); return pageMain(page); }, maxHeight: 520 },
    { name: "task-results", themes: ["light", "dark"], shoot: async (page, { ws }) => { await open(page, `/w/${ws}/tasks`); await expect(pageMain(page).locator("h1")).toBeVisible(); return pageMain(page); }, maxHeight: 420 },
    // The old addresses on both sides: what a bookmark opened before, and where it lands now.
    { name: "old-awaiting-apply-link", themes: ["light", "dark"], shoot: async (page, { ws }) => { await open(page, `/w/${ws}/profile/sync?filter=pending`); await expect(pageMain(page).locator("h1")).toBeVisible(); await page.mouse.move(0, 0); return pageMain(page); }, maxHeight: 560 },
    { name: "old-failed-link", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/profile/sync?filter=failed`); await expect(pageMain(page).locator("h1")).toBeVisible(); await page.mouse.move(0, 0); return pageMain(page); }, maxHeight: 420 },
    { name: "old-source-health-link", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources/health`); await expect(pageMain(page).locator("h1")).toBeVisible(); await page.mouse.move(0, 0); return pageMain(page); }, maxHeight: 560 },
    { name: "sources-header", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/sources`); const header = pageMain(page).locator("header").first(); await expect(header).toBeVisible(); return header; } },
  ],
  "nav-findability": [
    { name: "palette-go-to", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/home`); return palette(page, "Go to"); } },
    { name: "palette-statistics", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/home`); return palette(page, "statistics"); } },
    { name: "palette-guide", shoot: async (page, { ws }) => { await open(page, `/w/${ws}/home`); return palette(page, "guide"); } },
    {
      name: "switch-on-task-results",
      themes: ["light", "dark"],
      shoot: async (page, { ws }) => { await open(page, `/w/${ws}/tasks`); await expect(primary(page)).toBeVisible(); await page.mouse.move(800, 600); return primary(page); },
      pad: 8,
    },
    {
      name: "switch-on-copy-for-agent",
      shoot: async (page, { ws }) => { await open(page, `/w/${ws}/agent-context`); await expect(primary(page)).toBeVisible(); await page.mouse.move(800, 600); return primary(page); },
      pad: 8,
    },
    {
      name: "switch-on-graph",
      themes: ["light", "dark"],
      shoot: async (page, { ws }) => { await open(page, `/w/${ws}/graph`); await expect(primary(page)).toBeVisible(); await page.mouse.move(800, 600); return primary(page); },
      pad: 8,
    },
    {
      name: "copy-for-agent-header",
      shoot: async (page, { ws }) => {
        await open(page, `/w/${ws}/agent-context`);
        const heading = page.getByRole("heading", { name: "Copy for Agent", level: 1 });
        await expect(heading).toBeVisible();
        return heading.locator("xpath=ancestor::header[1]");
      },
    },
  ],
  "contract-fixes": [
    // Spacing and max-width utilities that compiled to nothing: the margin above each is what changed. Read-only
    // scenes only: the new-note starter creates a document as it opens, which would change every later shot.
    { name: "help-format-reference", shoot: async page => { await open(page, "/help"); const heading = page.locator("#format-reference-heading"); await heading.scrollIntoViewIfNeeded(); return heading; }, pad: 64 },
    { name: "document-linked-from", shoot: async (page, { ws, reference }) => { await open(page, `/w/${ws}/knowledge/${reference.sourceId}/${reference.documentId}`); const footer = page.locator("section[data-backlinks]"); await footer.scrollIntoViewIfNeeded(); return footer; }, pad: 48 },
    {
      name: "help-note",
      themes: ["light", "dark"],
      shoot: async page => {
        await open(page, "/help?lang=en#format-reference");
        const note = page.locator("section section").filter({ hasText: "If you rename or move a file" }).last();
        await note.scrollIntoViewIfNeeded();
        return note;
      },
    },
    {
      name: "home-empty-notes",
      shoot: async (page, { ws }) => {
        await open(page, `/w/${ws}/home`);
        await page.getByText(/^Empty notes \(/).click();
        const details = page.locator("details").filter({ has: page.getByText(/^Empty notes \(/) });
        await expect(details.locator("li").first()).toBeVisible();
        return details;
      },
    },
    {
      name: "insights-period-and-focus",
      shoot: async (page, { ws }) => {
        await open(page, `/w/${ws}/profile?days=30`);
        const period = page.getByRole("navigation", { name: "Statistics period" });
        await focusVisibly(page, period.getByRole("link", { name: "7 days" }));
        return period;
      },
      pad: 12,
    },
    {
      name: "insights-link-focus",
      shoot: async (page, { ws }) => {
        await open(page, `/w/${ws}/profile`);
        const link = page.getByRole("link", { name: /Unread updates/ });
        await link.scrollIntoViewIfNeeded();
        await focusVisibly(page, link);
        return link;
      },
      pad: 12,
    },
    {
      name: "document-copy-path-focus",
      shoot: async (page, { ws, doc }) => {
        await open(page, `/w/${ws}/knowledge/${doc.sourceId}/${doc.documentId}`);
        await page.getByRole("button", { name: "Details", exact: true }).click();
        const copy = page.getByRole("button", { name: "Copy path", exact: true });
        await focusVisibly(page, copy);
        return copy.locator("xpath=..");
      },
      pad: 12,
    },
    {
      name: "sync-run-diff",
      shoot: async (page, { ws, sourceId, runId }) => {
        await open(page, `/w/${ws}/sources/${sourceId}/runs/${runId}`);
        await page.getByText("View changes", { exact: true }).first().click();
        const pre = page.locator("details[open] pre").first();
        await expect(pre).toBeVisible();
        return pre.locator("xpath=..");
      },
    },
    {
      name: "focus-mode-jump",
      themes: ["light", "dark"],
      shoot: async (page, { ws, outlined }) => {
        await open(page, `/w/${ws}/knowledge/${outlined.sourceId}/${outlined.documentId}`);
        await page.getByRole("button", { name: "Document actions", exact: true }).click();
        await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
        const jump = page.getByRole("button", { name: "Jump to heading" });
        await expect(jump).toBeVisible();
        await page.mouse.move(0, 0);
        return jump;
      },
      pad: 24,
    },
  ],
};

async function seed(api: APIRequestContext, ws: string): Promise<Seed> {
  const apply = async (snapshot: string) => {
    const response = await api.post(`/api/source-imports/${snapshot}/apply`, { data: {} });
    expect(response.ok()).toBe(true);
    return (await response.json()) as { sourceId: string; runId: string };
  };
  const first = await apply(await stageReadingFolder(api, { workspaceId: ws, sourceName: "Engineering handbook", fixture: "reading-flow-v1" }));
  // A second sync of the same folder, changed: the run whose detail shows a diff.
  const { runId } = await apply(await stageReadingFolder(api, { workspaceId: ws, sourceId: first.sourceId, sourceName: "Engineering handbook", fixture: "reading-flow-v2" }));
  // Awaiting Apply, twice: a change to a folder that is a Source, and a folder that is not one yet.
  const product = await apply(await stageReadingFolder(api, { workspaceId: ws, sourceName: "Product docs", fixture: "reading-flow-v1" }));
  await stageReadingFolder(api, { workspaceId: ws, sourceId: product.sourceId, sourceName: "Product docs", fixture: "reading-flow-v2" });
  await stageReadingFolder(api, { workspaceId: ws, sourceName: "Research notes", fixture: "reading-flow-v1" });
  await stageReadingFolder(api, { workspaceId: ws, sourceName: "Quarterly planning notes from the platform reliability working group, 2026", fixture: "reading-flow-v1" });
  const source = { id: first.sourceId };
  expect((await api.put(`/api/workspaces/${ws}/onboarding`, { data: { value: { schemaVersion: 1, dismissed: true }, version: 0 } })).ok()).toBe(true);
  expect((await api.post(`/api/workspaces/${ws}/documents`, { data: { title: "Untitled", markdown: "" } })).ok()).toBe(true);
  const outlinedResponse = await api.post(`/api/workspaces/${ws}/documents`, { data: { title: "Release checklist", markdown: "## Before the freeze\n\nTag the branch.\n\n## Release day\n\nPublish the notes.\n\n## After\n\nWatch the dashboards." } });
  expect(outlinedResponse.ok()).toBe(true);
  const outlined = (await outlinedResponse.json()) as DocRef;
  expect((await api.put(`/api/workspaces/${ws}/personal`, { data: { key: "draft:new", value: { title: "Release planning notes", markdown: "# Release planning notes\nNext steps", baseRevisionId: null }, version: 0 } })).ok()).toBe(true);
  const { targets } = await (await api.get(`/api/workspaces/${ws}/link-targets`)).json();
  const doc = targets.find((t: { sourceId: string }) => t.sourceId === source.id);
  // guide.md links to [[Reference]], so Reference has a Linked from footer.
  const reference = targets.find((t: { sourceId: string; title: string }) => t.sourceId === source.id && t.title === "Reference");
  return { ws, sourceId: source.id, runId, doc, outlined, reference };
}

async function prepare(root: string, from: string | null) {
  await mkdir(root, { recursive: true });
  if (from) {
    // No shell: the ref is an argument, never parsed as a command line.
    const tree = execFileSync("git", ["archive", "--format=tar", from, ...APP_FILES], { cwd: project, maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "-C", root], { input: tree });
  }
  else for (const file of APP_FILES) await cp(path.join(project, file), path.join(root, file), { recursive: true });
  await symlink(path.join(project, "node_modules"), path.join(root, "node_modules"), "dir");
  const css = path.join(root, "src/app/globals.css");
  await writeFile(css, (await readFile(css, "utf8")) + "\n/* Screenshot fixture: hide development chrome. */\nnextjs-portal { display: none !important; }\n");
}

/** Each server's output goes to coverage/agent-logs/ui-review-<label>.log, for when a page never answers. */
function serve(label: string, root: string, port: number, db: ReturnType<typeof databaseConfig> & { database: string }): ChildProcess {
  const server = spawn(process.execPath, [path.join(project, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, NODE_ENV: "development",
      // KM_DB_URL wins over KM_DB_* (config.ts) and may name a deployed database; the site password would hold every
      // request at its gate. Neither is the isolated database these shots must come from.
      KM_DB_URL: "", KM_SITE_PASSWORD: "", TASK_SEARCH_READ_ENABLED: "false",
      KM_DB_HOST: db.host, KM_DB_PORT: String(db.port), KM_DB_USER: db.user, KM_DB_PASSWORD: db.password, KM_DB_NAME: db.database,
      KM_IDENTITY_PROVIDER: "local", KM_LOCAL_IDENTITY_ENABLED: "true", KM_TEAM_WORKSPACES_ENABLED: "false",
      KM_LOCAL_ID: "0199f000-0000-7000-8000-000000000909", KM_LOCAL_EMP_ID: "E2E-0909", KM_LOCAL_NAME: "Knowledge User", KM_LOCAL_ORG_CODE: "E2E",
    },
  });
  const log = createWriteStream(path.join(logs, `ui-review-${label}.log`));
  log.on("error", error => console.error(`[ui-review] server log for ${label}: ${error.message}`));
  server.stdout?.pipe(log);
  server.stderr?.pipe(log);
  return server;
}

async function ready(server: ChildProcess, origin: string): Promise<string> {
  const api = await request.newContext({ baseURL: origin, timeout: 60_000 });
  try {
    for (let attempt = 0; attempt < 1200; attempt++) {
      if (server.exitCode !== null) throw Error(`${origin} exited; see coverage/agent-logs/ui-review-*.log`);
      try {
        const response = await api.get("/api/workspaces");
        if (response.ok()) return (await response.json()).items.find((w: { type: string }) => w.type === "PERSONAL").id;
      } catch { /* still compiling */ }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw Error(`${origin} never answered; see coverage/agent-logs/ui-review-*.log`);
  } finally { await api.dispose(); }
}

async function stop(server: ChildProcess) {
  if (server.exitCode !== null) return;
  server.kill("SIGTERM");
  await new Promise(resolve => { server.once("close", resolve); setTimeout(resolve, 5000); });
}

async function shoot(browser: Browser, origin: string, label: string, scenes: Scene[], seeded: Seed, output: string) {
  for (const scene of scenes) {
    for (const theme of scene.themes ?? ["light"]) {
      // One scene that cannot be shot is reported, not the end of the run: the rest are still evidence.
      await shootOne(browser, origin, label, scene, theme, seeded, output).catch(error => {
        process.exitCode = 1;
        console.error(`[ui-review] FAILED ${label}-${scene.name}-${theme}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
      });
    }
  }
}

async function shootOne(browser: Browser, origin: string, label: string, scene: Scene, theme: Theme, seeded: Seed, output: string) {
  const file = path.join(output, `${label}-${scene.name}${scene.themes ? `-${theme}` : ""}.png`);
  await rm(file, { force: true }); // a scene that fails now must not leave the last run's picture to be committed
  const context = await browser.newContext({ baseURL: origin, viewport: scene.viewport ?? { width: 1440, height: 900 }, timezoneId: "Asia/Taipei", locale: "en-US", deviceScaleFactor: 2 });
  try {
    await context.addInitScript(value => localStorage.setItem("kh:theme", value), theme);
    const page = await context.newPage();
    page.setDefaultTimeout(180_000);
    page.setDefaultNavigationTimeout(600_000); // a cold `next dev` compiles each route on its first request
    const target = await scene.shoot(page, seeded);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    if (target === "page") await page.screenshot({ path: file, animations: "disabled" });
    else {
      const box = await target.boundingBox();
      if (!box) throw Error(`${scene.name}: nothing to photograph on ${label}`);
      const pad = scene.pad ?? 16;
      const height = Math.min(box.height, scene.maxHeight ?? Infinity) + pad * 2;
      await page.screenshot({ path: file, animations: "disabled", clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height } });
    }
    console.log(`[ui-review] ${path.relative(project, file)}`);
  } finally { await context.close(); }
}

/**
 * One server at a time: every "before" shot, then every "after" one. Two `next dev` servers compiling the document
 * route at once did not finish on a loaded machine. `after-ref` defaults to the working tree.
 */
async function main() {
  const [set, beforeRef, afterRef] = process.argv.slice(2);
  const scenes = SETS[set];
  if (!scenes || !beforeRef) throw Error(`usage: <set> <before-ref> [after-ref]; sets: ${Object.keys(SETS).join(", ")}`);
  if (process.env.SHOTS_ONLY && !["before", "after"].includes(process.env.SHOTS_ONLY)) throw Error(`SHOTS_ONLY is before or after, not ${process.env.SHOTS_ONLY}`);
  // SHOTS_OUT writes elsewhere and SHOTS_ONLY=before|after shoots one side, for looking before deciding what to change.
  const output = process.env.SHOTS_OUT ? path.resolve(process.env.SHOTS_OUT) : path.join(project, `docs/superpowers/verification/2026-12-24-${set}`);
  await mkdir(output, { recursive: true });
  await mkdir(logs, { recursive: true });
  // Everything made below is undone by cleanup(), on success, on error and on Ctrl-C: an isolated database left
  // behind is someone else's disk.
  let base: string | null = null;
  let handle: Awaited<ReturnType<typeof provisionIsolatedDatabase>> | null = null;
  let server: ChildProcess | null = null;
  let browser: Browser | null = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    await browser?.close().catch(() => {});
    if (server) await stop(server);
    if (handle) await disposeIsolatedDatabase(handle).catch(error => console.error(`[ui-review] could not drop ${handle?.databaseName}: ${error}`));
    if (base) await rm(base, { recursive: true, force: true });
  };
  const interrupted = (signal: NodeJS.Signals) => {
    console.error(`[ui-review] ${signal}: cleaning up`);
    void cleanup().finally(() => process.exit(130));
  };
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  try {
    base = await mkdtemp(path.join(tmpdir(), "km-ui-review-"));
    handle = await provisionIsolatedDatabase("e2e");
    const db = { ...databaseConfig("e2e"), database: handle.databaseName };
    const launched = await chromium.launch({ headless: true });
    browser = launched;
    const pool = createDatabasePool(db);
    await runMigrations(pool); await pool.end();
    const sides = [{ label: "before", ref: beforeRef }, { label: "after", ref: afterRef ?? null }].filter(side => !process.env.SHOTS_ONLY || side.label === process.env.SHOTS_ONLY);
    for (const side of sides) await prepare(path.join(base, side.label), side.ref);
    console.log("[ui-review] trees ready");
    let seeded: Seed | null = null;
    for (const side of sides) {
      const origin = "http://127.0.0.1:3211";
      server = serve(side.label, path.join(base, side.label), 3211, db);
      const ws = await ready(server, origin);
      if (!seeded) {
        const api = await request.newContext({ baseURL: origin, timeout: 600_000 });
        seeded = await seed(api, ws);
        await api.dispose();
        await assertIsolated(db, seeded);
      }
      await shoot(launched, origin, side.label, scenes, seeded, output);
      await stop(server);
      server = null;
    }
  } finally {
    await cleanup();
  }
}

/** The seed must be in the isolated database; if the server wrote anywhere else, nothing it serves may be shot. */
async function assertIsolated(db: ReturnType<typeof databaseConfig> & { database: string }, seeded: Seed) {
  const pool = createDatabasePool(db);
  try {
    const rows = await pool.query("SELECT id FROM knowledge_sources WHERE id = ?", [seeded.sourceId]);
    if (!rows.length) throw Error(`the server did not write to ${db.database}; refusing to photograph another database`);
  } finally { await pool.end(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
