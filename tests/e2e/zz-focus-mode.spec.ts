import { expect, test, type Locator, type Page } from "./fixtures/test";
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
  // The column slides into place (use-focus-mode's 150ms translate); mid-slide its width reads 760.00006.
  expect(await passage.evaluate(async el => {
    await Promise.all([...document.querySelectorAll(".kh-reading-column")].flatMap(node => node.getAnimations()).map(animation => animation.finished));
    return el.getBoundingClientRect().width;
  })).toBeLessThanOrEqual(760);
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("Selected passage");
  // The toolbar follows the editor's selection, so seeing it come and go shows the editor, not only the DOM, holds the
  // caret: an Escape that lands before ProseMirror reads the collapsed selection selects the block instead of leaving.
  const toolbar = page.getByRole("toolbar", { name: "Formatting", exact: true });
  await expect(toolbar).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(toolbar).toBeHidden();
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

test("reading preferences survive reload and focus memory follows only the chosen note", async ({ page }) => {
  test.setTimeout(60_000);
  const editor = await note(page);
  const url = page.url();
  const header = page.locator("[data-focus-mode]");
  const settings = page.getByRole("button", { name: "Focus settings" });
  const option = (name: string) => page.getByRole("menuitemcheckbox", { name });
  await page.keyboard.press("Control+Shift+f");
  await settings.click();
  await option("Remember mode for this note").click();
  await option("Narrow column").click();
  await option("Relaxed spacing").click();
  await option("Always show toolbar").click();
  await page.keyboard.press("Escape");
  await expect(settings).toBeVisible();
  await page.reload();
  await expect(editor).toBeEditable();
  await expect(header).toHaveAttribute("data-focus-pinned", "true");
  const paragraph = editor.locator("p").first();
  await expect.poll(() => paragraph.evaluate(p => p.getBoundingClientRect().width)).toBe(620);
  await expect.poll(() => paragraph.evaluate(p => {
    const style = getComputedStyle(p);
    return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
  })).toBe(2);
  await note(page);
  await expect(header).toHaveCount(0);
  await page.goto(url);
  await expect(settings).toBeVisible();
  await page.getByRole("button", { name: "Exit focus mode" }).click();
  await expect(header).toHaveCount(0);
  await page.reload();
  await expect(editor).toBeEditable();
  await expect(header).toHaveCount(0);
});

function distanceFromCenter(passage: Locator) {
  return passage.evaluate(el => {
    const box = el.getBoundingClientRect();
    const pane = el.closest(".kh-document-pane")!.getBoundingClientRect();
    const toolbar = document.querySelector("[data-focus-mode]")!.getBoundingClientRect();
    return Math.abs(box.top + box.height / 2 - (toolbar.bottom + pane.bottom) / 2);
  });
}

test("writing aids follow a caret, respect selections and stop on exit", async ({ page }) => {
  const editor = await note(page);
  const passage = editor.getByText("Selected passage", { exact: true });
  const pane = page.getByRole("region", { name: "Document content" });
  await page.keyboard.press("Control+Shift+f");
  await page.getByRole("button", { name: "Focus settings" }).click();
  const option = (name: string) => page.getByRole("menuitemcheckbox", { name });
  await option("Paragraph spotlight").click();
  await expect(pane).not.toHaveAttribute("data-typewriter");
  await option("Typewriter scrolling").click();
  await page.keyboard.press("Escape");
  await passage.click();
  await page.mouse.move(2, 600);
  const other = editor.locator("p").first();
  await expect(other).toHaveCSS("opacity", "0.56");
  await expect(passage).toHaveCSS("opacity", "1");
  await page.keyboard.press("End");
  await pane.evaluate(el => { el.scrollTop += 150; });
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => distanceFromCenter(passage)).toBeLessThan(5);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(other).toHaveCSS("opacity", "1");
  await page.keyboard.press("ArrowRight");
  await expect(other).toHaveCSS("opacity", "0.56");
  await page.keyboard.press("Control+Shift+f");
  await expect(other).toHaveCSS("opacity", "1");
  await expect(pane).not.toHaveAttribute("data-typewriter");
  await expect(editor.locator(".kh-current-passage")).toHaveCount(0);
});

test("typewriter alone restores its preference and follows typing after a manual scroll", async ({ page }) => {
  test.setTimeout(60_000);
  const editor = await note(page);
  await page.keyboard.press("Control+Shift+f");
  await page.getByRole("button", { name: "Focus settings" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Typewriter scrolling" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(editor).toBeEditable();
  const pane = page.getByRole("region", { name: "Document content" });
  await expect(pane).not.toHaveAttribute("data-typewriter");
  await page.keyboard.press("Control+Shift+f");
  await expect(pane).toHaveAttribute("data-typewriter", "true");
  await expect(pane).not.toHaveAttribute("data-spotlight");
  const passage = editor.locator("p").nth(40);
  await passage.click();
  await passage.evaluate(el => el.scrollIntoView({ block: "center" }));
  await pane.evaluate(el => { el.scrollTop += 140; });
  expect(await distanceFromCenter(passage)).toBeGreaterThan(100);
  await page.keyboard.insertText("!");
  await expect.poll(() => distanceFromCenter(passage)).toBeLessThan(5);
  await expect(passage).toContainText("!");
});

test("a temporary Details drawer and reading preferences stay inside focus mode", async ({page}) => {
  await page.setViewportSize({width: 1600, height: 850});
  await note(page);
  await page.keyboard.press("Control+Shift+f");
  const settings = page.getByRole("button", { name: "Focus settings" });
  await settings.click();
  const item = (name: string) => page.getByRole("menuitemcheckbox", { name });
  await item("Reading progress").click();
  await item("Large text").click();
  await page.keyboard.press("Escape");
  const progress = page.getByRole("progressbar", { name: "Reading progress" });
  await expect(progress).toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Document details" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeVisible();
  await settings.click();
  await page.getByRole("menuitem", { name: "Reset to defaults" }).click();
  await expect(progress).toHaveCount(0);
});
