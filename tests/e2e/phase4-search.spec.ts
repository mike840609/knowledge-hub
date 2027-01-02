import { expect, test } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { openPalette } from "./fixtures/palette";

// Mirrors scripts/db/seed.ts BROWSER_FIXTURES / BROWSER_FIXTURE_IDS.
const QUERY_MASTER_WORKSPACE = "0199f110-0000-7000-8000-000000000001";
const RESTRICTED_WORKSPACE = "0199f110-0000-7000-8000-000000000003";
const SEARCH_TITLE = "請假流程 SWFP Leave Policy";
const RESTRICTED_BODY_NEEDLE = "restricted-secret-body-9f31";

test("finds a mixed Chinese/English document and opens it", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge`);
  await page.getByRole("button", { name: "Search ⌘K" }).click();
  await page.getByRole("combobox", { name: "Search documents" }).fill("請假");

  const hit = page.getByRole("option", { name: new RegExp(SEARCH_TITLE) });
  await expect(hit).toBeVisible();
  await expect(hit.locator("mark").first()).toHaveText("請假");
  await hit.click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(SEARCH_TITLE);
});

test("never returns content from a workspace without membership", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=${encodeURIComponent(RESTRICTED_BODY_NEEDLE)}&scope=all`);
  await expect(page.getByText("No results", { exact: false })).toBeVisible();
  await expect(page.getByText(RESTRICTED_BODY_NEEDLE)).toHaveCount(0);
});

test("returns 404 for a workspace the caller cannot access", async ({ page }) => {
  const response = await page.goto(`/w/${RESTRICTED_WORKSPACE}/search?q=anything`);
  expect(response?.status()).toBe(404);
});

test("shows an empty state when nothing matches", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=zzzznomatchzzzz`);
  await expect(page.getByText("No results", { exact: false })).toBeVisible();
});

test("keeps archived mode on result links", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=${encodeURIComponent("請假")}&archived=1`);
  // The persistent sidebar can show the same document without search filters.
  const result = page.locator("a[data-search-result]").filter({ hasText: SEARCH_TITLE });
  await expect(result).toHaveAttribute("href", /[?&]includeArchived=true(?:&|$)/);
});

test("moves through results with the keyboard", async ({ page }) => {
  // "Query Master" appears in both the Architecture and Runbooks fixtures, so
  // there is more than one row to move between.
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=${encodeURIComponent("Query Master")}`);
  const results = page.locator("a[data-search-result]");
  expect(await results.count()).toBeGreaterThan(1);

  const query = page.locator("#search-q");
  await query.focus();

  // The field and the list behave as one control: down enters, up leaves.
  await page.keyboard.press("ArrowDown");
  await expect(results.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(results.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(results.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(query).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await expect(results.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(results.first()).toBeFocused();
});

test("opens the focused result with Enter", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=${encodeURIComponent("Query Master")}`);
  await page.locator("#search-q").focus();
  await page.keyboard.press("ArrowDown");
  const href = await page.locator("a[data-search-result]").first().getAttribute("href");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("searches as the reader types, and a filter change searches too", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search`);
  // Wait until the live-search listeners are attached before typing.
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  await page.locator("#search-q").fill("Query Master");
  await expect(page).toHaveURL(/[?&]q=Query\+Master(&|$)/);
  await expect(page.locator("a[data-search-result]").first()).toBeVisible();
  await expect(page.locator("#search-q")).toBeFocused();

  await expect(page.getByRole("combobox", { name: "Scope" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Source" }).selectOption({ label: "Obsidian Wiki" });
  await expect(page).toHaveURL(/[?&]source=0199f110-0000-7000-8000-000000000101/);
  await expect(page).toHaveURL(/[?&]q=Query\+Master(&|$)/);
});

test("a filter opens in a panel under its button, and a removed one stays removed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=Query&path=docs`);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  const details = page.locator("form[role=search] details").filter({ hasText: "Path" });
  await expect(details).not.toHaveAttribute("open");
  await expect(page.getByRole("link", { name: "Remove filter Path: docs" })).toBeVisible();
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  await page.getByLabel("Path", { exact: true }).fill("guides");
  await expect(page).toHaveURL(/[?&]path=guides(&|$)/);
  await expect(details).toHaveAttribute("open", "");
  // On a phone the panel stays inside the screen, whichever button opened it.
  const panel = (await page.getByLabel("Path", { exact: true }).locator("xpath=ancestor::div[1]").boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await expect(details).not.toHaveAttribute("open");
  await expect(details.locator("summary")).toBeFocused();

  // Enter applies at once and closes the panel.
  await page.keyboard.press("Enter");
  await page.getByLabel("Path", { exact: true }).fill("handbook");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/[?&]path=handbook(&|$)/);
  await expect(details).not.toHaveAttribute("open");

  await page.getByRole("link", { name: "Remove filter Path: handbook" }).click();
  await expect(page).not.toHaveURL(/[?&]path=/);
  await page.locator("#search-q").fill("Query Master");
  await expect(page).toHaveURL(/[?&]q=Query\+Master(&|$)/);
  await expect(page).not.toHaveURL(/[?&]path=/);
});

