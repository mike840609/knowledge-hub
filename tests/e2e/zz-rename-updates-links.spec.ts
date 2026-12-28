import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** Renaming a page updates the links to it (2026-12-27-rename-updates-links-design.md). */
const ROUND_TRIP = { timeout: 15_000 };
const unique = (name: string) => `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function create(page: Page, title: string, markdown = "") {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  return { documentId, href: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}
const body = (page: Page) => page.getByRole("textbox", { name: "Content", exact: true });
const title = (page: Page) => page.getByRole("textbox", { name: "Title", exact: true });
const saved = (page: Page) => expect(page.locator("main [data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
const box = (page: Page) => page.getByRole("region", { name: "Links to the previous title" });
const markdownOf = async (page: Page, documentId: string) =>
  ((await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json()) as { markdown: string }).markdown.trim();
async function open(page: Page, href: string) {
  await page.goto(href);
  await expect(body(page)).toBeEditable(ROUND_TRIP);
}

test("a rename offers to update the links, and they open the page again", async ({ page }) => {
  const [was, now] = [unique("Old plan"), unique("New plan")];
  const target = await create(page, was, `## Steps\n\nBack to [[${was}#Steps]].`);
  const linking = await create(page, unique("Linking"), `See [[${was}]] and [[${was}|the plan]].`);
  const locked = await create(page, unique("Locked"), `[[${was}]]`);
  expect((await page.request.put(`/api/documents/${locked.documentId}/lock`, { data: { locked: true } })).ok()).toBe(true);

  await open(page, target.href);
  await title(page).fill(now);
  await expect(box(page)).toContainText(`3 documents link to “${was}”. Update them to “${now}”?`, ROUND_TRIP);
  await expect(box(page)).toContainText("2 can be updated. 1 can't: it is locked.");
  await box(page).getByText("Review documents").click();
  await expect(box(page).getByRole("listitem")).toHaveCount(3);
  await expect(box(page).getByRole("listitem").filter({ hasText: "This document" })).toHaveCount(1);
  // Coming back to the tab refreshes the page, which then has the new title from the server too.
  await saved(page);
  const refreshed = page.waitForResponse((response) => response.url().includes("_rsc") && response.url().includes(target.documentId));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await refreshed;
  await expect(box(page)).toBeVisible();

  await box(page).getByRole("button", { name: "Update links in 2 documents" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Updated links in 2 documents." })).toBeVisible(ROUND_TRIP);
  await expect(box(page)).toHaveCount(0);
  // The page's own link is changed under the open editor.
  await expect(body(page)).toContainText(now, ROUND_TRIP);
  expect(await markdownOf(page, target.documentId)).toBe(`## Steps\n\nBack to [[${now}#Steps]].`);
  expect(await markdownOf(page, linking.documentId)).toBe(`See [[${now}]] and [[${now}|the plan]].`);
  expect(await markdownOf(page, locked.documentId)).toBe(`[[${was}]]`);

  await open(page, linking.href);
  // Seen by what the new tab asks for: now and then Playwright never lists a tab opened with `noopener`, though it has loaded.
  const opened = page.context().waitForEvent("request", { predicate: (request) => request.isNavigationRequest() && request.url().endsWith(target.href), ...ROUND_TRIP });
  await body(page).getByText("the plan", { exact: true }).click({ modifiers: ["ControlOrMeta"] });
  expect((await (await opened).response())?.status()).toBe(200);
  await expect(page).toHaveURL(linking.href);
});

test("a rename left unanswered is offered on the next page", async ({ page }) => {
  const [was, now] = [unique("Before"), unique("After")];
  const target = await create(page, was, "Settled.");
  const linking = await create(page, unique("Linking"), `See [[${was}]].`);
  await open(page, target.href);
  await title(page).fill(now);
  // At once: the last words of the title go with the reader.
  await page.getByRole("link", { name: "Home", exact: true }).first().click();
  const toast = page.getByRole("status").filter({ hasText: `1 document still links to “${was}”.` });
  await expect(toast).toBeVisible(ROUND_TRIP);
  await toast.getByRole("button", { name: "Update links" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Updated links in 1 document." })).toBeVisible(ROUND_TRIP);
  expect(await markdownOf(page, linking.documentId)).toBe(`See [[${now}]].`);
});

test("restoring a version with another title offers the same", async ({ page }) => {
  const [first, second] = [unique("First"), unique("Second")];
  const target = await create(page, first, "Settled.");
  const { revisionId } = (await (await page.request.get(`/api/documents/${target.documentId}/peek?brief`)).json()) as { revisionId: string };
  expect((await page.request.patch(`/api/documents/${target.documentId}`, { data: { title: second, markdown: "Settled.", expectedCurrentRevisionId: revisionId } })).ok()).toBe(true);
  const linking = await create(page, unique("Linking"), `See [[${second}]].`);
  await page.goto(`${target.href}?revision=1`);
  await page.getByRole("button", { name: "Restore revision 1" }).click();
  const toast = page.getByRole("status").filter({ hasText: `1 document still links to “${second}”.` });
  await expect(toast).toBeVisible(ROUND_TRIP);
  await expect(title(page)).toHaveValue(first, ROUND_TRIP);
  await toast.getByRole("button", { name: "Update links" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Updated links in 1 document." })).toBeVisible(ROUND_TRIP);
  expect(await markdownOf(page, linking.documentId)).toBe(`See [[${first}]].`);
});

test("a linking page being written in another tab keeps its words and gets the new link", async ({ page, context }) => {
  const [was, now] = [unique("Shared old"), unique("Shared new")];
  const target = await create(page, was, "Settled.");
  const linking = await create(page, unique("Written"), `See [[${was}]].\n\nLast line.`);
  const writing = await context.newPage();
  await open(writing, linking.href);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await writing.route(`**/api/documents/${linking.documentId}`, async (route) => { await held; await route.continue(); });
  await body(writing).getByText("Last line.").click();
  await writing.keyboard.press("End");
  await writing.keyboard.type(" More words.");

  await open(page, target.href);
  await title(page).fill(now);
  await box(page).getByRole("button", { name: "Update links in 1 document" }).click(ROUND_TRIP);
  await expect(page.getByRole("status").filter({ hasText: "Updated links in 1 document." })).toBeVisible(ROUND_TRIP);

  release();
  await expect.poll(() => markdownOf(page, linking.documentId), ROUND_TRIP).toBe(`See [[${now}]].\n\nLast line. More words.`);
  await expect(body(writing)).toContainText(now);
});
