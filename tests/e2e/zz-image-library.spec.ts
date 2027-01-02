import { devices } from "@playwright/test";
import { expect, test, type Page } from "./fixtures/test";
import { detailedImage } from "../fixtures/detailed-image";
import { expectCaret } from "./fixtures/editor-caret";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

// Image storage design §2: a person's earlier uploads, chosen in a dialog and put where the caret was.
const ROUND_TRIP = { timeout: 15_000 };
const content = (page: Page) => page.locator('main .ProseMirror[aria-label="Content"]');
const pictures = (page: Page) => content(page).locator('img[src^="/api/assets/"]');
const library = (page: Page) => page.getByRole("dialog", { name: "Image library" });
const tile = (page: Page, name: string) => library(page).getByRole("checkbox", { name });

/** What stands before the caret: the words, and how many images. */
const beforeCaret = (page: Page) => content(page).evaluate(element => {
  const { focusNode, focusOffset } = window.getSelection()!;
  const range = document.createRange();
  range.setStart(element, 0);
  range.setEnd(focusNode!, focusOffset);
  return [range.toString(), Array.from(element.querySelectorAll('img[src^="/api/assets/"]')).filter(image => range.intersectsNode(image)).length];
});

const names = ["Blueprint", "Flow"].map(name => `${name} ${Date.now()}`);
let workspaceId: string;
let urls: string[];

