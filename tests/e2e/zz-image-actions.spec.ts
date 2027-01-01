import sharp from "sharp";
import { expect, test, type Locator, type Page } from "./fixtures/test";
import { expectBrowserMenu } from "./fixtures/context-menu";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

const png = (width: number) => sharp({ create: { width, height: 88, channels: 3, background: "#127753" } }).png().toBuffer();
const actions = (page: Page) => page.getByRole("button", { name: "Image actions", exact: true });

async function openNote(page: Page, origin: string) {
  const workspaceId = await personalWorkspaceId(page);
  const upload = await page.request.post(`/api/workspaces/${workspaceId}/images`, {
    data: await png(160), headers: { origin, "Content-Type": "image/png" },
  });
  expect(upload.ok()).toBeTruthy();
  const { url } = await upload.json();
  const markdown = `Before\n\n![One](${url} "Caption")\n\nBetween\n\n![Two](${url})\n\nAfter\n`;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: "Image actions " + Date.now(), markdown } });
  expect(response.ok()).toBeTruthy();
  const doc = await response.json() as { documentId: string; sourceId: string };
  await page.goto(mySpacePaths(workspaceId).document(doc));
  const editor = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable({ timeout: 15_000 });
  const images = editor.locator('img[src^="/api/assets/"]');
  await expect(images).toHaveCount(2);
  return { editor, images, url, workspaceId, ...doc };
}

async function imageMenu(image: Locator) {
  const page = image.page();
  await image.hover();
  await actions(page).click({ timeout: 5000 });
  return page.getByRole("menu");
}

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
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    const otherEditor = other.locator('main .ProseMirror[aria-label="Content"]');
    await expect(otherEditor).toBeEditable({ timeout: 15_000 });
    await otherEditor.locator("p").last().click();
    await other.keyboard.press("End");
    // The status can still say "saved" for the initial revision when the DOM changes.
    const [save] = await Promise.all([
      other.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith(`/api/documents/${documentId}`)),
      other.keyboard.insertText(" from another tab"),
    ]);
    expect(save.ok()).toBe(true);
    await expect(otherEditor).toContainText("After from another tab");
    await expect(other.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", { timeout: 15_000 });
  } finally {
    await other.close();
    await page.bringToFront();
  }
  await expect(editor).toContainText("After from another tab", { timeout: 15_000 });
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
