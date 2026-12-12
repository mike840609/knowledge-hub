import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { openPalette } from "./fixtures/palette";

async function note(page: Page) {
  const workspace = await personalWorkspaceId(page);
  const markdown = Array.from({ length: 80 }, (_, i) =>
    i === 40 ? "Selected passage" : "Paragraph " + i + ". " + "A sentence to test line wrapping. ".repeat(6)).join("\n\n");
  const created = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: "Focus test", markdown } });
  expect(created.ok()).toBeTruthy();
  const { sourceId, documentId } = await created.json();
  await page.goto(`/w/${workspace}/knowledge/${sourceId}/${documentId}`);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable({ timeout: 15000 });
  return editor;
}

test("focus mode keeps the selected passage in place and restores full width", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 850 });
  await page.addInitScript(() => localStorage.setItem("kh.document-full-width", "true"));
  const editor = await note(page);
  const passage = editor.getByText("Selected passage", { exact: true });
  await passage.scrollIntoViewIfNeeded();
  await passage.click({ clickCount: 3 });
  const y = () => passage.evaluate(node => node.getBoundingClientRect().top);
  const start = await y();
  const pane = page.getByRole("region", { name: "Document content" });
  await page.keyboard.press("Control+Shift+f");
  await expect(pane).toHaveAttribute("data-focused-reading", "true");
  await expect(page.locator("[data-document-meta] time")).toBeHidden();
  await expect.poll(async () => Math.abs(await y() - start)).toBeLessThan(3);
  expect(await passage.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(760);
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("Selected passage");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("toolbar", { name: "Formatting", exact: true })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(pane).toHaveAttribute("data-full-width", "true");
  await expect(pane).not.toHaveAttribute("data-focused-reading");
  await expect(editor).toBeFocused();
  await expect.poll(async () => Math.abs(await y() - start)).toBeLessThan(3);
});

test("the palette toggles focus mode and the idle toolbar returns on hover", async ({ page }) => {
  await note(page);
  const input = await openPalette(page);
  await input.fill("focus mode");
  await page.getByRole("option", { name: /Toggle focus mode/ }).click();
  const header = page.locator("[data-focus-mode]");
  await expect(header).toBeVisible();
  await page.mouse.move(10, 500);
  await expect(header).toHaveCSS("opacity", "0");
  await header.hover();
  await expect(header).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Exit focus mode" }).click();
  await expect(header).toHaveCount(0);
});

test("a phone can leave focus mode deep in a long note", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 690 });
  const editor = await note(page);
  await page.getByRole("button", { name: "Document actions" }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
  await editor.getByText("Selected passage").scrollIntoViewIfNeeded();
  const exit = page.getByRole("button", { name: "Exit focus mode" });
  await expect(exit).toBeInViewport();
  await exit.click();
  await expect(editor.getByText("Selected passage")).toBeInViewport();
});

test("focus mode restores Details and keeps save failures visible", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 850 });
  const editor = await note(page);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  const tab = page.getByRole("tab", { name: "History" });
  await expect(tab).toBeVisible();
  await page.keyboard.press("Control+Shift+f");
  await expect(tab).toBeHidden();
  await page.keyboard.press("Control+Shift+f");
  await expect(tab).toBeVisible();
  await page.keyboard.press("Control+Shift+f");
  await page.route("**/api/documents/*", route => route.request().method() === "PATCH"
    ? route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Changed elsewhere" } } })
    : route.continue());
  await editor.locator("p").first().click();
  await page.keyboard.insertText("An edit");
  await expect(page.locator('[data-autosave-status="error"]')).toBeAttached({ timeout: 15000 });
  await expect(page.locator("[data-focus-mode]")).toHaveCSS("opacity", "1");
  await expect(page.getByRole("button", { name: "Download my changes" })).toBeVisible();
});
