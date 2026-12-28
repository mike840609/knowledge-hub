import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

/** 2026-12-28-ui-review-third-round-design.md. */
const NOWHERE = "00000000-0000-7000-8000-000000000000";

test("an unknown source is a real 404 that leads somewhere", async ({ page }) => {
  const ws = await personalWorkspaceId(page);
  for (const path of [`/knowledge/${NOWHERE}`, `/sources/${NOWHERE}`, `/sources/${NOWHERE}/update`]) {
    const response = await page.goto(`/w/${ws}${path}`);
    expect(response?.status(), path).toBe(404);
    const main = page.locator("#kh-workspace-main");
    await expect(main.getByRole("heading", { name: "Not found or no access" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Go to Home" })).toBeVisible();
    await main.getByRole("link", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/search$/);
  }
});

test("offline, the editor says one thing and offers the text", async ({ page, context }) => {
  const ws = await personalWorkspaceId(page);
  const { sourceId, documentId } = await (await page.request.post(`/api/workspaces/${ws}/documents`, { data: { title: "Offline note", markdown: "Initial" } })).json();
  await page.goto(`/w/${ws}/knowledge/${sourceId}/${documentId}`);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable();
  await context.setOffline(true);
  try {
    await editor.locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" and more");
    await expect(page.getByRole("button", { name: "Download my changes" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("You're offline. Your text is kept here and will save when you reconnect.")).toBeVisible();
    await expect(page.getByText(/try again|Trying again/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
  await expect(page.locator('[data-autosave-status="saved"]')).toBeAttached({ timeout: 15000 });
  await expect(page.getByRole("button", { name: "Download my changes" })).toHaveCount(0);
});
