import { expect, test, type Page } from "./fixtures/test";
import { actions, editInAnotherTab, imageMenu, openNote, png } from "./fixtures/image-actions";
import { expectBrowserMenu } from "./fixtures/context-menu";

const tools = (page: Page) => page.getByRole("toolbar", { name: "Image tools" });
const captionField = (page: Page) => page.getByRole("textbox", { name: "Image caption" });

test("a visible caption is independent of alt and title, follows layout, and can be edited, cleared and undone", async ({ page, baseURL }) => {
  const { editor, images, documentId, url } = await openNote(page, baseURL!, {
    layout: "<!-- kh-image width=50% align=center -->",
  });
  const image = images.first();
  const field = captionField(page);
  const label = editor.locator("[data-kh-caption-text]");
  const menu = await imageMenu(image);
  await menu.getByRole("menuitem", { name: "Add caption" }).click({ timeout: 3000 });
  await expect(field).toBeFocused();
  const box = (await image.boundingBox())!;
  expect((await field.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
  const text = "山上日出 🌄 | 100% --> <b> [[East]]";
  // A row pasted from a spreadsheet can contain a tab between cells.
  await field.fill(text.replace(" 🌄", "\t🌄"));
  const save = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/api/documents/" + documentId));
  await field.press("Enter");
  await expect(field).toBeHidden();
  await expect(label).toHaveText(text);
  const { markdown } = (await save).request().postDataJSON();
  expect(markdown).toContain(`![One](${url} "Caption")<!-- kh-image width=50% align=center caption=山上日出`);
  expect(markdown).toContain("[[Photo guide]]");
  expect(markdown).not.toContain("[[East]]");
  await page.reload();
  await expect(label).toHaveText(text, { timeout: 15000 });
  await expect(editor.locator("[data-kh-wiki-raw]")).toHaveCount(1);
  await expect(image).toHaveAttribute("alt", "One");
  await expect(image).toHaveAttribute("title", "Caption");
  const size = (await image.boundingBox())!;
  expect(size.width).toBeCloseTo(box.width, 0);
  const below = (await label.boundingBox())!;
  expect(below.y).toBeGreaterThan(size.y + size.height);
  expect(below.width).toBeCloseTo(size.width, 0);
  await expectBrowserMenu(image);

  await label.click();
  await expect(field).toHaveValue(text);
  await field.fill("Discard me");
  await field.press("Escape");
  await expect(label).toHaveText(text);
  await (await imageMenu(image)).getByRole("menuitem", { name: "Edit caption" }).click();
  await field.clear();
  await field.press("Enter");
  await expect(label).toHaveCount(0);
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(label).toHaveText(text);
  await expect(images.last()).not.toHaveAttribute("data-kh-caption");
});

test("hover for direct placement and zoom, keeping the selected photo and a single undo step", async ({ page, baseURL }) => {
  const { images, editor, url } = await openNote(page, baseURL!, {
    data: await png(560, 260), layout: "<!-- kh-image width=50% align=left caption=Mountains -->",
  });
  const image = images.first();
  await image.hover();
  const bar = tools(page);
  await expect(bar).toBeVisible({ timeout: 3000 });
  await bar.getByRole("button", { name: "Align right" }).click();
  await expect(image).toHaveAttribute("data-kh-layout", "width=50% align=right");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(image).toHaveAttribute("data-kh-layout", "width=50% align=left");
  await image.hover();
  await bar.getByRole("button", { name: "Align center" }).click();
  await expect(image).toHaveAttribute("data-kh-layout", "width=50% align=center");
  await expect(bar.getByRole("button", { name: "Align center" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Enlarge image" }).click();
  const dialog = page.getByRole("dialog", { name: "One" });
  await expect(dialog.getByRole("link", { name: "Open original" })).toHaveAttribute("href", url);
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect(dialog.getByRole("button", { name: "Reset zoom" })).toHaveText("150%");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(images.last()).not.toHaveAttribute("data-kh-layout");
  await expect(editor.locator("[data-kh-caption-text]")).toHaveText("Mountains");
});

test("double-click opens the full-size preview, single click and keyboard still select the image", async ({ page, baseURL }) => {
  const { images, editor, url } = await openNote(page, baseURL!);
  const image = images.first();
  const dialog = page.getByRole("dialog", { name: "One" });
  await image.dblclick();
  await expect(dialog).toBeVisible({ timeout: 3000 });
  await expect(dialog.getByRole("img")).toHaveAttribute("src", url);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toBeFocused();
  await image.click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(actions(page)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tools(page).getByRole("button", { name: "Enlarge image" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Reset zoom" })).toHaveText("100%");
});

test("a new revision leaves an unsaved caption readable without applying it to the replacement", async ({ page, baseURL }) => {
  const { editor, images, documentId } = await openNote(page, baseURL!);
  await (await imageMenu(images.first())).getByRole("menuitem", { name: "Add caption" }).click({ timeout: 3000 });
  const field = captionField(page);
  await field.fill("Keep my draft");
  await editInAnotherTab(page, editor, documentId);
  await expect(field).toHaveValue("Keep my draft");
  await expect(page.getByRole("alert").filter({ hasText: "document changed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save caption" })).toBeDisabled();
  await field.press("Escape");
  await expect(editor.locator("[data-kh-caption-text]")).toHaveCount(0);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });

  test("a landscape photo has room for the toolbar without covering its preceding line or the grips", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 810 });
    const { images } = await openNote(page, baseURL!, {
      data: await png(1000, 536), layout: "<!-- kh-image width=75% align=center caption=Lake -->",
    });
    const image = images.first();
    await image.tap();
    await expect(tools(page)).toBeVisible();
    const photo = (await image.boundingBox())!;
    const bar = (await tools(page).boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(photo.y);
    expect(bar.y + bar.height).toBeLessThanOrEqual(photo.y + photo.height / 2 - 16);
    for (const edge of ["left", "right"]) {
      await expect(page.locator(`[data-image-resize="${edge}"]`)).toBeInViewport({ ratio: 1 });
    }
  });

  test("tap for quick actions on a small image and add a caption without a keyboard shortcut", async ({ page, baseURL }) => {
    const { images, editor } = await openNote(page, baseURL!, { data: await png(96, 50) });
    const image = images.first();
    await image.tap();
    const bar = tools(page);
    await expect(bar).toBeInViewport({ ratio: 1, timeout: 3000 });
    await bar.getByRole("button", { name: "Align right" }).tap();
    await expect(image).toHaveAttribute("data-kh-layout", "width=auto align=right");
    await actions(page).tap();
    await page.getByRole("menuitem", { name: "Add caption" }).tap();
    await captionField(page).fill("Touch caption");
    await page.getByRole("button", { name: "Save caption" }).tap();
    await expect(editor.locator("[data-kh-caption-text]")).toHaveText("Touch caption");
    await image.tap();
    await bar.getByRole("button", { name: "Enlarge image" }).tap();
    await expect(page.getByRole("dialog", { name: "One" })).toBeVisible();
  });
});
