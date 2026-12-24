import { test, expect } from "./fixtures/test";
import { stageReadingFolder } from "./fixtures/folder-reading";

const HOSTILE = '<img src=x onerror="window.__pwned=1"> **bold** [click](javascript:alert(1))';

test("task results in My Space: export, browse, version, archive and restore, all inert", async ({ page, request }) => {
  const nav = await (await request.get("/api/workspaces")).json();
  const ws = nav.items.find((w: { type: string }) => w.type === "PERSONAL").id;
  const sourceName = `Task export ${Date.now()}`;
  const snapshot = await stageReadingFolder(request, { workspaceId: ws, sourceName, fixture: "task-export-my-space" });
  expect((await request.post(`/api/source-imports/${snapshot}/apply`, { data: {} })).ok()).toBe(true);

  // Home links to the full Tasks page, including when task search is off.
  await page.goto(`/w/${ws}/home`);
  await page.getByRole("button", { name: "Home actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Copy for Agent" })).toBeVisible(); // the menu is drawn, so the absence below means something
  await expect(page.getByRole("menuitem", { name: "Tasks from coding agents" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("link", { name: "Open Tasks", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${ws}/tasks$`));
  const home = page.getByRole("navigation", { name: "Primary", exact: true }).getByRole("link", { name: "Home", exact: true });
  await expect(home).toBeVisible();
  await expect(home).not.toHaveAttribute("aria-current", /.+/);
  await expect(page.getByRole("navigation", { name: "Agents", exact: true }).getByRole("link", { name: "Task results", exact: true })).toHaveAttribute("aria-current", "page");

  await page.getByRole("link", { name: "Set up export" }).click();
  // With a binding already there the form sits behind "Add a machine".
  await expect(page.getByLabel("Label").or(page.getByRole("button", { name: "Add a machine" }))).toBeVisible();
  if (await page.getByRole("button", { name: "Add a machine" }).isVisible()) await page.getByRole("button", { name: "Add a machine" }).click();
  await page.getByLabel("Label").fill("e2e laptop");
  await page.getByRole("button", { name: "Create binding" }).click();
  
  // One setup line, once per machine, installing the CLI this Hub serves and carrying the token.
  const origin = new URL(page.url()).origin;
  // The page shows the token masked, so a screenshot or screen share does not carry it; Copy copies the working line.
  const shownLine = page.locator("pre").first();
  const masked = await shownLine.innerText();
  expect(masked).toMatch(/--token khx_•{8}\S{4} /);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy setup line" }).click();
  await expect(page.getByText("Copied", { exact: true })).toBeVisible();
  const setupLine = await page.evaluate(() => navigator.clipboard.readText());
  const token = /--token (\S+)/.exec(setupLine)![1];
  expect(token.startsWith("khx_")).toBe(true);
  expect(masked).toBe(setupLine.replace(token, `khx_${"•".repeat(8)}${token.slice(-4)}`));
  // textContent, not innerText: innerText skips the collapsed <details> (which holds the bare token block), textContent does not.
  expect(await page.locator("body").textContent()).not.toContain(token);
  expect(await page.content()).not.toContain(token);
  const reveal = page.getByRole("button", { name: "Show token" });
  await expect(reveal).toHaveAttribute("aria-pressed", "false");
  await reveal.click();
  await expect(reveal).toHaveAttribute("aria-pressed", "true");
  await expect(shownLine).toHaveText(setupLine);
  await reveal.click();
  await expect(shownLine).toHaveText(masked);
  expect(setupLine).toContain(`npm install -g ${origin}/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure --hub-url ${origin} --binding-id `);
  expect(setupLine).toContain(`--token ${token}`); // one paste configures (Amendment 4)
  expect(setupLine).toContain("--allow-insecure-localhost");
  expect(setupLine).not.toContain("checkout");
  const tarball = await request.get("/cli/knowledge-hub.tgz");
  expect(tarball.status()).toBe(200);
  expect([...(await tarball.body()).subarray(0, 2)]).toEqual([0x1f, 0x8b]);

  const taskId = crypto.randomUUID();
  const first = {
    schemaVersion: 1, taskId, artifactRevision: 1, agent: "claude-code", status: "completed",
    title: "Ünïcödé 任務 ✅", summary: HOSTILE, completedAt: "2026-11-04T10:00:00Z",
    verification: { status: "passed", checks: ["npm test: 3 passed"] },
    findings: ["data:text/html,<script>alert(1)</script>"],
    references: [{ type: "WIKI", path: "space-guide.md" }, { type: "WIKI", path: "missing.md" }, { type: "PR_URL", url: "https://github.com/o/r/pull/1" }],
  };
  const ingest = (body: unknown) => request.post("/api/task-results/ingest", { headers: { "x-knowledge-hub-export-token": token }, data: body });
  const created = await ingest(first);
  expect(created.status()).toBe(201);
  const { url } = await created.json();
  expect((await ingest({ ...first, artifactRevision: 2, title: "Ünïcödé 任務 v2" })).status()).toBe(201);

  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Ünïcödé 任務 v2" })).toBeVisible();
  // A task result is a detail page: no Agents tabs, and its crumb is the list it came from (page merges design §1).
  await expect(page.getByRole("navigation", { name: "Agents", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "Task results", exact: true })).toHaveAttribute("href", `/w/${ws}/tasks`);
  await expect(page.getByText(HOSTILE, { exact: true })).toBeVisible();
  await expect(page.getByText("data:text/html,<script>alert(1)</script>", { exact: true })).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  const hrefs = await page.locator("a[href]").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  for (const href of hrefs) expect(href).not.toMatch(/^\s*(?:javascript|data|vbscript):/i);

  // Scoped to the page: the sidebar tree lists the same document once it loads.
  await expect(page.locator("#kh-workspace-main").getByRole("link", { name: "Space guide" })).toHaveAttribute("href", new RegExp(`^/w/${ws}/knowledge/[0-9a-f-]+/[0-9a-f-]+$`));
  await expect(page.getByText("missing.md")).toBeVisible();
  await expect(page.getByRole("link", { name: "https://github.com/o/r/pull/1" })).toHaveAttribute("target", "_blank");

  await page.getByRole("link", { name: "Revision 1" }).click();
  await expect(page.getByRole("heading", { name: "Ünïcödé 任務 ✅" })).toBeVisible();
  await expect(page.getByText("You are viewing revision 1 of 2.")).toBeVisible();

  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
  expect((await ingest({ ...first, artifactRevision: 3 })).status()).toBe(409);
  await page.goto(`/w/${ws}/tasks`);
  await expect(page.getByRole("link", { name: /Ünïcödé 任務 v2/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Archived" }).check();
  await expect(page).toHaveURL(/archived=1/);
  await page.getByRole("link", { name: /Ünïcödé 任務 v2/ }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
  expect((await ingest({ ...first, artifactRevision: 3 })).status()).toBe(201);

  // Readable at phone width without sideways scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const missing = await page.goto(`/w/${ws}/tasks/${crypto.randomUUID()}`);
  expect(missing?.status()).toBe(404);
});

test("the Tasks page and the Agents page list task results by completion time, not arrival, with task search off", async ({ page, request }) => {
  const nav = await (await request.get("/api/workspaces")).json();
  const ws = nav.items.find((w: { type: string }) => w.type === "PERSONAL").id;
  await page.goto(`/w/${ws}/agents`);
  await expect(page.getByLabel("Label").or(page.getByRole("button", { name: "Add a machine" }))).toBeVisible();
  if (await page.getByRole("button", { name: "Add a machine" }).isVisible()) await page.getByRole("button", { name: "Add a machine" }).click();
  await page.getByLabel("Label").fill("order laptop");
  await page.getByRole("button", { name: "Create binding" }).click();
  await page.getByRole("button", { name: "Show token" }).click(); // the line is shown masked until then
  const token = /--token (\S+)/.exec(await page.locator("pre").first().innerText())![1];

  // Arrival order A, B, C; completion order B, C (09:00Z), A. Completed in 2099 so they lead any other test's results.
  const tag = `order-${Date.now()}`;
  const arrivals = [["A", "2099-01-01T08:00:00Z"], ["B", "2099-01-03T08:00:00Z"], ["C", "2099-01-02T12:00:00+03:00"]] as const;
  for (const [name, completedAt] of arrivals) {
    const response = await request.post("/api/task-results/ingest", {
      headers: { "x-knowledge-hub-export-token": token },
      data: {
        schemaVersion: 1, taskId: crypto.randomUUID(), artifactRevision: 1, agent: "claude-code", status: "completed",
        title: `${tag} ${name}`, summary: "Ordering check.", completedAt, verification: { status: "not_run" },
      },
    });
    expect(response.status()).toBe(201);
  }
  const expected = [`${tag} B`, `${tag} C`, `${tag} A`];

  await page.goto(`/w/${ws}/tasks`);
  await expect(page.getByRole("navigation", { name: "Agents", exact: true }).getByRole("link", { name: "Task results", exact: true })).toHaveAttribute("aria-current", "page");
  const rows = page.locator("#kh-workspace-main li a").filter({ hasText: tag });
  await expect(rows).toHaveCount(3);
  expect(await rows.evaluateAll((links) => links.map((link) => link.querySelector("span span")?.textContent))).toEqual(expected);

  await page.goto(`/w/${ws}/agents`);
  const recent = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recent task results" }) }).locator("li a").filter({ hasText: tag });
  await expect(recent).toHaveCount(3);
  expect(await recent.evaluateAll((links) => links.map((link) => link.querySelector("span span")?.textContent))).toEqual(expected);
});
