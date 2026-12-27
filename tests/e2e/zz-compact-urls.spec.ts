import { spawn } from "node:child_process";
import { urlCode, compactSharePath } from "../fixtures/url";
import { expect, test, type APIRequestContext } from "./fixtures/test";
import { compactOrigin } from "./fixtures/compact-urls";
import { recordedAsRecent } from "./fixtures/my-space";
import { revealAppendedNote } from "./fixtures/organize";

test.use({ baseURL: compactOrigin() });

async function note(request: APIRequestContext) {
  const workspaceId = (await (await request.get("/api/workspaces")).json()).items[0].id;
  const title = `Personal URL ${crypto.randomUUID()}`;
  const response = await request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "## Instructions\n\nHome screen instructions" } });
  expect(response.ok()).toBe(true);
  const { documentId, sourceId } = await response.json();
  return { title, documentId, workspaceId, sourceId, path: `/d/${urlCode(documentId)}`, old: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}

test("private links stay short on reload, preserve old bookmarks and keep the active note in the tree", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const doc = await note(request);
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(page).toHaveTitle("Home · Knowledge Hub");
  const explorer = page.getByRole("complementary", { name: "Knowledge explorer" });
  const link = await revealAppendedNote(explorer, doc.title);
  await expect(link).toHaveAttribute("href", doc.path);
  await link.click();
  await expect(page).toHaveURL(doc.path);
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(doc.title);
  await recordedAsRecent(page, doc.documentId);
  await page.reload();
  await expect(page).toHaveURL(doc.path);
  const row = explorer.getByRole("treeitem", { name: doc.title, exact: true });
  await expect(row).toHaveAttribute("aria-current", "page");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy private link", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(compactOrigin() + doc.path);
  await page.goto(doc.old + "?revision=1&graph=2#instructions");
  await expect(page).toHaveURL(doc.path + "?revision=1&graph=2#instructions");
  await expect(page.getByText("Home screen instructions", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(doc.path);
  const denied = await page.goto(doc.old.replace(doc.sourceId, crypto.randomUUID()));
  expect(denied?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("Home screen instructions")).toHaveCount(0);
});

test("copying the displayed revision or archived document reopens that view", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const doc = await note(request);
  const copyView = async (expected: string) => {
    await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Copy private link", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(compactOrigin() + expected);
    await page.goto(await page.evaluate(() => navigator.clipboard.readText()));
    await expect(page.getByText("Home screen instructions", { exact: true })).toBeVisible();
  };
  await page.goto(doc.old + "/edit?revision=1#instructions");
  await expect(page).toHaveURL(doc.path + "?revision=1#instructions");
  await copyView(doc.path + "?revision=1");
  expect((await request.post(`/api/documents/${doc.documentId}/archive`)).ok()).toBe(true);
  await page.goto(doc.path + "?includeArchived=true");
  await copyView(doc.path + "?includeArchived=true");
});

