import { expect, test } from "./fixtures/test";
import { toast } from "./fixtures/organize";
import { openPalette } from "./fixtures/palette";

// Mirrors scripts/db/seed.ts BROWSER_FIXTURE_IDS.
const QUERY_MASTER_WORKSPACE = "0199f110-0000-7000-8000-000000000001";
const OBSIDIAN_SOURCE = "0199f110-0000-7000-8000-000000000101";
const KNOWLEDGE = `/w/${QUERY_MASTER_WORKSPACE}/knowledge/${OBSIDIAN_SOURCE}`;

/**
 * One registry, three surfaces. What is asserted here is not that a menu
 * opens, but that the same availability rules reach every opening of it: a
 * row's `⋯` button, a right-click, and `⌘K`.
 */

async function expandVault(page: import("@playwright/test").Page) {
  const header = page.getByRole("button", { name: "Vendor Compliance Vault", exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
}

/** A menu stays mounted through its closing transition; the next one must not overlap it. */
async function closeMenu(page: import("@playwright/test").Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** `/knowledge/:sourceId` redirects to a document; act only once it has landed. */
async function openTree(page: import("@playwright/test").Page) {
  await page.goto(KNOWLEDGE);
  await expect(page.getByRole("treeitem", { name: "Architecture", exact: true })).toBeVisible();
  await page.waitForURL(/\/knowledge\/[^/]+\/[^/]+$/);
}

test("a row's actions open by right-click and by its button, with the same items", async ({ page }) => {
  await openTree(page);
  const row = page.getByRole("treeitem", { name: "Architecture", exact: true });

  await row.click({ button: "right" });
  const contextMenu = page.getByRole("menu");
  await expect(contextMenu.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await expect(contextMenu.getByRole("menuitem", { name: "Edit document" })).toHaveCount(0);
  await expect(contextMenu.getByRole("menuitem", { name: "Add to favorites" })).toBeVisible();
  await closeMenu(page);

  // Right-click is the shortcut; the button is the door that keyboard and
  // touch users can find.
  await row.hover();
  await page.getByRole("button", { name: "Actions for Architecture" }).click();
  const buttonMenu = page.getByRole("menu");
  await expect(buttonMenu.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await expect(buttonMenu.getByRole("menuitem", { name: "Edit document" })).toHaveCount(0);
  await expect(buttonMenu.getByRole("menuitem", { name: "Add to favorites" })).toBeVisible();
});

test("source-managed content offers no Edit, however capable the caller", async ({ page }) => {
  await openTree(page);
  await expandVault(page);

  // Neither ownership type needs a separate Edit entry.
  await page.getByRole("treeitem", { name: "Architecture", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Edit document" })).toHaveCount(0);
  await closeMenu(page);

  await page.getByRole("treeitem", { name: "Compliance Policy", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Edit document" })).toHaveCount(0);
  // The row is the link that opens the document, so the menu does not repeat it.
  await expect(page.getByRole("menuitem", { name: "Open document" })).toHaveCount(0);
});

test("directly editable documents omit Edit from the palette and leave E unbound", async ({ page }) => {
  await openTree(page);
  await openPalette(page);
  await expect(page.getByRole("option", { name: "Edit document", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const before = page.url();
  const row = page.getByRole("treeitem", { name: "Architecture", exact: true });
  await row.focus();
  await page.keyboard.press("e");
  await expect(row).toBeFocused();
  expect(page.url()).toBe(before);
});

test("the palette searches on the first character without waiting out the typing pause, and a burst is one request", async ({ page }) => {
  await openTree(page);
  const field = await openPalette(page);
  // Timed inside the page: Playwright's own round trip would swamp a 180ms window.
  await page.evaluate(() => {
    const w = window as unknown as { __input: number; __fetches: number[] };
    w.__fetches = [];
    const original = window.fetch;
    window.fetch = (...args) => {
      if (String(args[0]).includes("quick-search")) w.__fetches.push(performance.now());
      return original(...args);
    };
    document.addEventListener("input", () => { w.__input = performance.now(); }, true);
  });

  await field.pressSequentially("a");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __fetches: number[] }).__fetches.length)).toBe(1);
  const firstDelay = await page.evaluate(() => {
    const w = window as unknown as { __input: number; __fetches: number[] };
    return w.__fetches[0]! - w.__input;
  });
  expect(firstDelay).toBeLessThan(100);

  // Later characters are still debounced: three typed together make one more request, not three.
  await field.pressSequentially("bcd", { delay: 20 });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __fetches: number[] }).__fetches.length)).toBe(2);
});

test("the palette offers actions as well as documents, and keeps the keyboard over both", async ({ page }) => {
  await openTree(page);
  // A single ⌘K pressed before hydration reaches no listener, and the page can look finished well
  // before it is; openPalette presses again until the palette answers.
  await openPalette(page);

  const field = page.getByRole("combobox", { name: "Search documents and actions" });
  await expect(field).toBeFocused();
  const list = page.getByRole("listbox", { name: "Actions and documents" });
  await expect(list.getByRole("option", { name: "Go to Sources" })).toBeVisible();
  await expect(list.getByRole("option", { name: "Create document" })).toBeVisible();

  // The active row is the first one, and arrow keys move over the merged list.
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");

  await field.fill("sources");
  await expect(list.getByRole("option", { name: "Go to Sources" })).toBeVisible();
  // While the search is in flight the row is on screen but not the active target; wait for the answer to
  // settle, or Enter runs the full search instead of the command the reader can see.
  await expect(list.getByRole("option", { name: "Go to Sources" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/w/${QUERY_MASTER_WORKSPACE}/sources`));
});

test("favouriting from the row menu reaches the sidebar without a reload", async ({ page }) => {
  await openTree(page);
  const row = page.getByRole("treeitem", { name: "Runbooks", exact: true });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to favorites" }).click();

  await page.getByRole("button", { name: "Favorite documents", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /Runbooks/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // And the registry now offers the inverse, because the target's state changed.
  await row.click({ button: "right" });
  const remove = page.getByRole("menuitem", { name: "Remove from favorites" });
  await expect(remove).toBeVisible();
  // The next browser context shares the account, including saved favorites.
  const removed = page.waitForResponse(response =>
    response.url().endsWith("/personal") && response.request().method() === "PUT" &&
    response.request().postDataJSON().value === null);
  await remove.click();
  expect((await removed).ok()).toBe(true);
});

/**
 * The row menu replaced the browser's own right-click menu on a link, and that
 * menu offered "Open in new tab" and "Copy link address". These assert the
 * replacement does what those did, not merely that it lists them.
 */
test("Open in new tab opens the document in a new tab and leaves this one alone", async ({ page, context }) => {
  await openTree(page);
  const here = page.url();
  const row = page.getByRole("treeitem", { name: "Runbooks", exact: true });
  const href = await row.getByRole("link").getAttribute("href");

  await row.click({ button: "right" });
  const [opened] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("menuitem", { name: "Open in new tab" }).click(),
  ]);
  await opened.waitForLoadState();
  expect(new URL(opened.url()).pathname).toBe(href);
  expect(page.url()).toBe(here);
});

test("Copy link puts the document's full URL on the clipboard and says so", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openTree(page);
  const row = page.getByRole("treeitem", { name: "Runbooks", exact: true });
  const href = await row.getByRole("link").getAttribute("href");

  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy private link" }).click();

  // Not a bare `getByRole("status")`: the document skeleton is a status too, and is still on screen when the page is slow.
  await expect(toast(page, "Link copied.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(new URL(href!, baseURL).toString());
});
