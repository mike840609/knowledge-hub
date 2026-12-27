import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

test("same-note presence ends on tab close and offline edits sync on reconnect", async ({ page, context }) => {
  const workspace = await personalWorkspaceId(page);
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, {
    data: { title: "Editing notice", markdown: "Initial" },
  });
  expect(response.ok()).toBeTruthy();
  const { sourceId, documentId } = await response.json();
  const url = `/w/${workspace}/knowledge/${sourceId}/${documentId}`;
  await page.goto(url);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable();
  const warning = "This document is open in another tab.";
  await expect(page.getByText(warning)).toHaveCount(0);
  const peer = await context.newPage();
  await peer.goto(url);
  await expect(page.getByText(warning)).toBeVisible();
  await expect(peer.getByText(warning)).toBeVisible();
  await peer.close();
  await expect(page.getByText(warning)).toHaveCount(0);
  await context.setOffline(true);
  try {
    await expect(page.getByText("You're offline.")).toBeVisible();
    await editor.locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" addition");
    await expect(page.locator('[data-autosave-status="error"]')).toBeAttached();
  } finally {
    await context.setOffline(false);
  }
  await expect(page.getByText("You're offline.")).toHaveCount(0);
  await expect(page.locator('[data-autosave-status="saved"]')).toBeAttached();
  await page.reload();
  await expect(editor).toHaveText("Initial addition");
});
