import { expect, test, type Page } from "./fixtures/test";

// Mirrors scripts/db/seed.ts BROWSER_FIXTURE_IDS.
const QUERY_MASTER_WORKSPACE = "0199f110-0000-7000-8000-000000000001";
const OBSIDIAN_SOURCE = "0199f110-0000-7000-8000-000000000101";
const SOURCE_MANAGED_SOURCE = "0199f110-0000-7000-8000-000000000105";
const SOURCE_MANAGED_DOCUMENT = "0199f110-0000-7000-8000-000000000210";
const ROUND_TRIP = { timeout: 15_000 };

/**
 * A key pressed before hydration reaches no listener. Press, and retry until
 * the page answers, rather than guessing how long hydration takes.
 */
async function pressUntil(page: Page, key: string, answered: () => Promise<void>) {
  await expect(async () => {
    await page.keyboard.press(key);
    await answered();
  }).toPass(ROUND_TRIP);
}

/** `/knowledge/:sourceId` redirects to a document; act once it has landed. */
async function openArchitecture(page: Page) {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/${OBSIDIAN_SOURCE}`);
  await page.getByRole("treeitem", { name: "Architecture", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible(ROUND_TRIP);
}

test("Cmd/Ctrl K opens the palette, and Create has no letter shortcut", async ({ page }) => {
  await openArchitecture(page);
  const field = page.getByRole("combobox", { name: "Search documents and actions" });
  await pressUntil(page, "ControlOrMeta+k", () => expect(field).toBeVisible({ timeout: 1_000 }));
  await expect(field).toHaveValue("");

  const list = page.getByRole("listbox", { name: "Actions and documents" });
  await expect(list.getByRole("option", { name: /Create document/ }).locator("kbd")).toHaveCount(0);
  await expect(list.getByRole("option", { name: /Edit document/ })).toHaveCount(0);
});

test("C does not navigate away from the current document", async ({ page }) => {
  await openArchitecture(page);
  const before = page.url();
  await page.keyboard.press("c");
  expect(page.url()).toBe(before);
});

test("a letter typed into a field stays in the field", async ({ page }) => {
  await openArchitecture(page);
  const before = page.url();
  await page.getByRole("button", { name: "Filter documents and sources" }).click();
  const filter = page.locator("#tree-filter");
  await filter.focus();
  await expect(filter).toHaveAttribute("aria-keyshortcuts", "Escape");
  await page.keyboard.press("c");
  await expect(filter).toHaveValue("c");
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    await filter.dispatchEvent("keydown", { key: "Escape", ...composing });
    await expect(filter).toBeFocused();
    await expect(filter).toHaveValue("c");
  }
  await filter.press("Escape");
  await expect(filter).toHaveCount(0);
  expect(page.url()).toBe(before);
});

test("E leaves the document being read unchanged", async ({ page }) => {
  await openArchitecture(page);
  const before = page.url();
  await page.keyboard.press("e");
  expect(page.url()).toBe(before);
});

test("E does nothing on source-managed content", async ({ page }) => {
  const url = `/w/${QUERY_MASTER_WORKSPACE}/knowledge/${SOURCE_MANAGED_SOURCE}/${SOURCE_MANAGED_DOCUMENT}`;
  await page.goto(url);
  // Prove the shortcuts are live on this page before asserting that E is not.
  const field = page.getByRole("combobox", { name: "Search documents and actions" });
  await pressUntil(page, "ControlOrMeta+k", () => expect(field).toBeVisible({ timeout: 1_000 }));
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);

  await page.keyboard.press("e");
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe(url);
});

/** A note of our own, so saving it cannot disturb another test's fixture. */
async function editOwnNote(page: Page, title: string) {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/new?compose`);
  const field = page.locator("main").getByLabel("Title", { exact: true });
  await expect(field).toBeEditable(ROUND_TRIP);
  await field.fill(title);
  await page.getByRole("button", { name: "Create document", exact: true }).click();
  await expect(page).not.toHaveURL(/\/knowledge\/new(?:\?.*)?$/, ROUND_TRIP);
  const titleField = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(titleField).toHaveValue(title, ROUND_TRIP);
  return titleField;
}

test("⌘Enter saves from inside the editor", async ({ page }) => {
  const titleField = await editOwnNote(page, "Shortcut Save Note");
  await titleField.fill("Saved By Keyboard");
  await titleField.press("ControlOrMeta+Enter");
  await expect(page).not.toHaveURL(/\/edit$/, ROUND_TRIP);
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Saved By Keyboard");
});

test("Esc leaves an unchanged editor", async ({ page }) => {
  const titleField = await editOwnNote(page, "Shortcut Esc Clean Note");
  await titleField.press("Escape");
  await expect(page).not.toHaveURL(/\/edit$/, ROUND_TRIP);
  await expect(titleField).toHaveValue("Shortcut Esc Clean Note");
});

test("Esc never discards a changed draft", async ({ page }) => {
  const titleField = await editOwnNote(page, "Shortcut Esc Dirty Note");
  await titleField.fill("Unsaved change");
  await titleField.press("Escape");
  await page.waitForTimeout(500);
  await expect(page).not.toHaveURL(/\/edit$/);
  await expect(titleField).toHaveValue("Unsaved change");
});

/** The workspace sidebar, its button and its width in each state. */
function navigation(page: Page) {
  const rail = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  return {
    rail,
    collapse: page.getByRole("button", { name: "Collapse navigation" }),
    expand: page.getByRole("button", { name: "Expand navigation" }),
    width: async () => (await rail.boundingBox())?.width ?? 0,
  };
}

