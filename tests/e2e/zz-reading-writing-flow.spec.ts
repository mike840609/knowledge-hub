import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { childrenOf, openKnowledge, row, unique } from "./fixtures/organize";
import { openPalette } from "./fixtures/palette";

test("a search lands on its passage and a reload resumes reading", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const term = "passage" + Date.now();
  const second = unique("Destination");
  const other = await page.request.post("/api/workspaces/" + workspace + "/documents", { data: { title: second, markdown: "Another document" } });
  expect(other.ok()).toBeTruthy();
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
  const next = await openPalette(page);
  await next.fill(second);
  await expect(page.getByRole("option").filter({ hasText: second }).first()).toBeVisible();
  await next.press("Enter");
  await expect(editor).toContainText("Another document");
  await page.goBack();
  await expect(editor).toContainText(term);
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

test("Move creates a destination and shows it again as a recent folder", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const title = unique("Moving");
  const destination = unique("Research");
  const response = await page.request.post("/api/workspaces/" + workspace + "/documents", { data: { title, markdown: "Keep me" } });
  expect(response.ok()).toBeTruthy();
  await openKnowledge(page, workspace);
  const open = async () => {
    await row(page, title).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move document…" }).click();
    return page.getByRole("dialog", { name: "Move document" });
  };
  const dialog = await open();
  await dialog.getByRole("searchbox").fill(destination);
  await dialog.getByRole("button", { name: "New folder…" }).click();
  await dialog.getByRole("button", { name: "Create and move" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => childrenOf(row(page, destination))).toEqual([title]);
  await open();
  await expect(dialog.getByRole("radio", { name: destination + " · Recent" })).toBeDisabled();
});
