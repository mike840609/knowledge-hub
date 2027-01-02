import { test, expect } from "./fixtures/test";
import { mkdir } from "node:fs/promises";
import { stageReadingFolder } from "./fixtures/folder-reading";
import { comparisonDir } from "./fixtures/ui-comparisons";

import { phase3Origin } from "./fixtures/phase3-identities";

// First-use assertions require a personal library independent of the seeded account.
test.use({ baseURL: phase3Origin("onboarding") });

const screens = [["desktop", { width: 1280, height: 720 }], ["mobile", { width: 390, height: 844 }]] as const;

test("onboarding follows real actions and persists progress across browser sessions", async ({ page, request, browser }) => {
  const nav = await (await request.get("/api/workspaces")).json();
  const ws = nav.items.find((item: { type: string }) => item.type === "PERSONAL").id;
  const endpoint = `/api/workspaces/${ws}/onboarding`;
  const initial = await (await request.get(endpoint)).json();
  expect((await request.put(endpoint, { data: { value: { schemaVersion: 1, dismissed: false }, version: initial.version } })).ok()).toBe(true);
  const output = comparisonDir("onboarding-progress");
  await mkdir(output, { recursive: true });
  const home = async () => { await page.goto(`/w/${ws}/home`); };
  const guide = page.locator("#kh-workspace-main").getByRole("region", { name: "Get started", exact: true });
  await home();
  await expect(guide.getByText("0 of 4 steps complete", { exact: false })).toBeVisible();
  const checklist = guide.locator("summary");
  await expect(guide.getByRole("list")).toBeHidden();
  for (const [name, viewport] of screens) {
    await page.setViewportSize(viewport);
    for (const label of ["Create document", "Import a folder", "Try a sample wiki"]) {
      await expect(guide.getByRole("link", { name: label, exact: true })).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: `${output}/before-import-${name}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await guide.getByRole("link", { name: "Try a sample wiki" }).click();
  await expect(page).toHaveURL(/\/sources\/import#sample-wiki$/);
  const sample = page.getByRole("group", { name: "Try with a sample wiki" });
  await expect(sample.getByRole("button", { name: "English" })).toBeInViewport({ ratio: 1 });
  await expect(sample.getByRole("button", { name: "繁體中文" })).toBeInViewport({ ratio: 1 });
  const snapshot = await stageReadingFolder(request, { workspaceId: ws, sourceName: "Tutorial progress folder", fixture: "reading-flow-v1" });
  await home();
  await expect(guide.getByText("0 of 4 steps complete", { exact: false })).toBeVisible(); // Preview is not an import.
  const applied = await (await request.post(`/api/source-imports/${snapshot}/apply`, { data: {} })).json();
  expect(applied.kind).toBe("APPLIED");
  await home();
  await expect(guide.getByText("1 of 4 steps complete", { exact: false })).toBeVisible();
  await expect(guide.getByRole("link", { name: "Read your first document" })).toBeVisible();
  await expect(guide.getByRole("link", { name: "Prepare AI context" })).toBeHidden();
  await checklist.press("Enter");
  await guide.getByRole("link", { name: "Prepare AI context" }).click();
  await expect(page).toHaveURL(/\/agent-context$/);
  await page.goto(`/w/${ws}/search?scope=workspace`);
  await home();
  await expect(guide.getByText("1 of 4 steps complete", { exact: false })).toBeVisible();
  expect((await request.post(`/api/workspaces/${ws}/agent-context`, { data: { documentIds: [] } })).status()).toBe(400);
  const readResponse = page.waitForResponse(response => response.url().includes(`/api/workspaces/${ws}/documents/`) && response.url().endsWith("/read") && response.status() === 204);
  await guide.getByRole("link", { name: "Read your first document" }).click();
  await readResponse;
  // A saved edit is recent independently of this device's reading history.
  expect((await request.post(`/api/workspaces/${ws}/documents`, {
    data: { title: "Planning notes", markdown: "Decisions for the next release." },
  })).ok()).toBe(true);
  expect((await request.put(`/api/workspaces/${ws}/personal`, {
    data: { key: "draft:new", value: { title: "Release checklist", markdown: "Review the plan.", baseRevisionId: null }, version: 0 },
  })).ok()).toBe(true);
  await home();
  await expect(guide.getByText("2 of 4 steps complete", { exact: false })).toBeVisible();
  await expect(guide.getByRole("link", { name: "Search My Space" })).toBeVisible();
  for (const [name, viewport] of screens) {
    await page.setViewportSize(viewport);
    for (const [section, title] of [["Drafts", "Release checklist"], ["Recent", "Planning notes"]]) {
      const list = page.getByRole("main").getByRole("region", { name: section, exact: true });
      await expect(list.getByRole("link", { name: new RegExp(title) })).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: `${output}/in-progress-${name}.png` });
  }
  await page.goto(`/w/${ws}/search?scope=workspace&q=Team`);
  await home();
  await expect(guide.getByText("3 of 4 steps complete", { exact: false })).toBeVisible();
  await guide.getByRole("link", { name: "Prepare AI context" }).click();
  await page.getByLabel("Find documents").fill("Tutorial progress folder");
  await page.getByRole("checkbox", { name: /^Select / }).first().check();
  await page.getByRole("button", { name: "Prepare context", exact: true }).click();
  await expect(page.getByLabel("Markdown preview")).toBeVisible();
  await home();
  await expect(guide.getByText("4 of 4 steps complete", { exact: false })).toBeVisible();
  await expect(guide.getByRole("list")).toBeHidden();
  await expect(guide.getByRole("link")).toHaveCount(0);
  for (const [name, viewport] of screens) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: `${output}/completed-${name}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "Home actions" }).click();
  await page.getByRole("menuitem", { name: "Show getting started guide" }).click();
  await expect(guide.getByRole("listitem")).toHaveCount(4);
  await checklist.press("Space");
  await expect(guide.getByRole("list")).toBeHidden();
  expect((await (await request.get(endpoint)).json()).value.dismissed).toBe(false);

  const other = await browser.newContext();
  const resumed = await other.newPage();
  await resumed.goto(`${new URL(page.url()).origin}/w/${ws}/home`);
  await expect(resumed.getByText("4 of 4 steps complete", { exact: false })).toBeVisible();
  await other.close();
});

