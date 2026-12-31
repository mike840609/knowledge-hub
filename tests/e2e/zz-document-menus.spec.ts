import { expect, test, type Locator, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { expectBrowserMenu } from "./fixtures/context-menu";

async function pair(page: Page) {
  const workspaceId = await personalWorkspaceId(page);
  const paths = mySpacePaths(workspaceId);
  const create = async (title: string, markdown: string) => {
    const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
    expect(response.ok()).toBe(true);
    const doc = await response.json();
    return { title, href: paths.document(doc), id: doc.documentId as string };
  };
  const key = "Atlas" + Date.now().toString(36);
  const plan = await create(`${key} plan`, "Quarterly targets");
  const note = await create(`${key} note`, `See [[${plan.title}]] for details.\n`);
  return { paths, plan, note, key };
}

async function expectReadingActions(page: Page, favorite = false) {
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    "Open in side peek", "Open in new tab", "Copy private link",
    favorite ? "Remove from favorites" : "Add to favorites",
  ]);
}

async function copyFrom(row: Locator, href: string) {
  const page = row.page();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await row.click({ button: "right" });
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Copy private link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(href, page.url()).href);
}

test("search menus share actions, favorite the target, and keep the original search in place", async ({ page }) => {
  const { paths, plan, note, key } = await pair(page);
  await page.goto(`${paths.base}/search?q=${key}`);
  const url = page.url();
  const main = page.locator("main");
  const result = main.locator("[data-search-result]").filter({ hasText: note.title });
  await copyFrom(result, note.href);
  await result.press("Shift+F10");
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await expect(result).toBeFocused();
  const actions = main.getByRole("button", { name: "Actions for " + note.title, exact: true });
  await actions.click();
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Add to favorites" }).click();
  await result.click({ button: "right" });
  await expectReadingActions(page, true);
  await page.keyboard.press("Escape");
  const other = main.locator("[data-search-result]").filter({ hasText: plan.title }).filter({ hasNotText: note.title });
  await other.click({ button: "right" });
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  await expect(page.getByTestId("side-peek")).toContainText("Quarterly targets", { timeout: 15_000 });
  await expect(page).toHaveURL(url);
  await page.getByRole("button", { name: "Close preview" }).click();
  // Crossing the breakpoint can unmount a closing pane before its animation ends.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog", { name: plan.title })).toHaveCount(0);
  await expect(actions).toBeVisible();
  await actions.click();
  await expectReadingActions(page, true);
});

test("archived search hits retain the scoped address without offering preview", async ({ page }) => {
  const { paths, note, key } = await pair(page);
  expect((await page.request.post(`/api/documents/${note.id}/archive`)).ok()).toBe(true);
  await page.goto(`${paths.base}/search?q=${key}&archived=1`);
  const hit = page.locator("main [data-search-result]").filter({ hasText: note.title });
  await expect(hit).toHaveAttribute("href", /includeArchived=true/);
  await hit.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await expect(menu.getByText("Open in side peek")).toHaveCount(0);
  const opened = page.waitForEvent("popup");
  await menu.getByRole("menuitem", { name: "Open in new tab" }).click();
  const tab = await opened;
  await expect(tab).toHaveURL((await hit.getAttribute("href"))!);
  await tab.close();
});

test("backlinks and inspector links point at the linked document, leaving article text native", async ({ page }) => {
  const { note, plan } = await pair(page);
  await page.goto(plan.href);
  const main = page.locator("main");
  const editor = main.locator('.ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await expectBrowserMenu(editor.locator("p").first());
  await copyFrom(main.locator("[data-backlinks] a").filter({ hasText: note.title }), note.href);
  await page.getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("tab", { name: "Links" }).click();
  await copyFrom(page.locator('[data-links-section="backlinks"] a').filter({ hasText: note.title }), note.href);
  await page.goto(note.href);
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await expectBrowserMenu(editor.locator("a").filter({ hasText: plan.title }));
  if (!await page.getByRole("tab", { name: "Links" }).isVisible()) await page.getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("tab", { name: "Links" }).click();
  await copyFrom(page.locator('[data-links-section="outgoing"] a').filter({ hasText: plan.title }), plan.href);
});

test("Insights article rows have document actions", async ({ page }) => {
  const { paths, note } = await pair(page);
  await page.goto(paths.base + "/profile/articles");
  await copyFrom(page.locator("main li a").filter({ hasText: note.title }), note.href);
});

test("graph nodes and list rows act on the same document and retain ordinary navigation", async ({ page }) => {
  const { paths, note } = await pair(page);
  const main = page.locator("main");
  await page.goto(paths.base + "/graph");
  const link = main.locator(`svg a[data-node-id="${note.id}"]`);
  const dot = link.locator("[data-dot]");
  await copyFrom(dot, note.href);
  await link.press("Shift+F10");
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
  await main.getByRole("button", { name: "Actions for " + note.title, exact: true }).click();
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await main.getByRole("link", { name: "List", exact: true }).click();
  const row = main.getByRole("row").filter({ hasText: note.title });
  await copyFrom(row.getByRole("link"), note.href);
  await row.getByRole("button", { name: "Actions for " + note.title, exact: true }).click();
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await row.getByRole("link").click();
  await expect(page).toHaveURL(note.href);
});
