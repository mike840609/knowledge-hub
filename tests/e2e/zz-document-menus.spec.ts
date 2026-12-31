import { expect, test, type Locator, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { expectBrowserMenu, pressMenuKey } from "./fixtures/context-menu";
import { chooseDisplay } from "./fixtures/select-menu";

async function pair(page: Page) {
  const workspaceId = await personalWorkspaceId(page);
  const paths = mySpacePaths(workspaceId);
  const create = async (title: string, markdown: string) => {
    const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
    expect(response.ok()).toBe(true);
    const doc = await response.json();
    return { title, href: paths.document(doc), id: doc.documentId as string };
  };
  const key = "Atlas" + Date.now().toString(36);
  const plan = await create(`${key} plan`, "Quarterly targets");
  const note = await create(`${key} note`, `See [[${plan.title}]] for details.\n`);
  return { paths, plan, note, key, workspaceId };
}

async function expectReadingActions(page: Page, favorite = false) {
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    "Open in side peek", "Open in new tab", "Copy private link",
    favorite ? "Remove from favorites" : "Add to favorites",
  ]);
}

async function copyFrom(row: Locator, href: string) {
  const page = row.page();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await row.click({ button: "right" });
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Copy private link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(href, page.url()).href);
}

test("search menus share actions, favorite the target, and keep the original search in place", async ({ page }) => {
  const { paths, plan, note, key } = await pair(page);
  await page.goto(`${paths.base}/search?q=${key}`);
  const url = page.url();
  const main = page.locator("main");
  const result = main.locator("[data-search-result]").filter({ hasText: note.title });
  await copyFrom(result, note.href);
  await result.press("Shift+F10");
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await expect(result).toBeFocused();
  const actions = main.getByRole("button", { name: "Actions for " + note.title, exact: true });
  await actions.click();
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Add to favorites" }).click();
  await result.click({ button: "right" });
  await expectReadingActions(page, true);
  await page.keyboard.press("Escape");
  const other = main.locator("[data-search-result]").filter({ hasText: plan.title }).filter({ hasNotText: note.title });
  await other.click({ button: "right" });
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  await expect(page.getByTestId("side-peek")).toContainText("Quarterly targets", { timeout: 15_000 });
  await expect(page).toHaveURL(url);
  await page.getByRole("button", { name: "Close preview" }).click();
  // Crossing the breakpoint can unmount a closing pane before its animation ends.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog", { name: plan.title })).toHaveCount(0);
  await expect(actions).toBeVisible();
  await actions.click();
  await expectReadingActions(page, true);
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  const drawer = page.getByRole("dialog", { name: note.title, exact: true });
  await drawer.getByRole("button", { name: "Close panel" }).click();
  await expect(actions).toBeFocused();
});

test("archived search hits retain the scoped address without offering preview", async ({ page }) => {
  const { paths, note, key } = await pair(page);
  expect((await page.request.post(`/api/documents/${note.id}/archive`)).ok()).toBe(true);
  await page.goto(`${paths.base}/search?q=${key}&archived=1`);
  const hit = page.locator("main [data-search-result]").filter({ hasText: note.title });
  await expect(hit).toHaveAttribute("href", /includeArchived=true/);
  await pressMenuKey(hit);
  await expect(page.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hit).toBeFocused();
  await hit.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
  await expect(menu.getByText("Open in side peek")).toHaveCount(0);
  const opened = page.waitForEvent("popup");
  await menu.getByRole("menuitem", { name: "Open in new tab" }).click();
  const tab = await opened;
  await expect(tab).toHaveURL((await hit.getAttribute("href"))!);
  await tab.close();
});

