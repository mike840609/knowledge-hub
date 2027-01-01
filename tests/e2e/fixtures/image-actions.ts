import sharp from "sharp";
import { expect, type Locator, type Page } from "./test";
import { mySpacePaths, personalWorkspaceId } from "./my-space";

export const png = (width: number, height = 88) => sharp({ create: { width, height, channels: 3, background: "#127753" } }).png().toBuffer();
export const actions = (page: Page) => page.getByRole("button", { name: "Image actions", exact: true });

export async function openNote(page: Page, origin: string, { layout = "", data, content }: {
  layout?: string;
  data?: Buffer;
  content?: (first: string, second: string) => string;
} = {}) {
  const workspaceId = await personalWorkspaceId(page);
  const upload = await page.request.post(`/api/workspaces/${workspaceId}/images`, {
    data: data ?? await png(160), headers: { origin, "Content-Type": "image/png" },
  });
  expect(upload.ok()).toBeTruthy();
  const { url } = await upload.json();
  const first = `![One](${url} "Caption")${layout}`;
  const second = `![Two](${url})`;
  const markdown = content?.(first, second) ?? `Before\n\n${first}\n\nBetween [[Photo guide]]\n\n${second}\n\nAfter\n`;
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

export async function editInAnotherTab(page: Page, editor: Locator, documentId: string) {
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
}

export async function imageMenu(image: Locator) {
  const page = image.page();
  await image.hover();
  await actions(page).click({ timeout: 5000 });
  return page.getByRole("menu");
}