test("words typed before a removed filter's page arrives are kept, and the filter stays removed", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=Query&path=docs`);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  // A slow answer: the words are typed while the chip's page is on its way.
  await page.route((url) => url.pathname.endsWith("/search") && url.searchParams.has("_rsc"), async (route) => {
    await new Promise((done) => setTimeout(done, 600));
    await route.continue();
  });
  await page.getByRole("link", { name: "Remove filter Path: docs" }).click();
  await page.locator("#search-q").fill("Query Master");
  await expect(page).toHaveURL(/[?&]q=Query\+Master(&|$)/);
  await expect(page).not.toHaveURL(/[?&]path=/);
  await expect(page.locator("#search-q")).toHaveValue("Query Master");
});

for (const width of [640, 768]) test(`every filter panel stays inside a ${width}px window`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/search?q=Query`);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  // As wide as the two lists get, which is what a long source name does.
  await page.addStyleTag({ content: 'form[role=search] select[name=scope], form[role=search] select[name=source] { width: 11rem }' });
  for (const name of ["Updated", "Path", "Display"]) {
    const details = page.locator("form[role=search] details").filter({ has: page.locator("summary", { hasText: name }) });
    await details.locator("summary").click();
    await expect.poll(async () => {
      const box = (await details.locator("> div").boundingBox())!;
      return box.x >= 0 && box.x + box.width <= width;
    }).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // An open panel can cover a button that wrapped to the next line, as any popover does.
    await page.keyboard.press("Escape");
  }
});

test("without JavaScript the search form submits as a GET on Enter", async ({ browser }) => {
  const context = await browser.newContext();
  const unhydrated = await context.newPage();
  try {
    // Blocking the framework chunks keeps React from hydrating while the
    // streamed page still assembles (see phase5-authoring for why not
    // javaScriptEnabled: false).
    await unhydrated.route("**/_next/static/chunks/**", (route) => route.abort());
    await unhydrated.goto(`/w/${QUERY_MASTER_WORKSPACE}/search`);
    await unhydrated.locator("#search-q").fill("Query Master");
    await unhydrated.keyboard.press("Enter");
    await expect(unhydrated).toHaveURL(/[?&]q=Query\+Master(&|$)/);
    await expect(unhydrated.locator("a[data-search-result]").first()).toBeVisible();
  } finally {
    await context.close();
  }
});


test("quick search opens a matching document by keyboard and labels copies by folder", async ({ page }) => {
  const workspaceId = await personalWorkspaceId(page);
  const { base, document } = mySpacePaths(workspaceId);
  const api = `/api/workspaces/${workspaceId}`;
  const stamp = Date.now();
  const title = `Roadmap ${stamp}`;
  const folderNames = [`Design handbook ${stamp}`, `Engineering handbook ${stamp}`] as const;
  const notes: string[] = [];
  for (const name of folderNames) {
    const folder = await page.request.post(`${api}/folders`, { data: { name, parentId: null } });
    expect(folder.ok()).toBe(true);
    const { treeNodeId } = await folder.json();
    const response = await page.request.post(`${api}/documents`, {
      data: { title, parentId: treeNodeId, markdown: "Planning notes." },
    });
    expect(response.ok()).toBe(true);
    const { sourceId, documentId } = await response.json();
    notes.push(document({ sourceId, documentId }));
  }

  await page.goto(notes[0]);
  await page.getByRole("button", { name: "Search ⌘K" }).click();
  const palette = page.getByRole("dialog", { name: "Search and actions" });
  await palette.getByRole("combobox").fill(title);
  const design = palette.getByRole("option").filter({ hasText: folderNames[0] });
  const engineering = palette.getByRole("option").filter({ hasText: folderNames[1] });
  const roundTrip = { timeout: 15_000 };
  await expect(design).toBeVisible(roundTrip);
  await expect(engineering).toBeVisible(roundTrip);
  await expect(palette.getByRole("option", { selected: true })).toContainText("handbook");
  if (await engineering.getAttribute("aria-selected") !== "true") await page.keyboard.press("ArrowDown");
  await expect(engineering).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(notes[1] + "$"), roundTrip);

  await page.goto(`${base}/search?q=${encodeURIComponent(title)}`);
  const rows = page.locator("[data-search-result]");
  await expect(rows.filter({ hasText: "Design handbook" })).toBeVisible(roundTrip);
  await expect(rows.filter({ hasText: "Engineering handbook" })).toBeVisible(roundTrip);
});

