import { expect, test, type Locator, type Page } from "./fixtures/test";
import { expectBrowserMenu } from "./fixtures/context-menu";
import { actions, editInAnotherTab, imageMenu, openNote, png } from "./fixtures/image-actions";

test("an image keeps its browser menu without opening a text toolbar, including in focus mode", async ({ page, baseURL }) => {
  const { editor, images } = await openNote(page, baseURL!);
  for (const focus of [false, true]) {
    if (focus) {
      await page.getByRole("button", { name: "Document actions", exact: true }).click();
      await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
      await expect(page.getByRole("button", { name: "Exit focus mode" })).toBeVisible();
    }
    await expectBrowserMenu(images.first());
    await expect(actions(page)).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
    await images.first().click();
    await page.keyboard.press("Tab");
    await expect(actions(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Edit alt text" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(actions(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor).toBeFocused();
  }
  await editor.locator("p").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
});

test("editing alt text and removing an image affect just that occurrence and support undo", async ({ page, baseURL }) => {
  const { images, editor, url } = await openNote(page, baseURL!);
  await (await imageMenu(images.first())).getByRole("menuitem", { name: "Edit alt text" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit alt text" });
  const field = dialog.getByRole("textbox", { name: "Alt text" });
  await expect(field).toBeFocused();
  await field.fill("Do not save this edit");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(dialog).toBeHidden();
  await expect(images.first()).toHaveAttribute("alt", "One");
  await (await imageMenu(images.first())).getByRole("menuitem", { name: "Edit alt text" }).click();
  await expect(field).toHaveValue("One");
  await field.fill("Team [plan] 進度");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(images.first()).toHaveAttribute("alt", "Team [plan] 進度");
  await expect(images.first()).toHaveAttribute("title", "Caption");
  await expect(images.last()).toHaveAttribute("alt", "Two");
  await (await imageMenu(images.last())).getByRole("menuitem", { name: "Remove from document" }).click();
  await expect(images).toHaveCount(1);
  await expect(images.first()).toHaveAttribute("src", url);
  await expect(images.first()).toHaveAttribute("alt", "Team [plan] 進度");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images).toHaveCount(2);
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", { timeout: 15_000 });
  await page.reload();
  await expect(images.first()).toHaveAttribute("alt", "Team [plan] 進度", { timeout: 15_000 });
  await expect(images.last()).toHaveAttribute("alt", "Two");
});

async function holdReplacement(page: Page, image: Locator, workspaceId: string, documentId: string) {
  const endpoint = `/api/workspaces/${workspaceId}/images`;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(u => u.pathname === endpoint, async route => { await hold; await route.continue(); });
  const menu = await imageMenu(image);
  const picker = page.waitForEvent("filechooser");
  await menu.getByRole("menuitem", { name: "Replace image" }).click();
  const chooser = await picker;
  expect(chooser.isMultiple()).toBe(false);
  const request = page.waitForRequest(r => new URL(r.url()).pathname === endpoint);
  await chooser.setFiles({ name: "updated.png", mimeType: "image/png", buffer: await png(220) });
  expect(new URL((await request).url()).searchParams.get("documentId")).toBe(documentId);
  return release;
}

test("replacement follows edits before the photo and preserves the existing description", async ({ page, baseURL }) => {
  const { editor, images, url, workspaceId, documentId } = await openNote(page, baseURL!);
  const release = await holdReplacement(page, images.first(), workspaceId, documentId);
  try {
    await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
    await images.last().hover();
    await expect(actions(page)).toHaveCount(0);
    await editor.locator("p").first().click();
    await page.keyboard.press("Home");
    await page.keyboard.type("Latest ");
  } finally { release(); }
  await expect(images.first()).toHaveJSProperty("naturalWidth", 220);
  await expect(images).toHaveCount(2);
  await expect(images.first()).toHaveAttribute("alt", "One");
  await expect(images.first()).toHaveAttribute("title", "Caption");
  await expect(images.last()).toHaveAttribute("src", url);
  await expect(editor).toContainText("Latest Before");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images.first()).toHaveAttribute("src", url);
  await expect(editor).toContainText("Latest Before");
});

test("a photo drag started during replacement cannot restore the old image when the request completes", async ({ page, baseURL }) => {
  const { editor, images, workspaceId, documentId, url } = await openNote(page, baseURL!);
  const release = await holdReplacement(page, images.first(), workspaceId, documentId);
  try {
    await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
    const point = (await images.last().boundingBox())!;
    await images.first().hover();
    await page.mouse.down();
    await page.mouse.move(point.x + 35, point.y + 60, { steps: 12 });
    await page.mouse.move(point.x + 36, point.y + 60);
  } finally {
    release();
  }
  try {
    await expect(images.first()).toHaveJSProperty("naturalWidth", 220);
  } finally {
    await page.mouse.up();
  }
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved");
  await expect(images).toHaveCount(2);
  await expect(images.first()).toHaveAttribute("alt", "One");
  await expect(images.first()).toHaveJSProperty("naturalWidth", 220);
  await expect(images.last()).toHaveAttribute("alt", "Two");
  await expect(images.last()).toHaveAttribute("src", url);
  await expect(editor).toContainText("Between");
});

test("a failed replacement can still be retried after replacing a different occurrence", async ({ page, baseURL }) => {
  const { images, workspaceId, url } = await openNote(page, baseURL!);
  await page.route(u => u.pathname === `/api/workspaces/${workspaceId}/images`, route => route.fulfill({ status: 503 }), { times: 1 });
  async function replace(image: Locator, width: number) {
    const menu = await imageMenu(image);
    const picker = page.waitForEvent("filechooser");
    await menu.getByRole("menuitem", { name: "Replace image" }).click();
    await (await picker).setFiles({ name: width + ".png", mimeType: "image/png", buffer: await png(width) });
  }
  await replace(images.first(), 240);
  const retry = page.getByRole("button", { name: "Retry 240.png" });
  await expect(retry).toBeEnabled();
  await replace(images.last(), 300);
  await expect(images.last()).toHaveJSProperty("naturalWidth", 300);
  await expect(images.first()).toHaveAttribute("src", url);
  await retry.click();
  await expect(images.first()).toHaveJSProperty("naturalWidth", 240);
  await expect(images.last()).toHaveJSProperty("naturalWidth", 300);
});

test("a late replacement cannot change a second use of the deleted image", async ({ page, baseURL }) => {
  const { images, url, workspaceId, documentId } = await openNote(page, baseURL!);
  const release = await holdReplacement(page, images.first(), workspaceId, documentId);
  try {
    await images.first().click();
    await page.keyboard.press("Delete");
    await expect(images).toHaveCount(1);
  } finally { release(); }
  await expect(page.getByRole("alert").filter({ hasText: "changed" })).toBeVisible();
  await expect(images).toHaveCount(1);
  await expect(images.first()).toHaveAttribute("src", url);
  await expect(images.first()).toHaveAttribute("alt", "Two");
});

test("cancelling a replacement leaves the original images intact", async ({ page, baseURL }) => {
  const { images, url, workspaceId, documentId } = await openNote(page, baseURL!);
  const release = await holdReplacement(page, images.last(), workspaceId, documentId);
  const cancel = page.getByRole("button", { name: "Cancel upload" });
  try { await cancel.click(); } finally { release(); }
  await expect(cancel).toBeHidden();
  await expect(images).toHaveCount(2);
  await expect(images.last()).toHaveAttribute("src", url);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("tapping an image makes its actions accessible without a right click", async ({ page, baseURL }) => {
    const { images } = await openNote(page, baseURL!);
    await images.first().tap();
    await actions(page).tap();
    await expect(page.getByRole("menuitem", { name: "Replace image" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Edit alt text" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Remove from document" })).toBeVisible();
  });
});

test("keyboard image actions keep their target as the pointer crosses another occurrence", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!);
  await images.first().click();
  await page.keyboard.press("Tab");
  await expect(actions(page)).toBeFocused();
  await images.last().hover();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Remove from document" }).click();
  await expect(images).toHaveCount(1);
  await expect(images.first()).toHaveAttribute("alt", "Two");
});

