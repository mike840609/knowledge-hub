import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { openPalette } from "./fixtures/palette";

test("a search lands on its passage and a reload resumes reading", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const term = "passage" + Date.now();
  const markdown = Array.from({ length: 140 }, (_, i) => i === 100 ? term : "Paragraph " + i).join("\n\n");
  const response = await page.request.post("/api/workspaces/" + workspace + "/documents", { data: { title: "Long note", markdown } });
  expect(response.ok()).toBeTruthy();
  await page.goto("/w/" + workspace + "/home");
  const input = await openPalette(page);
  await input.fill(term);
  await expect(page.getByRole("option", { name: /Long note/ }).first()).toBeVisible();
  await input.press("Enter");
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor.getByText(term)).toBeInViewport({ timeout: 15000 });
  const pane = page.locator(".kh-document-pane");
  await pane.evaluate(el => { el.scrollTop = 720; });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("kh:reading:") && localStorage.getItem(key) === "720"))).toBeTruthy();
  await page.reload();
  await expect(editor).toBeEditable({ timeout: 15000 });
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(720);
});

test("a blank note accepts a template and focus mode leaves saving available", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto("/w/" + workspace + "/knowledge/new");
  await expect(page.getByRole("button", { name: "Cancel empty note" })).toBeVisible({ timeout: 15000 });
  await page.getByText("Start from a template").click();
  await page.getByRole("button", { name: "Meeting notes" }).click();
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toContainText("Agenda");
  await page.getByRole("button", { name: "Document actions" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
  await expect(page.getByRole("complementary", { name: "Workspace navigation" })).toBeHidden();
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", { timeout: 15000 });
  await page.getByRole("button", { name: "Exit focus mode" }).click();
  await page.reload();
  await expect(editor).toContainText("Action items", { timeout: 15000 });
});

test("an untouched blank can be archived from Home and restored", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const response = await page.request.post("/api/workspaces/" + workspace + "/documents", { data: { title: "Untitled", markdown: "" } });
  expect(response.ok()).toBeTruthy();
  const { documentId } = await response.json();
  await page.goto("/w/" + workspace + "/home");
  await page.getByText(/^Empty notes \(/).click();
  const row = page.locator("details li").filter({ has: page.locator('a[href$="' + documentId + '"]') });
  await row.getByRole("button", { name: "Archive" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toHaveCount(1);
});
