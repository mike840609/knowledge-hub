import { expect, test } from "./fixtures/test";
import { ROUND_TRIP, composer, createNote, openEditor, unique } from "./fixtures/document-composer";
import { showMarkdown } from "./composer-helpers";

test("a paragraph becomes a toggle, flips open, and folds in the reader", async ({ page }) => {
  const url = await createNote(page, unique("Toggle"), "Fold me\n");
  const surface = await openEditor(page, url);
  // The toolbar follows ProseMirror's selection, read on `selectionchange`; select again if it missed it.
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  for (let attempt = 0; attempt < 3 && !(await toolbar.isVisible()); attempt++) {
    await surface.locator("p").click();
    await page.waitForTimeout(150);
    await surface.locator("p").selectText();
    await page.waitForTimeout(300);
  }
  await expect(toolbar).toBeVisible(ROUND_TRIP);
  // Toggle is an entry of the toolbar's Turn into menu (2026-11-21 list-commands spec, decision 5).
  await toolbar.getByRole("button", { name: /^Turn into/ }).click();
  await toolbar.getByRole("menuitemradio", { name: "Toggle", exact: true }).click();
  const source = await showMarkdown(composer(page));
  await expect.poll(() => source.inputValue(), ROUND_TRIP).toContain("<summary>Fold me</summary>");
  await expect.poll(() => source.inputValue(), ROUND_TRIP).toContain("<details open>");
  await composer(page).getByRole("button", { name: /^Markdown( source)?$/ }).click();
  await expect(surface).toBeVisible();
  await surface.focus();
  await page.keyboard.press("Alt+Enter");
  const folded = await showMarkdown(composer(page));
  await expect.poll(() => folded.inputValue(), ROUND_TRIP).toContain("<details>");
  await composer(page).getByRole("button", { name: /^Markdown( source)?$/ }).click();
  await surface.focus();
  await page.keyboard.press("Alt+Enter");
  const reopened = await showMarkdown(composer(page));
  await expect.poll(() => reopened.inputValue(), ROUND_TRIP).toContain("<details open>");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Content" })).toBeEditable(ROUND_TRIP);
  const summary = page.locator("details summary").filter({ hasText: "Fold me" });
  await expect(summary).toBeVisible();
  await expect(page.locator("details[open]")).toHaveCount(1);
  await summary.click({ position: { x: 5, y: 8 } });
  await expect(page.locator("details[open]")).toHaveCount(0);
  await summary.click({ position: { x: 5, y: 8 } });
  await expect(page.locator("details[open]")).toHaveCount(1);
});
