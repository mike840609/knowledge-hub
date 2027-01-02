import { devices } from "@playwright/test";
import { expect, test, type Locator, type Page } from "./fixtures/test";
import { imageMenu, openNote as openNoteWithImages, png } from "./fixtures/image-actions";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

/**
 * The cards of images on their way into a note (docs/superpowers/specs/2027-01-01-image-upload-design.md): where they
 * stand, what they never become part of, and what one failure leaves alone. What is sent is in `zz-image-prepare`.
 */

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };
const editable = (page: Page) => page.locator('main .ProseMirror[aria-label="Content"]');
const images = (surface: Locator) => surface.locator('img[src^="/api/assets/"]');
const names = (surface: Locator) => images(surface).evaluateAll(found => found.map(image => image.getAttribute("alt")));
const card = (within: Page | Locator, name: string) => within.getByRole("group", { name, exact: true });
const markdownToggle = (page: Page) => page.getByRole("button", { name: /^Markdown( source)?$/ });
const actions = (page: Page) => page.locator("main").getByRole("button", { name: "Document actions", exact: true });
const exported = async (page: Page, documentId: string) => (await page.request.get(`/api/documents/${documentId}/export`)).text();

/** ProseMirror puts its own selection back just after it gets the focus, and reads one that a key moved a moment later. */
const settled = (page: Page) => page.waitForTimeout(150);

