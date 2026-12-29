import { expect, test } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

test("bookmarked sections show their current tab without a sideways swipe", async ({ page }) => {
  const { base } = mySpacePaths(await personalWorkspaceId(page));
  for (const [path, group, label] of [
    ["/shares?tab=discussions", "Shares sections", "Discussions"],
    ["/agent-context", "Agents", "Copy for Agent"],
    ["/inbox?kind=mention", "Inbox relationships", "Mentions"],
  ]) {
    await page.goto(base + path);
    const tabs = page.locator(".kh-tab-list").and(page.getByLabel(group, { exact: true }));
    const active = tabs.locator('[aria-current="page"], [aria-pressed="true"]');
    await expect(active).toContainText(label);
    await expect(active).toBeInViewport({ ratio: 1 });
    await expect.poll(() => tabs.evaluate(row => row.scrollWidth <= row.clientWidth)).toBe(true);
  }
  const relationships = page.getByRole("group", { name: "Inbox relationships" });
  await relationships.getByRole("button", { name: "Following" }).click();
  await expect(page).toHaveURL(/kind=follow/);
  await page.reload();
  await expect(relationships.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
});

test("a short window keeps the saved search name and actions within reach", async ({ page }) => {
  const { base } = mySpacePaths(await personalWorkspaceId(page));
  const searches = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), name: `Weekly ${i}`,
    filters: { q: "notes", scope: "workspace", source: "", path: "", from: "", to: "", offset: "0", sort: "relevance", archived: false },
  }));
  let attempts = 0;
  await page.route("**/saved-searches", route => {
    attempts++;
    return attempts === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ json: { version: 1, searches } });
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(base + "/search?q=notes");
  await expect(page.locator("form[data-live-search-ready]")).toBeVisible();
  expect(attempts).toBe(0);
  await page.getByRole("button", { name: "Saved searches" }).click();
  const menu = page.getByRole("dialog", { name: "Saved searches" });
  await menu.getByRole("button", { name: "Retry" }).click();
  const rename = menu.getByRole("button", { name: "Rename Weekly 0" });
  await rename.click();
  await expect(menu.getByRole("textbox")).toBeFocused();
  await expect(menu.getByRole("button", { name: "Rename search" })).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("Notes");
  await expect(menu.getByRole("textbox")).toHaveValue("Notes");
  await menu.getByRole("button", { name: "Cancel" }).click();
  await expect(rename).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

test("returning to page one preserves the search and the chosen display", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const { base } = mySpacePaths(workspace);
  const title = `Notebook ${Date.now()}`;
  const saved = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title, markdown: "Review notes" } });
  expect(saved.ok()).toBe(true);
  await page.goto(`${base}/search?q=${encodeURIComponent(title)}&sort=newest&archived=1&page=3`);
  await page.getByRole("link", { name: "Go to first page" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === title && url.searchParams.get("archived") === "1"
    && url.searchParams.get("sort") === "newest" && !url.searchParams.has("page"));
  await expect(page.getByRole("list", { name: "Search results" }).getByText(title)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Search pages" })).toHaveCount(0);
});

test("Copy for Agent can reach the selection even after filtering out a chosen note", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const { base } = mySpacePaths(workspace);
  const title = `Brief ${Date.now()}`;
  const saved = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title, markdown: "Summary" } });
  expect(saved.ok()).toBe(true);
  await page.goto(base + "/agent-context");
  const find = page.getByLabel("Find documents");
  await find.fill(title);
  await expect(page.getByRole("status").filter({ hasText: /1 matching document$/ })).toBeVisible();
  await page.getByRole("checkbox", { name: `Select ${title}` }).check();
  await find.fill("No title like this one");
  await page.getByRole("button", { name: "View selected (1)" }).click();
  const heading = page.getByRole("heading", { name: /Selected documents/ });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page.getByText("Outside current results")).toBeVisible();
  await page.getByRole("button", { name: "Prepare context" }).click();
  await expect(page.getByLabel("Markdown preview")).toHaveValue(/Summary/);
});