test("backlinks and inspector links point at the linked document, leaving article text native", async ({ page }) => {
  const { note, plan } = await pair(page);
  await page.goto(plan.href);
  const main = page.locator("main");
  const editor = main.locator('.ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await expectBrowserMenu(editor.locator("p").first());
  await copyFrom(main.locator("[data-backlinks] a").filter({ hasText: note.title }), note.href);
  await page.getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("tab", { name: "Links" }).click();
  await copyFrom(page.locator('[data-links-section="backlinks"] a').filter({ hasText: note.title }), note.href);
  await page.goto(note.href);
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await expectBrowserMenu(editor.locator("a").filter({ hasText: plan.title }));
  if (!await page.getByRole("tab", { name: "Links" }).isVisible()) await page.getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("tab", { name: "Links" }).click();
  await copyFrom(page.locator('[data-links-section="outgoing"] a').filter({ hasText: plan.title }), plan.href);
});

test("Insights article rows have document actions", async ({ page }) => {
  const { paths, note, plan } = await pair(page);
  // Insights is paged by document ID. Other specs may have filled the first page.
  const [previous, target] = note.id < plan.id ? [note, plan] : [plan, note];
  await page.goto(paths.base + "/profile/articles?after=" + previous.id);
  await copyFrom(page.locator("main li a").filter({ hasText: target.title }), target.href);
});

test("graph nodes and list rows act on the same document and retain ordinary navigation", async ({ page }) => {
  const { paths, note, plan } = await pair(page);
  const main = page.locator("main");
  await page.goto(paths.base + "/graph");
  const link = main.locator(`svg a[data-node-id="${note.id}"]`);
  const dot = link.locator("[data-dot]");
  await expectBrowserMenu(main.locator('svg[role="group"]').first(), { x: 2, y: 2 });
  await copyFrom(dot, note.href);
  await link.press("Shift+F10");
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
  await main.getByRole("button", { name: "Actions for " + note.title, exact: true }).click();
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await main.getByRole("link", { name: "List", exact: true }).click();
  const row = main.getByRole("row").filter({ hasText: note.title });
  await copyFrom(row.getByRole("link"), note.href);
  await row.getByRole("button", { name: "Actions for " + note.title, exact: true }).click();
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Add to favorites" }).click();
  await main.getByRole("button", { name: "Links in" }).click();
  const other = main.getByRole("row").filter({ hasText: plan.title });
  await copyFrom(other.getByRole("cell").last(), plan.href);
  const more = other.getByRole("button", { name: "Actions for " + plan.title, exact: true });
  await more.press("Enter");
  await expectReadingActions(page);
  await page.getByRole("menuitem", { name: "Copy private link" }).hover();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await row.getByRole("link").press("Shift+F10");
  await expectReadingActions(page, true);
  await page.keyboard.press("Escape");
  await expect(row.getByRole("link")).toBeFocused();
  await row.getByRole("link").click();
  await expect(page).toHaveURL(note.href);
});

test("search and graph previews restore the link or button that opened the menu", async ({ page }) => {
  const { paths, plan, note, key } = await pair(page);
  const main = page.locator("main");
  const preview = page.getByRole("menuitem", { name: "Open in side peek" });
  const close = page.getByRole("button", { name: "Close preview" });
  await page.goto(`${paths.base}/search?q=${key}`);
  const result = main.locator("[data-search-result]").filter({ hasText: note.title });
  await result.press("Shift+F10");
  await preview.click();
  await expect(main.locator("[data-peek-origin]")).toContainText(note.title);
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  await expect(close).toBeFocused();
  await close.click();
  await expect(result).toBeFocused();
  const more = main.getByRole("button", { name: "Actions for " + note.title, exact: true });
  await more.click();
  await preview.click();
  await expect(close).toBeFocused();
  await close.click();
  await expect(more).toBeFocused();

  await page.goto(paths.base + "/graph");
  const node = main.locator(`svg a[data-node-id="${plan.id}"]`);
  await node.press("Shift+F10");
  await preview.click();
  await expect(page.getByTestId("side-peek")).toContainText("Quarterly targets");
  await expect(close).toBeFocused();
  await close.click();
  await expect(node).toBeFocused();
  await main.getByRole("link", { name: "List", exact: true }).click();
  const row = main.getByRole("row").filter({ hasText: plan.title });
  const actions = row.getByRole("button", { name: "Actions for " + plan.title, exact: true });
  await actions.click();
  await preview.click();
  await expect(main.locator("[data-peek-origin]")).toContainText(plan.title);
  await expect(close).toBeFocused();
  await close.click();
  await expect(actions).toBeFocused();
});

test("reopening a result after following a preview link returns to the requested document", async ({ page }) => {
  const { note, plan, paths, key } = await pair(page);
  await page.goto(paths.base + "/search?q=" + key);
  const hit = page.locator("main [data-search-result]").filter({ hasText: note.title });
  const peek = page.getByTestId("side-peek");
  const preview = async () => {
    await hit.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  };
  await preview();
  await peek.getByRole("link", { name: plan.title, exact: true }).click();
  await expect(peek).toContainText("Quarterly targets");
  await preview();
  await expect(peek.getByRole("link", { name: plan.title, exact: true })).toBeVisible();
});

test("opening a connected document from a floating inspector yields the pane to the preview", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 840 });
  const { note, plan } = await pair(page);
  await page.goto(note.href);
  await page.getByRole("button", { name: "Details" }).first().click();
  const drawer = page.getByRole("dialog", { name: "Document details" });
  await drawer.getByRole("tab", { name: "Links" }).click();
  await drawer.locator('[data-links-section="outgoing"] a').filter({ hasText: plan.title }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  await expect(page.getByTestId("side-peek")).toContainText("Quarterly targets");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: "Close preview" })).toBeFocused();
});