test("editor shortcuts in the alt dialog cannot switch mode and discard the draft", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!);
  await (await imageMenu(images.first())).getByRole("menuitem", { name: "Edit alt text" }).click();
  const field = page.getByRole("textbox", { name: "Alt text" });
  await field.fill("Keep this description");
  await field.press("ControlOrMeta+/");
  await expect(field).toHaveValue("Keep this description");
  await page.getByRole("dialog", { name: "Edit alt text" }).getByRole("button", { name: "Save" }).click();
  await expect(images.first()).toHaveAttribute("alt", "Keep this description");
});

test("an edit in another tab keeps the alt draft available without overwriting the new revision", async ({ page, baseURL }) => {
  const { editor, images, documentId } = await openNote(page, baseURL!);
  await editor.locator("p").first().click();
  await page.keyboard.press("ArrowLeft");
  await (await imageMenu(images.first())).getByRole("menuitem", { name: "Edit alt text" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit alt text" });
  const field = dialog.getByRole("textbox", { name: "Alt text" });
  await field.fill("My draft description");
  await editInAnotherTab(page, editor, documentId);
  await expect(field).toHaveValue("My draft description");
  await expect(dialog.getByRole("alert")).toContainText("document changed");
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(images.first()).toHaveAttribute("alt", "One");
  await expect(editor).toContainText("After from another tab");
});

test("an upload completing during a block menu never retargets Delete to the caret", async ({ page, baseURL }) => {
  const { editor, images, workspaceId, documentId } = await openNote(page, baseURL!);
  const release = await holdReplacement(page, images.first(), workspaceId, documentId);
  const remove = page.getByRole("menuitem", { name: "Delete", exact: true });
  try {
    await editor.getByText("Before", { exact: true }).click();
    await editor.getByText("After", { exact: true }).hover();
    await page.getByRole("button", { name: "Move block", exact: true }).click({ button: "right" });
    await expect(remove).toBeVisible();
  } finally { release(); }
  await expect(images.first()).toHaveJSProperty("naturalWidth", 220);
  await expect(remove).toBeHidden();
  await expect(editor).toContainText("Before");
  await expect(editor).toContainText("After");
});
