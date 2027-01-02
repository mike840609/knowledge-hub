import { devices } from "@playwright/test";
import { databaseConfig } from "../../src/infrastructure/database/mariadb/config";
import { createDatabasePool } from "../../src/infrastructure/database/mariadb/pool";
import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";
import { detailedImage } from "../fixtures/detailed-image";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

// Image storage design §3 and §4: what the images take up, and deleting those nobody uses.
const ROUND_TRIP = { timeout: 15_000 };
const assetId = (url: string) => url.split("/").at(-1)!;
const address = (workspaceId: string) => `${mySpacePaths(workspaceId).base}/profile/images`;
/** An unused image has no name to be found by. */
const tile = (page: Page, url: string) =>
  page.getByRole("listitem").filter({ has: page.locator(`img[src$="/images/${assetId(url)}"]`) }).getByRole("checkbox");

let uploads = 0;
async function upload(request: APIRequestContext, baseURL: string, workspaceId: string, width = 800, height = 400) {
  const response = await request.post(`/api/workspaces/${workspaceId}/images`, {
    data: await detailedImage(width, height, { shift: (Date.now() + uploads++) % 90_000 }), headers: { origin: baseURL, "Content-Type": "image/webp" },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()).url as string;
}

/** As if nobody had seen them for forty days. */
async function unusedForLong(urls: string[]) {
  const pool = createDatabasePool(databaseConfig("e2e"));
  try {
    await pool.query("UPDATE knowledge_assets SET last_used_at = NOW(6) - INTERVAL 40 DAY WHERE id IN (?)", [urls.map(assetId)]);
  } finally {
    await pool.end();
  }
}

test("with the keyboard alone, unused images are found, looked at and deleted, and every one in use stays", async ({ page, baseURL }) => {
  const workspaceId = await personalWorkspaceId(page);
  // Large enough to be among the ten documents that use the most.
  const shown = await upload(page.request, baseURL!, workspaceId, 2560, 1600);
  const [older, drafted, first, second] = await Promise.all([1, 2, 3, 4].map(() => upload(page.request, baseURL!, workspaceId)));
  const title = `Uses the most ${Date.now()}`;
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: `![Shown](${shown}) ![Older](${older})` } });
  const note = await created.json() as { documentId: string; sourceId: string; revisionId: string };
  expect((await page.request.patch(`/api/documents/${note.documentId}`, {
    data: { title, markdown: `![Shown](${shown})`, expectedCurrentRevisionId: note.revisionId },
  })).ok()).toBe(true);
  await unusedForLong([shown, older, drafted, first, second]);

  await page.goto(`${mySpacePaths(workspaceId).base}/profile`);
  await page.evaluate(url => localStorage.setItem("kh:some-draft", JSON.stringify({ markdown: `![Drafted](${url})` })), drafted);
  await page.getByRole("link", { name: /Image storage/ }).click();
  await expect(page.getByRole("heading", { name: "Image storage", level: 1 })).toBeVisible(ROUND_TRIP);
  await expect(page).toHaveTitle(/Image storage/);
  const row = page.locator("main").getByRole("link", { name: title });
  await expect(row).toContainText(/1 image · [\d.]+ MB/);
  await expect(row).toHaveAttribute("href", mySpacePaths(workspaceId).document(note));
  await expect(page.getByText("Could be freed")).toBeVisible();

  await page.getByRole("button", { name: "Find unused images" }).focus();
  await page.keyboard.press("Enter");
  await expect(tile(page, first)).toBeVisible(ROUND_TRIP);
  await expect(tile(page, first)).toHaveAccessibleName(/^800 × 400 .* KB$/);
  for (const url of [shown, older, drafted]) await expect(tile(page, url)).toHaveCount(0);
  await expect(page.getByText(/still mentions them: \d+ image/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete images" })).toBeDisabled();
  await expect(page.locator("main img").first()).toHaveJSProperty("naturalWidth", 320);

  // "Select all", then the grid, which is one Tab stop.
  await page.getByRole("button", { name: "Select all" }).focus();
  await page.keyboard.press("Tab");
  const before = await page.getByRole("checkbox").count();
  await page.keyboard.press("Home");
  for (let at = 0; at < before; at++) {
    const source = await page.evaluate(() => document.activeElement!.closest("li")!.querySelector("img")!.getAttribute("src"));
    if ([first, second].some(url => source!.endsWith(assetId(url)))) await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
  }
  for (const url of [first, second]) await expect(tile(page, url)).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Delete 2 images" })).toBeFocused();
  await page.keyboard.press("Enter");
  const question = page.getByRole("alertdialog", { name: "Delete 2 images?" });
  await expect(question).toContainText("cannot be undone");
  // Enter by reflex means no.
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question).toBeHidden();
  await expect(tile(page, first)).toBeChecked();

  await page.keyboard.press("Enter");
  await question.getByRole("button", { name: "Delete 2 images" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText(/Deleted 2 images, [\d.]+ [KM]B freed/, ROUND_TRIP);
  await expect(page.getByRole("checkbox")).toHaveCount(before - 2);
  for (const url of [first, second]) expect((await page.request.get(url)).status()).toBe(404);
  for (const url of [shown, older, drafted]) expect((await page.request.get(url)).status()).toBe(200);
});

test("an image that is put into a note while the page is open stays", async ({ page, baseURL }) => {
  const workspaceId = await personalWorkspaceId(page);
  const url = await upload(page.request, baseURL!, workspaceId);
  await unusedForLong([url]);
  await page.goto(address(workspaceId));
  await page.getByRole("button", { name: "Find unused images" }).click();
  await tile(page, url).check(ROUND_TRIP);
  expect((await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Uses it again ${Date.now()}`, markdown: `![Again](${url})` } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Delete 1 image" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete 1 image" }).click();
  await expect(page.getByRole("status")).toContainText("1 image stayed", ROUND_TRIP);
  await expect(tile(page, url)).toHaveCount(0);
  expect((await page.request.get(url)).status()).toBe(200);
});

test.describe("on a phone", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  test("the page fits the screen, and the button to delete stays in reach", async ({ page, baseURL }) => {
    const workspaceId = await personalWorkspaceId(page);
    const urls = [];
    for (let n = 0; n < 12; n++) urls.push(await upload(page.request, baseURL!, workspaceId));
    await unusedForLong(urls);
    await page.goto(address(workspaceId));
    await page.getByRole("button", { name: "Find unused images" }).tap();
    await tile(page, urls[0]).scrollIntoViewIfNeeded(ROUND_TRIP);
    // Anywhere on an image chooses it.
    await page.locator(`img[src$="${assetId(urls[0])}"]`).tap();
    await expect(page.getByRole("button", { name: "Delete 1 image" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Delete 1 image" }).tap();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete 1 image" }).tap();
    await expect(tile(page, urls[0])).toHaveCount(0, ROUND_TRIP);
    await expect(tile(page, urls[1])).toHaveCount(1);
    expect((await page.request.get(urls[0])).status()).toBe(404);
  });
});
