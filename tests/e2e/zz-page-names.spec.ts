import { mySpacePaths } from "./fixtures/my-space";
import { test, expect } from "./fixtures/test";
import { stageReadingFolder } from "./fixtures/folder-reading";

/** Frontend design language, "A page's header is one line": the tab, the workspace's name and the one main region. */
test.describe.configure({ timeout: 120_000 });

const mySpace = async (request: import("@playwright/test").APIRequestContext) => {
  const nav = await (await request.get("/api/workspaces")).json();
  return nav.items.find((item: { type: string }) => item.type === "PERSONAL").id as string;
};

test("each page names its tab, sits in one main region, and its workspace name leads Home", async ({ page, request }) => {
  const ws = await mySpace(request);
  const { base, home } = mySpacePaths(ws);
  const pages: [string, string][] = [
    ["home", "Home"], ["inbox", "Inbox"], ["search", "Search"], ["graph", "Graph"], ["sources", "Sources"], ["shares", "Shares"],
    ["agents", "Agents"], ["tasks", "Task results"], ["updates", "Updates"], ["profile", "Insights"],
  ];
  for (const [route, name] of pages) {
    const address = route === "home" ? home : `${base}/${route}`;
    await page.goto(address);
    await expect(page, route).toHaveURL(address);
    await expect(page, route).toHaveTitle(`${name} · Knowledge Hub`);
    await expect(page.getByRole("main"), route).toHaveCount(1);
    const crumb = page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "My Space" });
    await expect(crumb, route).toHaveAttribute("href", home);
  }
  await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "My Space" }).click();
  await expect(page).toHaveURL(home);
  await expect(page).toHaveTitle("Home · Knowledge Hub");
});

test("a page named by its content names the tab, and gives it back on the way out", async ({ page, request }) => {
  const ws = await mySpace(request);
  const { base } = mySpacePaths(ws);
  const sourceName = `Named folder ${Date.now()}`;
  const staged = await stageReadingFolder(request, { workspaceId: ws, sourceName, fixture: "reading-flow-v1" });
  const applied = await request.post(`/api/source-imports/${staged}/apply`, { data: {} });
  expect(applied.ok()).toBe(true);
  const { sourceId } = await applied.json();

  await page.goto(`${base}/sources/${sourceId}`);
  await expect(page).toHaveTitle(`${sourceName} · Knowledge Hub`);
  await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "Sources" }).click();
  await expect(page).toHaveTitle("Sources · Knowledge Hub");
  // Opened from another page of the app, whose own title is still arriving.
  await page.locator(`a[data-list-row][href="${base}/sources/${sourceId}"]`).click();
  await expect(page).toHaveTitle(`${sourceName} · Knowledge Hub`);

  // A synced document is read-only: the editor, which named the tab before, is not there to do it.
  await page.goto(`${base}/knowledge/${sourceId}`);
  await expect(page).toHaveURL(base ? new RegExp(`${base}/knowledge/${sourceId}/`) : /\/d\/[A-Za-z0-9_-]{22}$/);
  const title = await page.locator("main h1").first().innerText();
  await expect(page).toHaveTitle(`${title} · Knowledge Hub`);
  await page.waitForTimeout(1500);
  await expect(page).toHaveTitle(`${title} · Knowledge Hub`);

  // An unknown list is not found, and its tab still has a name.
  await page.goto(`${base}/profile/articles?filter=nonsense`);
  await expect(page).toHaveTitle("Insights · Knowledge Hub");
});

test("a source row's actions share one line", async ({ page, request }) => {
  const ws = await mySpace(request);
  const staged = await stageReadingFolder(request, { workspaceId: ws, sourceName: "Aligned folder", fixture: "reading-flow-v1" });
  expect((await request.post(`/api/source-imports/${staged}/apply`, { data: {} })).ok()).toBe(true);
  const { base } = mySpacePaths(ws);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/sources`);
  const share = page.getByRole("button", { name: "Share source Aligned folder" }).first();
  const more = page.getByRole("button", { name: "Source actions: Aligned folder" }).first();
  await expect(share).toBeVisible();
  const middle = async (target: typeof share) => { const box = (await target.boundingBox())!; return box.y + box.height / 2; };
  expect(await middle(share)).toBeCloseTo(await middle(more), 0);
});

test("a document called Home leaves Home its title", async ({ page, request }) => {
  const ws = await mySpace(request);
  const { home } = mySpacePaths(ws);
  const created = await request.post(`/api/workspaces/${ws}/documents`, { data: { title: "Home", markdown: "Start.\n" } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = await created.json();
  await page.goto(`/w/${ws}/knowledge/${sourceId}/${documentId}`);
  await expect(page).toHaveTitle("Home · Knowledge Hub");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page).toHaveTitle("Home · Knowledge Hub");
});
