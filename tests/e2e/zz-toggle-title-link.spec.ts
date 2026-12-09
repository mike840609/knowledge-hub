import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * Links in a toggle list's title (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md), through
 * the real editor, clipboard and reader. It writes into the E2E user's My Space, so the file sorts last for the
 * reasons zz-wikilinks-composer.spec.ts gives.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const main = (page: Page) => page.locator("main");
const surfaceOf = (page: Page) => main(page).getByRole("textbox", { name: "Content" });
const toolbar = (page: Page) => page.locator('.kh-selection-toolbar[data-show="true"]');
const paletteField = (page: Page) => page.getByRole("combobox", { name: "Search documents and actions" });
const settle = (page: Page) => page.waitForTimeout(200);

const EXAMPLE = "<details open>\n<summary>Outer words</summary>\n\nBody\n\n</details>\n";

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return { url: `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`, documentId: created.documentId };
}

async function openEditor(page: Page, documentUrl: string) {
  await page.goto(documentUrl);
  const surface = surfaceOf(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  return surface;
}

async function save(page: Page, documentId: string) {
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

/** Selects the word `words` inside the toggle's title, exactly, as a browser's selection would. */
async function selectTitleWords(page: Page, surface: ReturnType<typeof surfaceOf>) {
  await surface.evaluate((element) => {
    const summary = element.querySelector("details summary")!;
    const walker = document.createTreeWalker(summary, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && !(node.textContent ?? "").includes("words")) node = walker.nextNode();
    if (!node) throw new Error("no words in the toggle's title");
    const start = node.textContent!.indexOf("words");
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + 5);
    element.focus();
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  // ProseMirror learns of a selection the browser moved on `selectionchange`, a task later.
  await settle(page);
}

test.describe("a URL pasted over words in a toggle list's title", () => {
  test("links the words, keeps them, and exports the raw <a href>", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const note = await createNote(page, await mySpace(page), unique("Toggle link paste"), EXAMPLE);
    const surface = await openEditor(page, note.url);
    await selectTitleWords(page, surface);

    await page.evaluate(() => navigator.clipboard.writeText("https://example.com"));
    await page.keyboard.press("ControlOrMeta+v");
    await settle(page);

    await expect(surface.locator("details")).toHaveCount(1);
    const summary = surface.locator("details summary").first();
    await expect(summary).toHaveText("Outer words");
    await expect(summary.locator("a")).toHaveText("words");
    await expect(summary.locator("a")).toHaveAttribute("href", "https://example.com");

    const markdown = await save(page, note.documentId);
    expect(markdown).toContain('<summary>Outer <a href="https://example.com">words</a></summary>');
  });
});

test.describe("⌘K over words in a toggle list's title", () => {
  test("opens the field not the palette, saves one undoable link", async ({ page }) => {
    const note = await createNote(page, await mySpace(page), unique("Toggle link Mod K"), EXAMPLE);
    const surface = await openEditor(page, note.url);
    await selectTitleWords(page, surface);

    await page.keyboard.press("ControlOrMeta+k");
    const field = toolbar(page).getByRole("textbox", { name: "Link address" });
    await expect(field).toBeFocused();
    await expect(paletteField(page)).toHaveCount(0);

    await field.fill("https://example.com");
    await page.keyboard.press("Enter");
    const summary = surface.locator("details summary").first();
    await expect(summary.locator("a")).toHaveAttribute("href", "https://example.com");
    await expect(summary).toHaveText("Outer words");

    // One undo restores the plain title; one redo brings the link back.
    await page.keyboard.press("ControlOrMeta+z");
    await settle(page);
    await expect(summary.locator("a")).toHaveCount(0);
    await expect(summary).toHaveText("Outer words");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await settle(page);
    await expect(summary.locator("a")).toHaveAttribute("href", "https://example.com");

    const markdown = await save(page, note.documentId);
    expect(markdown).toContain('<summary>Outer <a href="https://example.com">words</a></summary>');
  });
});

test.describe("the reader's summary link", () => {
  test("follows the link without toggling the disclosure, and the keyboard reaches it", async ({ page, context }) => {
    const note = await createNote(page, await mySpace(page), unique("Toggle link reader"), '<details open>\n<summary>Outer <a href="https://example.com">words</a></summary>\n\nBody\n\n</details>\n');
    const shared = await page.request.post(`/api/documents/${note.documentId}/share-links`, { data: { label: "toggle title link", expiresInDays: 1 } });
    expect(shared.status()).toBe(201);
    const { link } = (await shared.json()) as { link: { path: string } };
    await page.goto(link.path);

    const disclosure = page.locator("article details").first();
    const summary = disclosure.locator("summary");
    const anchor = summary.locator("a");
    await expect(summary).toContainText("Outer words");
    await expect(anchor).toHaveAttribute("href", "https://example.com");
    await expect(disclosure).toHaveAttribute("open", "");

    const [popup] = await Promise.all([context.waitForEvent("page"), anchor.click()]);
    await popup.waitForLoadState("domcontentloaded");
    expect(popup.url()).toContain("example.com");
    await popup.close();
    await expect(disclosure).toHaveAttribute("open", "");
    await expect(summary).toContainText("Outer words");

    // The link is in the tab order after the summary, and Enter follows it.
    await summary.focus();
    await page.keyboard.press("Tab");
    await expect(anchor).toBeFocused();
    const [viaKeyboard] = await Promise.all([context.waitForEvent("page"), page.keyboard.press("Enter")]);
    await viaKeyboard.waitForLoadState("domcontentloaded");
    expect(viaKeyboard.url()).toContain("example.com");
    await viaKeyboard.close();
    await expect(disclosure).toHaveAttribute("open", "");
  });
});

test.describe("turning a paragraph with a link into a toggle", () => {
  test("keeps the link in the title through Mod-Alt-7 and the save", async ({ page }) => {
    const note = await createNote(page, await mySpace(page), unique("Toggle link convert"), "See [notes](notes/other.md)");
    const surface = await openEditor(page, note.url);
    await surface.locator("p").first().click();
    await settle(page);
    await page.keyboard.press("ControlOrMeta+Alt+7");
    await settle(page);

    const summary = surface.locator("details summary").first();
    await expect(summary).toHaveText("See notes");
    await expect(summary.locator("a")).toHaveAttribute("href", "notes/other.md");
    const markdown = await save(page, note.documentId);
    expect(markdown).toContain('<summary>See <a href="notes/other.md">notes</a></summary>');
  });
});