test("the same document grant works in both spellings and revocation disables both", async ({ page, request }) => {
  const doc = await note(request);
  const linksPath = `/api/documents/${doc.documentId}/share-links`;
  // Full-page navigations can take as long as the server's idle connection timeout.
  // Close the fixture connection before each one so the next count uses a fresh socket.
  const headers = { Connection: "close" };
  const response = await request.post(linksPath, { headers, data: { label: "A reader" } });
  expect(response.ok()).toBe(true);
  const { link } = await response.json();
  const expectViews = async (totalViews: number) => {
    const listing = await request.get(linksPath, { headers });
    expect(listing.ok()).toBe(true);
    expect((await listing.json()).links).toMatchObject([{ id: link.id, totalViews }]);
  };
  const path = compactSharePath(link.path);
  await page.goto(doc.path);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable();
  await page.locator("main").getByRole("button", { name: "Share link…" }).click();
  const dialog = page.getByRole("dialog", { name: "Share link" });
  await expect(dialog).toContainText("This link shares only this document.");
  await dialog.locator("summary").first().click();
  await expect(dialog.getByRole("textbox", { name: "Link for A reader" })).toHaveValue(compactOrigin() + path);
  await expect(dialog.getByRole("button", { name: "Copy share link" })).toBeVisible();
  for (const address of [link.path, path]) {
    const shared = await page.goto(address);
    expect(shared?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.getByRole("article")).toContainText("Home screen instructions");
    await expect(page.getByRole("link", { name: "Open in Knowledge Hub", exact: true })).toHaveAttribute("href", path + "/open");
  }
  await expectViews(2);
  await page.getByRole("link", { name: "Open in Knowledge Hub", exact: true }).click();
  await expect(page).toHaveURL(doc.path);
  const hubPath = "/shares/" + path.slice(3);
  const legacyHub = `/w/${doc.workspaceId}/shares/${link.path.slice(3)}`;
  const reader = await page.goto(legacyHub);
  await expect(page).toHaveURL(hubPath);
  expect(reader?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("article")).toContainText("Home screen instructions");
  await expectViews(3);
  const other = await request.post(linksPath, { data: { label: "Another reader" } });
  const otherPath = compactSharePath((await other.json()).link.path);
  expect(otherPath).not.toBe(path);
  expect((await request.get(path + "?d=" + urlCode(doc.documentId))).status()).toBe(404);
  expect((await request.post(`/api/share-links/${link.id}/revoke`)).ok()).toBe(true);
  expect((await request.get(otherPath)).ok()).toBe(true);
  for (const address of [link.path, path, legacyHub, hubPath]) expect((await request.get(address)).status()).toBe(404);
});

test("personal navigation keeps the Sources modal, desktop history and direct import route", async ({ page }) => {
  await page.goto("/sources");
  const surface = page.getByRole("main");
  const link = surface.getByRole("link", { name: "Import folder", exact: true }).first();
  await expect(link).toHaveAttribute("href", "/sources/import");
  await link.click();
  const modal = page.getByRole("dialog", { name: "Import folder", exact: true });
  await expect(modal).toBeVisible();
  await expect(page).toHaveURL("/sources/import");
  await page.goBack();
  await expect(page).toHaveURL("/sources");
  await expect(modal).toBeHidden();
  await page.goto("/sources/import");
  await expect(page.getByRole("heading", { level: 1, name: "Import folder", exact: true })).toBeVisible();
  await expect(modal).toHaveCount(0);
});

test("rollback keeps issued links readable and produces scoped editor links on the same build", async ({ page, request, context }) => {
  test.setTimeout(60_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const doc = await note(request);
  const created = await request.post(`/api/documents/${doc.documentId}/share-links`, { data: { label: "An earlier grant" } });
  expect(created.ok()).toBe(true);
  const { link } = await created.json();
  const port = String(Number(process.env.KM_E2E_PORT ?? "3101") + 57);
  const origin = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port], {
    env: { ...process.env, PORT: port, NODE_ENV: "production", KM_IDENTITY_PROVIDER: "local",
      KM_COMPACT_URLS_ENABLED: "false" },
    stdio: "inherit",
  });
  try {
    await expect.poll(() => fetch(origin, { redirect: "manual" }).then(response => response.status, () => 0), { timeout: 30_000 }).toBe(307);
    await page.goto(origin + "/?includeArchived=true");
    await expect(page).toHaveURL(origin + `/w/${doc.workspaceId}/home?includeArchived=true`);
    const explorer = page.getByRole("complementary", { name: "Knowledge explorer" });
    const noteLink = await revealAppendedNote(explorer, doc.title);
    await expect(noteLink).toHaveAttribute("href", doc.old + "?includeArchived=true");
    await page.goto(origin + doc.path);
    const editor = page.getByRole("textbox", { name: "Content", exact: true });
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await expect(editor).toBeEditable();
    const openBlockMenu = async () => {
      // Stay on the selected block while the gutter moves from the previous paragraph.
      await page.keyboard.press("Alt+F10");
      await expect(page.getByRole("button", { name: "Add block below" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name: "Move block" })).toBeFocused();
      await page.keyboard.press("Enter");
    };
    const paragraph = editor.getByText("Home screen instructions", { exact: true });
    // The editor takes in a click a moment after the browser moves the caret. A key pressed within that moment,
    // faster than a person can, still acts on the block before.
    const caretIn = async (block: typeof paragraph) => {
      await block.click();
      await page.waitForTimeout(100);
    };
    await caretIn(paragraph);
    await caretIn(editor.getByText("Instructions", { exact: true }));
    await openBlockMenu();
    await page.getByRole("menuitem", { name: "Copy link to heading", exact: true }).click();
    await expect.poll(clipboard).toBe(origin + doc.old + "#instructions");
    // Home and End do not move the caret on macOS; a triple click selects the paragraph everywhere.
    await paragraph.click({ clickCount: 3 });
    await page.getByRole("button", { name: "Agent tools" }).click();
    await page.getByRole("button", { name: "Copy with context" }).click();
    await expect.poll(clipboard).toContain(origin + doc.old + "\n\nHome screen instructions");
    await page.keyboard.press("Escape");
    await caretIn(paragraph);
    await openBlockMenu();
    await page.getByRole("menuitem", { name: "Copy link to block", exact: true }).click();
    await expect.poll(clipboard).toMatch(/#kh-block-[0-9a-f-]{36}$/);
    expect(new URL(await clipboard()).pathname).toBe(doc.old);

    for (const path of [link.path, compactSharePath(link.path)]) {
      await page.goto(origin + path);
      await expect(page.getByRole("article")).toContainText("Home screen instructions");
      await expect(page.getByRole("link", { name: "Open in Knowledge Hub", exact: true })).toHaveAttribute("href", link.path + "/open");
    }
  } finally {
    server.kill("SIGTERM");
  }
});