test.describe("⌘\\ collapses and expands the navigation", () => {
  test("from anywhere on the page, and the choice is remembered", async ({ page }) => {
    await openArchitecture(page);
    const nav = navigation(page);
    const explorer = page.getByRole("navigation", { name: "Document tree", exact: true });
    await expect(nav.collapse).toHaveAttribute("aria-keyshortcuts", "Meta+\\ Control+\\");
    expect(await nav.width()).toBeGreaterThan(150);
    await expect(explorer).toBeVisible();

    await pressUntil(page, "ControlOrMeta+Backslash", () => expect(nav.expand).toBeVisible({ timeout: 1_000 }));
    await expect.poll(nav.width).toBeLessThan(60);
    await expect(explorer).toBeHidden();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(nav.collapse).toBeVisible();
    await expect.poll(nav.width).toBeGreaterThan(150);
    await expect(explorer).toBeVisible();

    // Collapsed, and reloaded: still collapsed.
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(nav.expand).toBeVisible();
    await page.reload();
    await expect(nav.expand).toBeVisible(ROUND_TRIP);
    await expect.poll(nav.width).toBeLessThan(60);
  });

  test("also while writing, from the title and from the editor, without typing anything", async ({ page }) => {
    await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/new?compose`);
    const form = page.locator("main");
    const title = form.getByLabel("Title", { exact: true });
    await expect(title).toBeEditable(ROUND_TRIP);
    const nav = navigation(page);

    await title.click();
    await pressUntil(page, "ControlOrMeta+Backslash", () => expect(nav.expand).toBeVisible({ timeout: 1_000 }));
    await expect(title).toHaveValue("");

    const surface = form.getByRole("textbox", { name: "Content" });
    await expect(surface).toBeEditable(ROUND_TRIP);
    await surface.click();
    await page.keyboard.type("text");
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(nav.collapse).toBeVisible();
    await expect(surface).toHaveText("text");
  });

  test("the palette lists it with its shortcut, finds it by what people call it, and runs it", async ({ page }) => {
    await openArchitecture(page);
    const nav = navigation(page);
    const field = page.getByRole("combobox", { name: "Search documents and actions" });
    await pressUntil(page, "ControlOrMeta+k", () => expect(field).toBeVisible({ timeout: 1_000 }));
    await field.fill("sidebar");
    const option = page.getByRole("listbox", { name: "Actions and documents" }).getByRole("option", { name: /Toggle navigation/ });
    await expect(option.locator("kbd")).toHaveText("⌘\\");
    await option.click();
    await expect(field).toBeHidden();
    await expect(nav.expand).toBeVisible(ROUND_TRIP);
  });

  test("a dialog that is open keeps the key: the palette does not toggle the page behind it", async ({ page }) => {
    await openArchitecture(page);
    const nav = navigation(page);
    const field = page.getByRole("combobox", { name: "Search documents and actions" });
    await pressUntil(page, "ControlOrMeta+k", () => expect(field).toBeVisible({ timeout: 1_000 }));
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(field).toBeVisible();
    // With the palette open the page behind it is out of the accessibility tree, so look at it once the
    // palette is closed: had the key reached the shell, the navigation would be collapsed by now.
    await page.keyboard.press("Escape");
    await expect(field).toBeHidden();
    await expect(nav.collapse).toBeVisible();
    expect(await nav.width()).toBeGreaterThan(150);
  });

  test("in a window too narrow for the rail, it opens the menu that takes its place", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    // Go to the source and let it land on a document before opening the menu.
    await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/${OBSIDIAN_SOURCE}`);
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible(ROUND_TRIP);
    await pressUntil(page, "ControlOrMeta+Backslash", () => expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible({ timeout: 1_000 }));
  });
});

/** The signed-in user's personal Home, found the way the app finds it. */
async function openPersonalHome(page: Page) {
  const workspaces = await (await page.request.get("/api/workspaces")).json() as { items: { id: string; type: string }[] };
  const personal = workspaces.items.find(item => item.type === "PERSONAL");
  expect(personal, "the e2e user has a personal workspace").toBeTruthy();
  await page.goto(`/w/${personal!.id}/home`);
  await expect(page.getByRole("region", { name: "Recent", exact: true })).toBeVisible(ROUND_TRIP);
  return personal!.id;
}

test("C on Home opens a new note", async ({ page }) => {
  const workspaceId = await openPersonalHome(page);
  await pressUntil(page, "c", () => expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/knowledge/(?:new|[^/]+/[^/?#]+)$`), { timeout: 1_000 }));
  // The note is made at once: the editor opens on it with the caret in its empty title.
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/knowledge/[^/]+/[^/?#]+$`), ROUND_TRIP);
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeFocused(ROUND_TRIP);
});

test("c typed into the palette opened from Home stays in the palette", async ({ page }) => {
  await openPersonalHome(page);
  const before = page.url();
  const field = page.getByRole("combobox", { name: "Search documents and actions" });
  await expect(async () => {
    await page.getByRole("button", { name: "Search articles and notes" }).click();
    await expect(field).toBeVisible({ timeout: 1_000 });
  }).toPass(ROUND_TRIP);
  await page.keyboard.press("c");
  await expect(field).toHaveValue("c");
  expect(page.url()).toBe(before);
});

test("C stops answering once Home is left without a full load", async ({ page }) => {
  await openPersonalHome(page);
  // Prove Home's listener is live before leaving, so its absence afterwards means something.
  await expect(page.getByRole("main").getByRole("link", { name: "Create document" })).toHaveAttribute("aria-keyshortcuts", "C");
  await page.getByRole("complementary", { name: "Workspace navigation", exact: true }).getByRole("link", { name: /^Inbox/ }).click();
  await expect(page).toHaveURL(/\/inbox$/, ROUND_TRIP);
  await page.waitForLoadState("networkidle");
  const before = new URL(page.url()).pathname;
  await page.keyboard.press("c");
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe(before);
});