test("quick search keeps an exact title ahead of document commands and follows keyboard selection", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const workspace = await personalWorkspaceId(page);
  const paths = mySpacePaths(workspace);
  async function create(title: string) {
    const response = await page.request.post(`/api/workspaces/${workspace}/documents`, {
      data: { title, markdown: "A sample policy." },
    });
    expect(response.ok()).toBe(true);
    return await response.json() as { sourceId: string; documentId: string };
  }
  const policy = await create("請假規定");
  const share = await create("Share");
  await page.goto(paths.document(policy));
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("請假規定");
  const field = await openPalette(page);
  const list = page.getByRole("listbox", { name: "Actions and documents" });
  const active = list.getByRole("option", { selected: true });
  await field.fill("請假規定");
  await expect(active.locator("mark").first()).toHaveText("請假規定");
  await field.clear();
  await expect(list).toHaveAttribute("aria-busy", "false");
  for (let step = 0; step < 10; step++) await field.press("ArrowDown");
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(list.getByRole("option").first()).not.toBeInViewport();
  const selected = await active.getAttribute("id");
  await field.press("Space");
  await expect(field).toHaveValue(" ");
  await expect(field).toHaveAttribute("aria-activedescendant", selected!);
  await expect(active).toBeInViewport({ ratio: 1 });

  await field.fill("Share");
  await expect(list.getByRole("option", { name: "Copy private link" })).toBeVisible();
  await expect(active.locator("mark").first()).toHaveText("Share");
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(field).toBeFocused();
  await field.press("Enter");
  await expect(page).toHaveURL(paths.document(share), { timeout: 15_000 });
});

test("quick search keeps the default option visible below long recent searches on short screens", async ({ page }) => {
  const paths = mySpacePaths(await personalWorkspaceId(page));
  await page.goto(paths.home);
  const input = await openPalette(page);
  const dialog = page.getByRole("dialog", { name: "Search and actions" });
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new CustomEvent("kh:search-used", { detail: `Long recent search for the annual planning meeting ${i}` }));
    }
  });
  const searches = dialog.getByRole("group", { name: "Recent searches" });
  await expect(searches.getByRole("button", { name: /^Remove search:/ })).toHaveCount(5);
  const active = dialog.getByRole("option", { selected: true });
  for (const viewport of [{ width: 390, height: 320 }, { width: 1280, height: 400 }]) {
    await page.setViewportSize(viewport);
    await expect(active).toBeInViewport({ ratio: 1 });
    await input.press("Escape");
    await expect(dialog).toBeHidden();
    await openPalette(page);
    await expect(active).toBeInViewport({ ratio: 1 });
  }
});

test("a desktop preview leaves the search and keyboard position intact", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  const path = `/w/${QUERY_MASTER_WORKSPACE}/search?q=${encodeURIComponent("Query Master")}&sort=newest`;
  await page.goto(path);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  const search = page.url();
  const results = page.getByRole("list", { name: "Search results" });
  const rows = results.getByRole("link");
  const query = page.locator("#search-q");
  await query.press("Shift+ArrowDown");
  await expect(query).toBeFocused();
  await query.press("ArrowDown");
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press("Alt+Enter");
  const preview = page.getByTestId("side-peek");
  const close = preview.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused({ timeout: 15_000 });
  await expect(preview).toContainText("Query Master", { timeout: 15_000 });
  expect(page.url()).toBe(search);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(rows.first()).toBeFocused();

  const second = results.getByRole("button", { name: /^Open in side peek:/ }).nth(1);
  await rows.nth(1).hover();
  await second.click();
  await expect(close).toBeFocused({ timeout: 15_000 });
  await expect(preview).toContainText("Query Master", { timeout: 15_000 });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole("separator", { name: "Sidebar width" }).press("End");
  await page.getByRole("search").locator("summary").filter({ hasText: "Path" }).click();
  const panel = page.locator("#search-path");
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect.poll(() => page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await expect(preview).toBeVisible();
  await close.click();
  await expect(second).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(rows.first()).toBeFocused();
  expect(page.url()).toBe(search);
  await expect(query).toHaveValue("Query Master");
});
