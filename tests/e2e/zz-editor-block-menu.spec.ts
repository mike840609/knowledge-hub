import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * The block actions menu on `Mod-/`, and batch indent of a list inside a quote
 * (`docs/superpowers/specs/2026-12-08-editor-block-menu-nested-indent-design.md`).
 * Both act through the rendered editor, so what is saved is read back.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const composer = (page: Page) => page.locator("main");

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`;
}

async function openEditor(page: Page, documentUrl: string) {
  await page.goto(documentUrl);
  const surface = composer(page).getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  return surface;
}

async function save(page: Page) {
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const documentId = new URL(page.url()).pathname.split("/").at(-1);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

test("Mod-/ opens the block actions menu at the caret and the source button still toggles Markdown", async ({ page }) => {
  const url = await createNote(page, await mySpace(page), unique("Block menu"), "Start\n\nSecond paragraph.");
  const surface = await openEditor(page, url);
  await surface.locator("p").last().click();
  await page.keyboard.press("End");
  await page.waitForTimeout(150);

  await page.keyboard.press("Control+/");
  const menu = page.getByRole("menu", { name: "Block actions" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Turn into", exact: true })).toBeFocused();
  // The slash was taken with the key, not typed into the paragraph.
  await expect(surface.locator("p").last()).toHaveText("Second paragraph.");
  // The open menu owns the key: it does not switch to the source behind it.
  await page.keyboard.press("Control+/");
  await expect(menu).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Markdown" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // The toolbar button is still the source's, and Mod-/ still returns from the source field.
  await page.getByRole("button", { name: "Markdown source" }).click();
  const source = page.getByRole("textbox", { name: "Markdown" });
  await expect(source).toBeFocused();
  await source.press("ControlOrMeta+/");
  await expect(composer(page).getByRole("textbox", { name: "Content" })).toBeFocused();
  await expect(source).toHaveCount(0);
  expect(await save(page)).toContain("Second paragraph.");
});

test("batch-indents a list inside a quote, keeping the range and one undo step", async ({ page }) => {
  const url = await createNote(page, await mySpace(page), unique("Quote indent"), "> Intro\n>\n> - A\n> - B\n> - C\n");
  const surface = await openEditor(page, url);
  const documentId = new URL(page.url()).pathname.split("/").at(-1)!;
  const exported = () => page.request.get(`/api/documents/${documentId}/export`).then(response => response.text());
  const items = surface.locator("li");
  await expect(items).toHaveCount(3);
  await items.nth(1).click();
  await page.waitForTimeout(150);
  // Shift-click the third item's grip: the range runs from the caret to it (mouse block-range spec).
  await items.nth(2).hover();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: "Move block" }).click({ modifiers: ["Shift"] });
  await expect(surface.locator("li.kh-block-in-range")).toHaveCount(2);

  // The shift-click returned focus to the text, hiding the gutter: point at the item again to reopen it.
  await items.nth(2).hover();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: "Move block" }).click();
  const menu = page.getByRole("menu", { name: "Block actions, 2 blocks" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Outdent", exact: true })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Indent", exact: true }).click();
  await expect(items.nth(0).locator("ul > li")).toHaveCount(2);
  await expect.poll(exported, ROUND_TRIP).toContain("> - A\n>   - B\n>   - C");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(items).toHaveCount(3);
  await expect.poll(exported, ROUND_TRIP).toContain("> - A\n> - B\n> - C");
});