test("a long Drafts list keeps Recent visible and every draft reachable", async ({ page, request }) => {
  const nav = await (await request.get("/api/workspaces")).json();
  const ws = nav.items.find((item: { type: string }) => item.type === "PERSONAL").id;
  const documents = `/api/workspaces/${ws}/documents`;
  for (let index = 1; index <= 8; index++) {
    const title = `Field notes ${index}`;
    const response = await request.post(documents, { data: { title, markdown: "Original notes." } });
    expect(response.ok()).toBe(true);
    const doc = await response.json();
    const saved = await request.put(`/api/workspaces/${ws}/personal`, {
      data: { key: `draft:${doc.documentId}`, value: { title, markdown: "New observations.", baseRevisionId: doc.revisionId }, version: 0 },
    });
    expect(saved.ok()).toBe(true);
  }
  expect((await request.post(documents, { data: { title: "Observation log", markdown: "Today’s findings." } })).ok()).toBe(true);
  await page.goto(`/w/${ws}/home`);
  const main = page.getByRole("main");
  const drafts = main.getByRole("region", { name: "Drafts", exact: true }).getByRole("link");
  const recent = main.getByRole("region", { name: "Recent", exact: true }).getByRole("link", { name: /Observation log/ });
  for (const [, viewport] of screens) {
    await page.setViewportSize(viewport);
    await expect(drafts.first()).toBeInViewport({ ratio: 1 });
    await expect(recent).toBeInViewport({ ratio: 1 });
    await drafts.first().press("End");
    await expect(drafts.last()).toBeFocused();
    await expect(drafts.last()).toBeInViewport({ ratio: 1 });
    await drafts.last().press("Home");
    await expect(drafts.first()).toBeFocused();
  }
});
