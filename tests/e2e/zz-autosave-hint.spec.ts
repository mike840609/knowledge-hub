import { test, expect } from "./fixtures/test";

const wait = { timeout: 30_000 };

test("hovering the save dot says what it means", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/w\/[^/]+\//, wait);
  const navigation = await (await page.request.get("/api/workspaces")).json();
  const workspaceId = navigation.items[0].id;
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: "Save dot hint", markdown: "Body" } });
  expect(created.ok()).toBe(true);
  const doc = await created.json();
  await page.goto(`/w/${workspaceId}/knowledge/${doc.sourceId}/${doc.documentId}`);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(wait);
  const status = page.locator("[data-autosave-status]");
  await expect(status).toHaveAttribute("data-autosave-status", "saved", wait);
  await page.locator("[data-autosave-dot]").hover();
  await expect(page.getByText("Changes are saved automatically as you type.")).toBeVisible(wait);
});
