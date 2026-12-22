import { expect, test, type Page } from "@playwright/test";
import { STORAGE_KEY } from "../../src/app/demo/workspace";

async function edit(page: Page, body: string) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Markdown", { exact: true }).fill(body);
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Explore demo" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Knowledge Hub" })).toBeVisible();
});

test("warns only while an editor has unsaved changes", async ({ page }) => {
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await warns()).toBe(false);
  await edit(page, "Unsaved text");
  expect(await warns()).toBe(true);
  await save(page);
  expect(await warns()).toBe(false);
  await edit(page, "Another draft");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  expect(await warns()).toBe(false);
});

test("a rejected Back navigation keeps the draft open", async ({ page }) => {
  await edit(page, "Keep this draft");
  // Dismissing the prompt cancels navigation, so there is no new page commit to await.
  const prompt = page.waitForEvent("dialog");
  await page.evaluate(() => history.back());
  const dialog = await prompt;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByLabel("Markdown", { exact: true })).toHaveValue("Keep this draft");
});

test("a later storage failure preserves the last save and warns outside the mobile drawer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await edit(page, "Last saved version");
  await save(page);
  await page.evaluate((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage full", "QuotaExceededError");
      set.call(this, name, value);
    };
  }, STORAGE_KEY);
  await edit(page, "Latest version");
  await save(page);
  await expect(page.getByText("Latest version")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /reload/i })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Last saved version")).toBeVisible();
});

test("the demo resolves local notes without turning pasted app URLs into navigation", async ({ page }) => {
  await edit(page, "[[Launch plan]] [private](/api/documents/example) ![image](/api/documents/image)");
  await save(page);
  const main = page.getByRole("main");
  await expect(main.getByText("private", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "private" })).toHaveCount(0);
  await expect(main.locator("img")).toHaveCount(0);
  await main.getByRole("link", { name: "Launch plan", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
});

test("expiry clears the session even during an edit", async ({ page }) => {
  await page.clock.install();
  await page.reload();
  await edit(page, "Draft at expiry");
  page.on("dialog", (dialog) => dialog.dismiss());
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("saved notes survive refresh only in this tab and exit clears them", async ({ page, context }) => {
  await edit(page, "Private local edit");
  await save(page);
  await page.reload();
  await expect(page.getByText("Private local edit")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/demo");
  await expect(other.getByRole("heading", { name: "Start exploring" })).toBeVisible();
  await expect(other.getByText("Private local edit")).toHaveCount(0);
  expect((await page.request.get("/api/documents/example")).status()).toBe(401);
  await page.getByRole("button", { name: "Exit demo" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Exit demo" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("a new note is searchable and linked from the reader and the graph", async ({ page }) => {
  await page.getByRole("button", { name: "New document" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Field guide");
  await page.getByLabel("Markdown", { exact: true }).fill("Review the [[Launch plan]] before sunset.");
  await save(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeVisible();
  await main.getByRole("link", { name: "Launch plan", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  await page.getByRole("link", { name: "Field guide", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Demo workspace" });
  await nav.getByRole("button", { name: "Knowledge graph" }).click();
  await main.getByRole("link", { name: /^Launch plan,/ }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  const search = nav.getByRole("searchbox");
  await search.fill("sunset");
  await expect(nav.getByRole("button", { name: "Team handbook" })).toHaveCount(0);
  await search.press("Enter");
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeVisible();
});