for (const width of [1440, 390]) {
  test(`opening a note over a slow connection shows its skeleton at once: ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const start = await note(request);
    const destination = await note(request);
    let prefetched = false;
    page.on("response", response => {
      if (new URL(response.url()).pathname === destination.path && response.request().headers()["next-router-prefetch"]) prefetched = true;
    });
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    // Hold the navigation only. The prefetched loading boundary is what the click has to show.
    await page.route(`**${destination.path}?*`, async route => {
      if (!route.request().headers()["next-router-prefetch"]) await held;
      await route.continue();
    });
    await page.goto(start.path);
    const title = page.getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toHaveValue(start.title);
    if (width < 1024) await page.getByRole("button", { name: /^Open menu/ }).click();
    const explorer = width < 1024 ? page.getByRole("dialog") : page.getByRole("complementary", { name: "Knowledge explorer" });
    const link = await revealAppendedNote(explorer, destination.title);
    if (width < 1024) await link.scrollIntoViewIfNeeded();
    else await link.hover();
    await expect.poll(() => prefetched, { timeout: 15_000 }).toBe(true);
    await link.click();
    await expect(page.getByRole("status").filter({ hasText: "Loading document" })).toBeVisible();
    await expect(page).toHaveURL(destination.path);
    await expect(title).toHaveCount(0);
    release();
    await expect(title).toHaveValue(destination.title);
  });
}

test("a note that cannot be opened answers 404 although its page has a loading skeleton", async ({ page, request }) => {
  const doc = await note(request);
  expect((await request.get(doc.path)).status()).toBe(200);
  const nowhere = `/d/${urlCode(crypto.randomUUID())}`;
  expect((await request.get(nowhere)).status()).toBe(404);
  const refused = await page.goto(nowhere);
  expect(refused?.status()).toBe(404);
  await expect(page.getByText("Not found or no access", { exact: true })).toBeVisible();
  // The refusal keeps the workspace around it.
  await expect(page.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  // One its reader archived is not refused: it is opened among archived ones (`zz-archived-address.spec.ts`).
  expect((await request.post(`/api/documents/${doc.documentId}/archive`)).ok()).toBe(true);
  expect((await request.get(doc.path + "?includeArchived=true")).status()).toBe(200);
});

test("a short bookmark marks its tab while the server emits scoped links", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.KM_E2E_PORT ?? "3101"}/tasks`);
  const current = page.getByRole("navigation", { name: "Agents" }).locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute("href", /^\/w\/[^/]+\/tasks$/);
});