async function openNote(page: Page, markdown: string) {
  const workspaceId = await personalWorkspaceId(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Uploads ${Date.now()}`, markdown } });
  expect(response.ok()).toBe(true);
  const created = await response.json() as { sourceId: string; documentId: string };
  await page.goto(mySpacePaths(workspaceId).document(created));
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.click();
  await settled(page);
  await surface.press("ControlOrMeta+End");
  await settled(page);
  return { surface, documentId: created.documentId };
}

async function choose(page: Page, files: string[]) {
  await actions(page).click();
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Insert image", exact: true }).click();
  const buffer = await png(80);
  await (await picker).setFiles(files.map(name => ({ name, mimeType: "image/png", buffer })));
}

/** Holds each image on its way to the server until it is let through, or answered with a failure. */
async function heldUploads(page: Page) {
  const held: ((answer: "pass" | "fail") => void)[] = [];
  let sent = 0;
  await page.route(url => url.pathname.endsWith("/images"), async route => {
    sent++;
    const answer = await new Promise<"pass" | "fail">(resolve => held.push(resolve));
    // One that was cancelled meanwhile has nothing left to answer.
    await (answer === "pass" ? route.continue() : route.fulfill({ status: 500, json: { error: { code: "INTERNAL", message: "No" } } })).catch(() => {});
  });
  return {
    sent: () => sent,
    async next(answer: "pass" | "fail") {
      await expect.poll(() => held.length, ROUND_TRIP).toBeGreaterThan(0);
      held.shift()!(answer);
    },
  };
}

test("cards stand where the images will go, and no draft, clipboard, undo step or note holds one", async ({ page }) => {
  const workspaceId = await personalWorkspaceId(page);
  const personal = `/api/workspaces/${workspaceId}/personal`;
  const { value, version } = await (await page.request.get(personal + "?key=draft:new")).json();
  if (value) expect((await page.request.put(personal, { data: { key: "draft:new", value: null, version } })).ok()).toBe(true);
  await page.goto(`${mySpacePaths(workspaceId).newDocument}?compose`);
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Cards " + Date.now());
  const uploads = await heldUploads(page);
  await surface.click();
  await page.keyboard.type("Before");
  await choose(page, ["One.png", "Two.png"]);
  await expect(card(surface, "One.png")).toContainText("Uploading 0%");
  await expect(surface.getByRole("progressbar", { name: "Upload of One.png" })).toBeVisible();
  await expect(card(surface, "Two.png")).toContainText("Waiting");
  await page.keyboard.type(" and after");
  await expect(surface).toHaveText(/^Before.*One\.png.*Two\.png.* and after$/);

  // The draft is saved while both are on their way.
  await expect.poll(async () => (await (await page.request.get(personal + "?key=draft:new")).json()).value?.markdown?.trim(), ROUND_TRIP).toBe("Before and after");
  await page.keyboard.press("ControlOrMeta+a");
  const copied = await surface.evaluate(element => {
    const data = new DataTransfer();
    element.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain") + data.getData("text/html");
  });
  expect(copied).toContain("Before and after");
  expect(copied).not.toContain("png");
  await surface.press("ControlOrMeta+End");

  await uploads.next("pass");
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One", "Two"]);
  await expect(surface).toHaveText("Before and after");
  // One step takes one image back, and the typing around it stays.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => names(surface)).toEqual(["One"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images(surface)).toHaveCount(0);
  await expect(surface).toHaveText("Before and after");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => names(surface)).toEqual(["One", "Two"]);
  const created = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/documents"));
  await page.getByRole("button", { name: "Create document", exact: true }).click();
  expect((await created).postDataJSON().markdown.trim()).toMatch(/^Before!\[One\]\([^)]+\)!\[Two\]\([^)]+\) and after$/);
});

test("one that fails keeps its place while the others go in, also through the Markdown view, and Retry sends only that one", async ({ page }) => {
  const { surface, documentId } = await openNote(page, "Before");
  const uploads = await heldUploads(page);
  await choose(page, ["One.png", "Two.png", "Three.png"]);
  await uploads.next("pass");
  await uploads.next("fail");
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One", "Three"]);
  await expect(card(surface, "Two.png").getByRole("alert")).toContainText("Could not upload the image.");
  // It holds nothing back: the note is saved and can be shown the other way.
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await expect(field).toHaveValue(/^Before!\[One\]\([^)]+\)!\[Three\]\([^)]+\)\s*$/);
  await expect(card(page.getByRole("list", { name: "Image uploads" }), "Two.png")).toBeVisible();
  await field.press("ControlOrMeta+Home");
  await field.pressSequentially("Well. ");
  await markdownToggle(page).click();
  await expect(card(surface, "Two.png")).toBeVisible();
  await page.getByRole("button", { name: "Retry Two.png" }).click();
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One", "Two", "Three"]);
  expect(uploads.sent()).toBe(4);
  await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/Well\. Before!\[One\]\([^)]+\)!\[Two\]\([^)]+\)!\[Three\]\([^)]+\)/);
});

test("more can be chosen while others are on their way, and be cancelled one by one or together", async ({ page }) => {
  const { surface } = await openNote(page, "Before");
  const uploads = await heldUploads(page);
  await choose(page, ["One.png"]);
  await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
  await page.keyboard.type(" then");
  await choose(page, ["Two.png", "Three.png"]);
  await expect(surface).toContainText("3 images on their way");
  await page.getByRole("button", { name: "Cancel Two.png" }).click();
  await expect(card(page, "Two.png")).toHaveCount(0);
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One"]);
  await choose(page, ["Four.png"]);
  await page.getByRole("button", { name: "Cancel uploads" }).click();
  await expect(surface.getByRole("group")).toHaveCount(0);
  await expect(markdownToggle(page)).toBeEnabled();
  await markdownToggle(page).click();
  await expect(page.getByRole("textbox", { name: "Markdown" })).toHaveValue(/^Before!\[One\]\([^)]+\) then\s*$/);
});

test("a replacement that fails leaves the old image, and Retry puts the new one in its place", async ({ page, baseURL }) => {
  const { editor, images: both, url } = await openNoteWithImages(page, baseURL!);
  const uploads = await heldUploads(page);
  const picker = page.waitForEvent("filechooser");
  await (await imageMenu(both.first())).getByRole("menuitem", { name: "Replace image" }).click();
  await (await picker).setFiles({ name: "updated.png", mimeType: "image/png", buffer: await png(220) });
  await uploads.next("fail");
  await expect(card(editor, "updated.png").getByRole("alert")).toBeVisible();
  await expect(both.first()).toHaveAttribute("src", url);
  await page.getByRole("button", { name: "Retry updated.png" }).click();
  await uploads.next("pass");
  await expect(both.first()).toHaveJSProperty("naturalWidth", 220);
  await expect(both.first()).toHaveAttribute("alt", "One");
  await expect(both.first()).toHaveAttribute("title", "Caption");
  await expect(both.last()).toHaveAttribute("src", url);
  await expect(card(editor, "updated.png")).toHaveCount(0);
});

test("a page locked elsewhere stops an upload where it stands, and Retry goes on after an unlock", async ({ page }) => {
  const { surface, documentId } = await openNote(page, "Before");
  const uploads = await heldUploads(page);
  const lock = async (locked: boolean) => expect((await page.request.put(`/api/documents/${documentId}/lock`, { data: { locked } })).ok()).toBe(true);
  await choose(page, ["One.png"]);
  await expect(card(surface, "One.png")).toContainText("Uploading");
  await lock(true);
  // This page learns of it when its next save is refused, and keeps the text it has.
  await page.keyboard.type(" and after");
  const retry = page.getByRole("button", { name: "Retry One.png" });
  await expect(card(surface, "One.png").getByRole("alert")).toContainText("Editing was interrupted", ROUND_TRIP);
  await expect(retry).toBeDisabled();
  await lock(false);
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(retry).toBeEnabled(ROUND_TRIP);
  await retry.click();
  await uploads.next("pass"); // The one that was stopped.
  await uploads.next("pass");
  await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/Before!\[One\]\([^)]+\) and after/);

  // A page with nothing to save shows the locked note instead, and says what became of the image.
  await choose(page, ["Two.png"]);
  await expect(card(surface, "Two.png")).toContainText("Uploading");
  await lock(true);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("status").filter({ hasText: "The image upload was interrupted." })).toBeVisible(ROUND_TRIP);
  await expect(card(page, "Two.png")).toHaveCount(0);
});

test("another version of the note takes the places away, not the image", async ({ page }) => {
  const { surface, documentId } = await openNote(page, "Mine");
  const uploads = await heldUploads(page);
  await choose(page, ["One.png"]);
  await expect(card(surface, "One.png")).toContainText("Uploading");
  const { revisionId, title } = await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json();
  const changed = await page.request.patch(`/api/documents/${documentId}`, { data: { title, markdown: "Theirs", expectedCurrentRevisionId: revisionId } });
  expect(changed.ok()).toBe(true);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(surface).toHaveText("Theirs", ROUND_TRIP);
  await expect(page.getByRole("list", { name: "Image uploads" }).getByRole("alert")).toContainText("document changed");
  await surface.click();
  await surface.press("ControlOrMeta+End");
  await page.getByRole("button", { name: "Retry One.png" }).click();
  await uploads.next("pass"); // The one that was cancelled.
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One"]);
  await expect(surface).toHaveText("Theirs");
});

test("leaving with a failed card says which image is missing, and the next page does not", async ({ page }) => {
  await openNote(page, "Before");
  const uploads = await heldUploads(page);
  await choose(page, ["One.png"]);
  await uploads.next("fail");
  await expect(card(page, "One.png").getByRole("alert")).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "An image that failed to upload was not added to the note." })).toBeVisible(ROUND_TRIP);
  await expect(card(page, "One.png")).toHaveCount(0);
});

test("the keyboard reaches a card, and the text has the focus again once the card has gone", async ({ page }) => {
  const { surface } = await openNote(page, "Before");
  const uploads = await heldUploads(page);
  await choose(page, ["One.png", "Two.png"]);
  await expect(card(surface, "Two.png")).toContainText("Waiting");
  await expect(surface).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Cancel One.png" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Cancel Two.png" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card(surface, "Two.png")).toHaveCount(0);
  await expect(surface).toBeFocused();
  // Typing goes on behind the one that is left.
  await page.keyboard.type(" and after");
  await uploads.next("pass");
  await expect.poll(() => names(surface)).toEqual(["One"]);
  await expect(surface).toHaveText("Before and after");
});

test("a card in a table cell leaves the table's controls around the table", async ({ page }) => {
  const { surface } = await openNote(page, "| Place | Notes |\n| --- | --- |\n| Harbour | Start |\n");
  await heldUploads(page);
  await surface.getByText("Start", { exact: true }).click();
  await settled(page);
  await choose(page, ["One.png"]);
  await expect(card(surface, "One.png")).toContainText("Uploading");
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  await expect.poll(async () => {
    const table = await box(surface.locator("table"));
    const bar = await box(page.getByRole("button", { name: "Add row" }));
    return bar.y - table.y - table.height;
  }).toBeGreaterThan(-2);
  const table = await box(surface.locator("table"));
  const inside = await box(card(surface, "One.png"));
  expect(inside.x + inside.width).toBeLessThanOrEqual(table.x + table.width);
});

test("a computer with a mouse offers no camera", async ({ page }) => {
  await openNote(page, "Before");
  await actions(page).click();
  await expect(page.getByRole("menuitem", { name: "Insert image", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Take photo", exact: true })).toHaveCount(0);
  await expect(page.locator("input[capture]")).toHaveCount(0);
});

test.describe("on a phone", () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  test.use(phone);

  /** What a page sees while the camera or the picker has the screen. */
  const away = (page: Page) => page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.dispatchEvent(new Event("blur"));
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    Reflect.deleteProperty(document, "visibilityState");
    window.dispatchEvent(new Event("focus"));
  });

  test("the keyboard's bar inserts an image and the menu takes a photo, both where the caret was", async ({ page }) => {
    const { surface, documentId } = await openNote(page, "Before after");
    await page.keyboard.press("Home");
    for (let step = 0; step < "Before".length; step++) await page.keyboard.press("ArrowRight");
    await settled(page);
    const bar = page.getByRole("toolbar", { name: "Text formatting" });
    const picker = page.waitForEvent("filechooser");
    await bar.getByRole("button", { name: "Insert image" }).tap();
    const library = await picker;
    expect(library.isMultiple()).toBe(true);
    await away(page);
    await library.setFiles({ name: "Library.png", mimeType: "image/png", buffer: await png(80) });
    await expect.poll(() => names(surface)).toEqual(["Library"]);

    await actions(page).tap();
    const camera = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: "Take photo", exact: true }).tap();
    const shutter = await camera;
    expect(shutter.isMultiple()).toBe(false);
    expect(await shutter.element().getAttribute("capture")).toBe("environment");
    expect(await shutter.element().getAttribute("accept")).toBe("image/*");
    await away(page);
    await shutter.setFiles({ name: "Photo.png", mimeType: "image/png", buffer: await png(80) });
    await expect.poll(() => names(surface)).toEqual(["Library", "Photo"]);
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/Before!\[Library\]\([^)]+\)!\[Photo\]\([^)]+\) after/);
  });
});
