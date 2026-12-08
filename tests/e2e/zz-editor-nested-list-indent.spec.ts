import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * Batch indent of a list inside a quote, and the block menu on a range narrowed back to one item
 * (`docs/superpowers/specs/2026-12-08-editor-nested-list-range-indent-design.md`).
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

test("the menu acts on the one item a range narrowed back to, not on the quote around it", async ({ page }) => {
  const url = await createNote(page, await mySpace(page), unique("Narrowed range"), "Before\n\n> Intro\n>\n> - A\n> - B\n\nAfter\n");
  const surface = await openEditor(page, url);
  const documentId = new URL(page.url()).pathname.split("/").at(-1)!;
  const exported = () => page.request.get(`/api/documents/${documentId}/export`).then(response => response.text());
  const items = surface.locator("li");
  await expect(items).toHaveCount(2);
  // Shift-click A's grip with the caret in B: the range B..A, anchored on B. Shift-ArrowDown narrows it to B alone.
  await items.nth(1).click();
  await page.waitForTimeout(150);
  await items.nth(0).hover();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: "Move block" }).click({ modifiers: ["Shift"] });
  await expect(surface.locator("li.kh-block-in-range")).toHaveCount(2);
  await page.keyboard.press("Shift+ArrowDown");
  await expect(surface.locator("li.kh-block-in-range")).toHaveCount(0);
  await expect(surface.locator(".ProseMirror-selectednode")).toHaveText("B");

  await page.keyboard.press("Alt+F10");
  await expect(page.getByRole("button", { name: "Add block below" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move block" })).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Block actions", exact: true });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Delete", exact: true }).press("Enter");
  await expect(items).toHaveText(["A"]);
  await expect.poll(exported, ROUND_TRIP).toContain("Before\n\n> Intro\n>\n> - A\n\nAfter");
});