test("Tab reaches each graph card before the next node and keeps a keyboard action on that node", async ({ page }) => {
  const { paths, note, plan } = await pair(page);
  await page.goto(paths.base + "/graph");
  const nodes = page.locator("main svg a[data-node-id]");
  // Earlier tests can favorite other documents. Start at the first of our
  // two new nodes so it has both a known favorite state and a Tab successor.
  const first = page.locator(`main svg a:is([data-node-id="${note.id}"], [data-node-id="${plan.id}"])`).first();
  const id = await first.getAttribute("data-node-id");
  const index = await nodes.evaluateAll((links, id) => links.findIndex(link => link.getAttribute("data-node-id") === id), id);
  const second = nodes.nth(index + 1);
  await expect(second).toBeVisible();
  await first.focus();
  const title = id === note.id ? note.title : plan.title;
  const button = page.locator("main [data-graph-card]").getByRole("button", { name: "Actions for " + title, exact: true });
  await expect(button).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await second.locator("[data-dot]").hover();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expectReadingActions(page);
  // Closing under a stationary pointer also emits mouseleave from the popup.
  await page.getByRole("menuitem", { name: "Open in side peek" }).hover();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(second).toBeFocused();
});

test.describe("on a touch graph", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("a small diagonal pull held beyond the long-press threshold never opens the menu", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Dragging a held touch needs the DevTools touch API");
    const { paths, note } = await pair(page);
    await page.goto(paths.base + "/graph");
    const dot = page.locator(`main svg a[data-node-id="${note.id}"] [data-dot]`);
    await expect(dot).toBeVisible();
    const box = (await dot.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    try {
      // A diagonal crosses the graph's 10px radius before either axis reaches 10px.
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 8, y: y + 8 }] });
      await expect(page.locator("[data-graph-pull]")).toBeVisible();
      await page.waitForTimeout(650); // Keep the finger down through Base UI's 500ms long press.
      await expect(page.getByRole("menu")).toHaveCount(0);
    } finally {
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    }
    await expect(page).toHaveURL(paths.base + "/graph");
  });

  test("the list leaves room to identify a document and exposes its menu without hover", async ({ page }) => {
    const { paths, note } = await pair(page);
    await page.goto(paths.base + "/graph?view=list");
    const row = page.getByRole("row").filter({ hasText: note.title });
    const link = row.getByRole("link");
    const actions = row.getByRole("button", { name: "Actions for " + note.title, exact: true });
    await expect(actions).toHaveCSS("opacity", "1");
    expect((await link.boundingBox())!.width).toBeGreaterThan((await row.boundingBox())!.width * 0.4);
    await expect(page.getByRole("button", { name: "Links out", exact: true })).toBeVisible();
    await actions.tap();
    await expectReadingActions(page);
    await page.getByRole("menuitem", { name: "Open in side peek" }).tap();
    await page.getByRole("dialog", { name: note.title }).getByRole("button", { name: "Close panel" }).tap();
    await expect(actions).toBeFocused();
  });

  test("press and hold offers actions, a normal tap still opens the document", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Long press needs the DevTools touch API");
    const { paths, note } = await pair(page);
    await page.goto(paths.base + "/graph");
    const dot = page.locator(`main svg a[data-node-id="${note.id}"] [data-dot]`);
    await expect(dot).toBeVisible();
    await expect(page.getByText("Touch and hold a document for actions.")).toBeVisible();
    const url = page.url();
    const session = await page.context().newCDPSession(page);
    const box = (await dot.boundingBox())!;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    try {
      await expectReadingActions(page);
    } finally {
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    }
    await expectReadingActions(page);
    await expect(page).toHaveURL(url);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await dot.tap();
    await expect(page).toHaveURL(note.href);
  });
});

