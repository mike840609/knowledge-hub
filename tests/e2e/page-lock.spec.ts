import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

const ROUND_TRIP = { timeout: 15_000 };

async function openNote(page: Page) {
  const workspaceId = await mySpace(page);
  const title = `Lock ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Settled wording." } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  await page.goto(`/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable(ROUND_TRIP);
  return { title, documentId: created.documentId, editor, main: page.locator("main") };
}

const isSave = (documentId: string) => (response: { url(): string; request(): { method(): string } }) =>
  response.url().endsWith(`/api/documents/${documentId}`) && response.request().method() === "PATCH";

test("a page locked from its menu reads only, says who locked it, and edits again once unlocked from the chip", async ({ page }) => {
  const { title, documentId, editor, main } = await openNote(page);

  await main.getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Lock page", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Locked “${title}”. Editing is off until it is unlocked.` })).toBeVisible();

  // The read-only path: no editor, no title field, and the state said first on the meta line.
  const chip = main.getByRole("button", { name: /^Locked by / });
  await expect(chip).toBeVisible(ROUND_TRIP);
  await expect(editor).toHaveCount(0);
  await expect(main.getByRole("textbox", { name: "Title", exact: true })).toHaveCount(0);
  await expect(main.getByText("Settled wording.")).toBeVisible();
  // The server refuses a write whatever the page shows.
  const refused = await page.request.patch(`/api/documents/${documentId}`, { data: { title, markdown: "Sneaked in.", expectedCurrentRevisionId: "00000000-0000-7000-8000-000000000000" } });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error.code).toBe("DOCUMENT_LOCKED");

  // The menu now offers the other way round.
  await main.getByRole("button", { name: "Document actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Unlock page", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Lock page", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Keyboard: the chip is a button; its popover says who and when, and unlocks.
  await chip.focus();
  await page.keyboard.press("Enter");
  const popover = page.getByRole("dialog").filter({ hasText: "Page locked" });
  await expect(popover).toContainText("nobody can edit it until it is unlocked");
  await popover.getByRole("button", { name: "Unlock page" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Unlocked “${title}”.` })).toBeVisible();

  await expect(editor).toBeEditable(ROUND_TRIP);
  await expect(chip).toHaveCount(0);
  const saved = page.waitForResponse(isSave(documentId));
  await editor.fill("Edited after unlocking.");
  expect((await saved).ok()).toBe(true);
});

test("an editor open when the page is locked elsewhere keeps its text, stops taking more, and saves after an unlock", async ({ page }) => {
  const { documentId, editor, main } = await openNote(page);

  // Someone else (another tab, another editor) locks the page while this one is open.
  const locked = await page.request.put(`/api/documents/${documentId}/lock`, { data: { locked: true } });
  expect(locked.ok()).toBe(true);

  const refusedSave = page.waitForResponse(isSave(documentId));
  await editor.fill("Words typed after the lock.");
  expect((await refusedSave).status()).toBe(409);

  await expect(main.getByRole("alert")).toHaveText("This page was locked while you were editing.");
  await expect(main.getByText("Your text is still here and has not been saved. Unlock the page to save it, or download your changes.")).toBeVisible();
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "error");
  // The text is kept, and the editor takes no more of it.
  await expect(editor).toContainText("Words typed after the lock.");
  await expect(editor).toHaveAttribute("contenteditable", "false");
  await expect(main.getByRole("button", { name: "Download my changes" })).toBeVisible();

  const unlocked = await page.request.put(`/api/documents/${documentId}/lock`, { data: { locked: false } });
  expect(unlocked.ok()).toBe(true);
  const retried = page.waitForResponse(isSave(documentId));
  await main.getByRole("button", { name: "Retry save" }).click();
  expect((await retried).ok()).toBe(true);
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await expect(editor).toHaveAttribute("contenteditable", "true");

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toContainText("Words typed after the lock.", ROUND_TRIP);
});
