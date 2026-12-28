import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** A new title is shown wherever the page is named, however soon after typing it the page is left. */
const ROUND_TRIP = { timeout: 15_000 };
const unique = (name: string) => `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function create(page: Page, title: string) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Settled." } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  return { documentId, home: `/w/${workspaceId}/home`, href: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}
const title = (page: Page) => page.getByRole("textbox", { name: "Title", exact: true });
const tree = (page: Page) => page.getByRole("navigation", { name: "Document tree" });
const recent = (page: Page) => page.getByRole("region", { name: "Recent", exact: true });
const editable = (page: Page) => expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
/** Waits for the page's row, too: the sidebar draws only the rows in view, and moves to this one once its tree is there. */
async function open(page: Page, href: string, name: string) {
  await page.goto(href);
  await expect(tree(page).getByRole("link", { name })).toBeVisible(ROUND_TRIP);
  await editable(page);
}
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Holds the page's saves back, so that they end after it was left, and the clearing of its recovery draft after them. */
async function slowSaves(page: Page, documentId: string) {
  await page.route(`**/api/documents/${documentId}`, async (route) => {
    if (route.request().method() === "PATCH") await later(1_500);
    await route.continue();
  });
  await page.route("**/api/workspaces/*/personal", async (route) => {
    if (route.request().method() === "PUT" && (route.request().postDataJSON() as { value: unknown }).value === null) await later(500);
    await route.continue();
  });
}
async function renameAndSave(page: Page, documentId: string, to: string) {
  const saved = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith(documentId));
  await title(page).fill(to);
  expect((await saved).ok()).toBe(true);
}

test("a page renamed and left at once has its new title in the sidebar and in Recent", async ({ page }) => {
  const [was, now] = [unique("Before"), unique("After")];
  const target = await create(page, was);
  await open(page, target.href, was);
  await slowSaves(page, target.documentId);
  await title(page).fill(now);
  await page.getByRole("link", { name: "Home", exact: true }).first().click();
  // Home is there before the save is.
  await expect(recent(page).getByText(was)).toBeVisible(ROUND_TRIP);
  await expect(recent(page).getByText(now)).toBeVisible(ROUND_TRIP);
  await expect(tree(page).getByRole("link", { name: now })).toBeVisible(ROUND_TRIP);
  await expect(page.getByText(was)).toHaveCount(0);
  // It is saved, so it is nobody's draft: Home lists a page with one under Drafts only.
  await expect(page.getByRole("region", { name: "Drafts", exact: true }).getByText(now)).toHaveCount(0);
});

test("so has a page left for another document", async ({ page }) => {
  const [was, now, next] = [unique("Before"), unique("After"), unique("Next")];
  const target = await create(page, was);
  await create(page, next);
  await open(page, target.href, was);
  await slowSaves(page, target.documentId);
  await title(page).fill(now);
  await tree(page).getByRole("link", { name: next }).click();
  await expect(title(page)).toHaveValue(next, ROUND_TRIP);
  await expect(tree(page).getByRole("link", { name: now })).toBeVisible(ROUND_TRIP);
  await expect(title(page)).toHaveValue(next);
});

test("going back to Home shows the title saved since", async ({ page }) => {
  const [was, now] = [unique("Before"), unique("After")];
  const target = await create(page, was);
  await page.goto(target.home);
  await recent(page).getByRole("link", { name: was }).click();
  await editable(page);
  await renameAndSave(page, target.documentId, now);
  await page.goBack();
  await expect(recent(page).getByText(now)).toBeVisible(ROUND_TRIP);
  await expect(recent(page).getByText(was)).toHaveCount(0);
});

test("the sidebar keeps the new title when its source is closed and opened again", async ({ page }) => {
  const [was, now] = [unique("Before"), unique("After")];
  const target = await create(page, was);
  await open(page, target.href, was);
  await renameAndSave(page, target.documentId, now);
  await expect(tree(page).getByRole("link", { name: now })).toBeVisible(ROUND_TRIP);
  const source = tree(page).getByRole("button", { name: "Notes", exact: true });
  await source.click();
  await expect(tree(page).getByRole("link", { name: now })).toHaveCount(0);
  await source.click();
  await expect(tree(page).getByRole("link", { name: now })).toBeVisible();
  await expect(tree(page).getByRole("link", { name: was })).toHaveCount(0);
});