test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL });
  workspaceId = await personalWorkspaceId(page);
  urls = [];
  for (const shift of [0, 7]) {
    const response = await page.request.post(`/api/workspaces/${workspaceId}/images`, {
      data: await detailedImage(900, 450, { shift: shift + Date.now() % 90_000 }), headers: { origin: baseURL!, "Content-Type": "image/webp" },
    });
    expect(response.ok()).toBe(true);
    urls.push((await response.json()).url);
  }
  // A note names them. What a note calls an image is what the library calls it.
  const markdown = names.map((name, index) => `![${name}](${urls[index]})`).join("\n\n");
  expect((await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Library source ${Date.now()}`, markdown } })).ok()).toBe(true);
  await page.close();
});

async function openLibrary(page: Page) {
  await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Image library", exact: true }).click();
  await expect(tile(page, names[1])).toBeVisible(ROUND_TRIP);
}

test("with the keyboard alone, images go in at the caret in the order they were chosen", async ({ page }) => {
  const title = `From the library ${Date.now()}`;
  await page.goto(`${mySpacePaths(workspaceId).newDocument}?compose&title=${encodeURIComponent(title)}`);
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await content(page).click();
  await page.keyboard.type("Before after");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await expectCaret(content(page).locator("p"), "Before ".length);

  const menu = page.locator("main").getByRole("button", { name: "Document actions", exact: true });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Image library" })).toBeEnabled();
  await page.keyboard.type("Image l");
  await page.keyboard.press("Enter");
  // The newest image first, and the first one has the focus.
  await expect(tile(page, names[1])).toBeFocused(ROUND_TRIP);
  await expect(library(page).getByRole("button", { name: "Insert image" })).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, names[0])).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect(tile(page, names[0])).toHaveAccessibleName(/Number 1/);
  await expect(tile(page, names[1])).toHaveAccessibleName(/Number 2/);
  await expect(library(page).locator("img").first()).toHaveJSProperty("naturalWidth", 320);
  await library(page).getByRole("button", { name: "Insert 2 images" }).focus();
  await page.keyboard.press("Enter");

  await expect(library(page)).toBeHidden(ROUND_TRIP);
  await expect(pictures(page)).toHaveCount(2);
  expect(await pictures(page).evaluateAll(all => all.map(image => [image.getAttribute("alt"), image.getAttribute("src")]))).toEqual([[names[0], urls[0]], [names[1], urls[1]]]);
  // Typing goes on right after them.
  await expect(content(page)).toBeFocused();
  await expect.poll(() => beforeCaret(page)).toEqual(["Before ", 2]);
  await page.keyboard.type("and ");
  await expect(content(page)).toHaveText("Before and after");
  expect(await beforeCaret(page)).toEqual(["Before and ", 2]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(content(page)).toHaveText("Before after");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pictures(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(pictures(page)).toHaveCount(2);

  const created = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/documents"));
  await page.getByRole("button", { name: "Create document", exact: true }).click();
  expect((await created).request().postDataJSON().markdown.trim()).toBe(`Before ![${names[0]}](${urls[0]})![${names[1]}](${urls[1]})after`);
});

test("in the Markdown field they go in at the caret too, and Cancel changes nothing", async ({ page }) => {
  await page.goto(`${mySpacePaths(workspaceId).newDocument}?compose&title=Markdown%20library`);
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await page.getByRole("button", { name: /^Markdown( source)?$/ }).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("One\n\nTwo");
  await field.evaluate(element => (element as HTMLTextAreaElement).setSelectionRange(3, 3));
  await openLibrary(page);
  await tile(page, names[0]).check();
  await page.keyboard.press("Escape");
  await expect(library(page)).toBeHidden();
  await expect(field).toHaveValue("One\n\nTwo");
  await expect(page.locator("main").getByRole("button", { name: "Document actions", exact: true })).toBeFocused();

  await openLibrary(page);
  await tile(page, names[0]).check();
  await library(page).getByRole("button", { name: "Insert image" }).click();
  await expect(field).toHaveValue(`One![${names[0]}](${urls[0]})\n\nTwo`);
  await expect(field).toBeFocused();
});

test("an image of one source goes into a document of another as a copy there, and is saved", async ({ page, playwright, baseURL }) => {
  const binding = await page.request.post(`/api/workspaces/${workspaceId}/task-export-bindings`, { data: { label: `library ${Date.now()}` }, headers: { origin: baseURL! } });
  expect(binding.ok()).toBe(true);
  const { token } = await binding.json();
  const agent = await playwright.request.newContext({ baseURL });
  const written = await agent.post("/api/agent/agent-documents", {
    headers: { "x-knowledge-hub-export-token": token }, data: { filename: "library.md", markdown: `# Agent library ${Date.now()}\n\nWords\n` },
  });
  expect(written.status()).toBe(201);
  const { documentId, sourceId } = await written.json();
  await agent.dispose();
  await page.goto(mySpacePaths(workspaceId).document({ documentId, sourceId }));
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await content(page).getByText("Words", { exact: true }).click();
  await page.keyboard.press("End");
  await openLibrary(page);
  await tile(page, names[0]).check();
  const saved = page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith(`/api/documents/${documentId}`));
  await library(page).getByRole("button", { name: "Insert image" }).click();
  await expect(pictures(page)).toHaveJSProperty("naturalWidth", 900, ROUND_TRIP);
  const copy = await pictures(page).getAttribute("src");
  expect(copy).not.toBe(urls[0]);
  expect((await saved).request().postDataJSON().markdown).toContain(`Words![${names[0]}](${copy})`);
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  // The save recorded it, which only an image of the document's own source can be.
  await page.reload();
  await expect(pictures(page)).toHaveJSProperty("naturalWidth", 900, ROUND_TRIP);
});

test.describe("on a phone", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  test("the library fits the screen, and a tap chooses an image", async ({ page }) => {
    const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Phone library ${Date.now()}`, markdown: "On the phone" } });
    await page.goto(mySpacePaths(workspaceId).document(await created.json()));
    await expect(content(page)).toBeEditable(ROUND_TRIP);
    await content(page).getByText("On the phone").tap();
    await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Image library", exact: true }).tap();
    await expect(tile(page, names[1])).toBeVisible(ROUND_TRIP);
    const box = (await library(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    await library(page).getByText(names[1]).tap();
    await expect(tile(page, names[1])).toBeChecked();
    await library(page).getByRole("button", { name: "Insert image" }).tap();
    await expect(pictures(page)).toHaveAttribute("src", urls[1], ROUND_TRIP);
  });
});
