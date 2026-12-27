import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** A save that stops offers the way out (2026-12-27-operation-gaps-design.md, part 2). */
const ROUND_TRIP = { timeout: 15_000 };

async function openNote(page: Page) {
  const workspaceId = await mySpace(page);
  const title = `Stopped ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Settled wording." } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  const href = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  await page.goto(href);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable(ROUND_TRIP);
  return { title, documentId, href, editor, main: page.locator("main") };
}
async function type(page: Page, words: string) {
  await page.getByRole("textbox", { name: "Content", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(words);
}
const saved = async (page: Page, documentId: string) =>
  ((await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json()) as { markdown: string }).markdown;

test("an expired sign-in keeps the text, offers sign-in in a new tab, and saves on coming back", async ({ page }) => {
  const { documentId, editor, main } = await openNote(page);
  // What the middleware answers without a session.
  let signedIn = false;
  await page.route("**/api/**", async (route) => {
    if (signedIn) return route.continue();
    await route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "Sign in required." } } });
  });
  await type(page, " LASTWORDS");
  const alert = main.getByRole("alert");
  await expect(alert).toHaveText("Your sign-in has expired. Sign in again in a new tab, then come back here and try again.", ROUND_TRIP);
  await expect(alert.getByRole("link", { name: "Sign in again" })).toHaveAttribute("target", "_blank");
  await expect(main.getByRole("button", { name: "Load latest version" })).toHaveCount(0);
  await expect(editor).toBeEditable();
  await type(page, " ANDMORE");

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").last().fill("settled");
  await expect(page.getByRole("dialog").getByRole("link", { name: "Sign in again" })).toBeVisible(ROUND_TRIP);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  signedIn = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alert).toHaveCount(0, ROUND_TRIP);
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  expect((await saved(page, documentId)).trim()).toBe("Settled wording. LASTWORDS ANDMORE");
});

test("a page archived elsewhere is restored and saved in one press", async ({ page }) => {
  const { documentId, title, editor, main } = await openNote(page);
  expect((await page.request.post(`/api/documents/${documentId}/archive`)).ok()).toBe(true);
  await type(page, " LASTWORDS");
  await expect(main.getByRole("alert")).toHaveText("This page was archived while you were editing.", ROUND_TRIP);
  await expect(editor).toHaveAttribute("contenteditable", "false");
  await main.getByRole("button", { name: "Restore and save" }).click();
  await expect(main.getByRole("alert")).toHaveCount(0, ROUND_TRIP);
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await expect(editor).toBeEditable(ROUND_TRIP);
  expect((await saved(page, documentId)).trim()).toBe("Settled wording. LASTWORDS");
  await expect(page.getByRole("treeitem", { name: title })).toBeVisible(ROUND_TRIP);
});

test("a page archived elsewhere opens where archived pages are shown, and is no 404", async ({ page }) => {
  const { documentId, title, href, main } = await openNote(page);
  expect((await page.request.post(`/api/documents/${documentId}/archive`)).ok()).toBe(true);
  await type(page, " LASTWORDS");
  await main.getByRole("button", { name: "Open archived page" }).click(ROUND_TRIP);
  await page.getByRole("button", { name: "Discard and load latest" }).click();
  await expect(page).toHaveURL(`${href}?includeArchived=true`, ROUND_TRIP);
  await expect(page.getByRole("heading", { name: title })).toBeVisible(ROUND_TRIP);
  await expect(main).not.toContainText("LASTWORDS");
});

test("a page locked elsewhere is unlocked and saved in one press", async ({ page }) => {
  const { documentId, editor, main } = await openNote(page);
  expect((await page.request.put(`/api/documents/${documentId}/lock`, { data: { locked: true } })).ok()).toBe(true);
  await type(page, " LASTWORDS");
  await main.getByRole("button", { name: "Unlock and save" }).click(ROUND_TRIP);
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await expect(editor).toBeEditable(ROUND_TRIP);
  expect((await saved(page, documentId)).trim()).toBe("Settled wording. LASTWORDS");
});