test("a slower first preview cannot overwrite a newer request for the same document", async ({ page }) => {
  const { paths, note, key } = await pair(page);
  await page.goto(paths.base + "/search?q=" + key);
  const result = page.locator("main [data-search-result]").filter({ hasText: note.title });
  const preview = async () => {
    await result.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  };
  const endpoint = `/api/documents/${note.id}/peek`;
  let start!: () => void, release!: () => void;
  const first = new Promise<void>(resolve => { start = resolve; });
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === endpoint, async route => {
    const response = await route.fetch();
    const data = await response.json();
    start();
    await hold;
    await route.fulfill({ response, json: { ...data, title: "Older title" } });
  }, { times: 1 });
  const pane = page.getByTestId("side-peek");
  try {
    await preview();
    await first;
    await preview();
    await expect(pane.getByRole("heading", { name: note.title, exact: true })).toBeVisible();
    const late = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
    release();
    await (await late).finished();
  } finally { release(); }
  // A following menu opening gives both responses a chance to be rendered.
  await result.press("Shift+F10");
  await expectReadingActions(page);
  await page.keyboard.press("Escape");
  await expect(pane.getByRole("heading", { name: note.title, exact: true })).toBeVisible();
});

for (const entry of ["card", "context", "list button", "list context"] as const) {
  test(`a late filter removes an obsolete graph ${entry} menu without blocking the next document`, async ({ page }) => {
    const { paths, plan, key, workspaceId } = await pair(page);
    const list = entry.startsWith("list");
    const removed = await page.request.post(`/api/workspaces/${workspaceId}/documents`, {
      data: { title: key + " isolated", markdown: "No links here." },
    });
    expect(removed.ok()).toBe(true);
    const { documentId } = await removed.json();
    await page.goto(paths.base + (list ? "/graph?view=list" : "/graph"));
    const main = page.locator("main");
    const link = (id: string) => main.locator(list ? `tr[data-graph-document="${id}"] a` : `svg a[data-node-id="${id}"]`);
    const orphan = link(documentId);
    const remaining = link(plan.id);
    await expect(orphan).toBeAttached();
    // Let the initial favorites transition settle before suspending the
    // route transition. Otherwise React can batch the two behind our gate.
    await orphan.press("Shift+F10");
    await expectReadingActions(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname.endsWith("/graph") && url.searchParams.get("orphans") === "0",
      async route => { await gate; await route.continue(); });
    try {
      await chooseDisplay(page, "Unlinked documents");
      await expect(main.locator('[aria-busy="true"]').filter({ has: page.locator(list ? 'table' : 'svg[role="group"]') })).toBeVisible();
      await orphan.focus();
      if (entry === "card" || entry === "list button") {
        await main.getByRole("button", { name: "Actions for " + key + " isolated", exact: true }).click();
      } else {
        await orphan.press("Shift+F10");
      }
      await expectReadingActions(page);
    } finally { release(); }
    await expect(orphan).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await remaining.focus();
    await expect(main.getByRole("button", { name: "Actions for " + plan.title, exact: true })).toBeVisible();
    if (list) {
      await remaining.press("Shift+F10");
      await expectReadingActions(page);
    } else {
      await page.keyboard.press("=");
      await expect(main.getByRole("group", { name: "Zoom" })).toContainText("130%");
    }
  });
}
