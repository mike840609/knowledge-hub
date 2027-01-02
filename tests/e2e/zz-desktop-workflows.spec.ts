import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { ROUND_TRIP, unique } from "./fixtures/organize";
import { openPalette } from "./fixtures/palette";

async function save(page: Page, workspace: string, title: string, markdown = `Decisions for ${title}.`) {
  const saved = await page.request.post(`/api/workspaces/${workspace}/documents`, {
    data: { title, markdown },
  });
  expect(saved.ok()).toBe(true);
  return (await saved.json() as { documentId: string }).documentId;
}

test("the palette keeps Search all and its keyboard hints in place as match controls come and go", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const workspace = await personalWorkspaceId(page);
  const term = unique("Roadmap").replace(" ", "");
  await save(page, workspace, term);
  await save(page, workspace, unique("Summary"), term);
  await page.goto(mySpacePaths(workspace).home);
  const input = await openPalette(page);
  await input.fill(term);
  const palette = page.getByRole("dialog", { name: "Search and actions" });
  const preview = palette.getByRole("region", { name: "Document preview" });
  const next = palette.getByRole("button", { name: "Next match" });
  const positions = async () => ({
    searchAll: await palette.getByRole("button", { name: /^Search all documents for/ }).boundingBox(),
    navigation: await palette.getByText("navigate", { exact: true }).boundingBox(),
    shortcuts: await palette.getByText("side peek", { exact: true }).boundingBox(),
  });

  // The first note matches in its title and body. The second has only a body match.
  await expect(next).toBeVisible(ROUND_TRIP);
  const before = await positions();
  await input.press("ArrowDown");
  await expect(preview.locator("p mark[data-current]")).toHaveText(term, ROUND_TRIP);
  await expect(next).toHaveCount(0);
  expect(await positions()).toEqual(before);
  await input.press("ArrowUp");
  await expect(next).toBeVisible(ROUND_TRIP);
  expect(await positions()).toEqual(before);
});

test("the last hit stays in view while reading, then returns to its previous position", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const workspace = await personalWorkspaceId(page);
  const key = unique("Agenda");
  for (let i = 1; i <= 8; i++) await save(page, workspace, `${key} part ${i}`);
  const archived = await save(page, workspace, `${key} draft`);
  expect((await page.request.post(`/api/documents/${archived}/archive`)).ok()).toBe(true);
  await page.goto(`${mySpacePaths(workspace).base}/search?q=${encodeURIComponent(key)}&archived=1&sort=newest`);
  const results = page.getByRole("list", { name: "Search results" });
  const archivedRow = results.getByRole("listitem").filter({ hasText: `${key} draft` });
  await expect(archivedRow).toContainText("Archived");
  // Archived hits keep their scoped link actions, without a preview button.
  await expect(archivedRow.getByRole("button")).toHaveAccessibleName(`Actions for ${key} draft`);
  await archivedRow.getByRole("button").click();
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Open in new tab", "Copy private link"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(archivedRow.getByRole("link")).toHaveAttribute("href", /includeArchived=true/);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  const last = results.getByRole("link").last();
  await page.locator("#search-q").press("ArrowDown");
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  const scroll = () => page.locator("main").evaluate(main => main.scrollTop);
  const before = await scroll();
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press("Alt+Enter");
  const preview = page.getByTestId("side-peek");
  await expect(preview).toContainText("Decisions for", ROUND_TRIP);
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(results.locator("[data-peek-origin]")).toContainText(`${key} part`);
  // Its keyboard tooltip must not consume the Escape meant for the preview.
  await expect(preview.getByRole("button", { name: "Close preview" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(last).toBeFocused();
  await expect.poll(scroll).toBe(before);
  await expect(results.locator("[data-peek-origin]")).toHaveCount(0);
});

test("broadening a search keeps archived matches and the display order", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const title = unique("Retired");
  const archived = await save(page, workspace, title);
  expect((await page.request.post(`/api/documents/${archived}/archive`)).ok()).toBe(true);
  await page.goto(`${mySpacePaths(workspace).base}/search?q=${encodeURIComponent(title)}&path=missing&archived=1&sort=newest`);
  await page.getByRole("link", { name: "Search without filters" }).click();
  await expect(page.getByRole("list", { name: "Search results" })).toContainText(title, ROUND_TRIP);
  const params = new URL(page.url()).searchParams;
  expect(params.has("path")).toBe(false);
  expect(params.get("archived")).toBe("1");
  expect(params.get("sort")).toBe("newest");
});

test("Home stacks Recent and Discussions only when the preview leaves too little room", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  const workspace = await personalWorkspaceId(page);
  const title = unique("Review");
  await save(page, workspace, title);
  await page.goto(mySpacePaths(workspace).home);
  const recent = page.getByRole("region", { name: "Recent", exact: true });
  const discussions = page.getByRole("region", { name: "Discussions", exact: true });
  const beside = async () => (await discussions.boundingBox())!.x > (await recent.boundingBox())!.x;
  await expect.poll(beside).toBe(true);
  await recent.getByRole("button", { name: `Open in side peek: ${title}`, exact: true }).click();
  await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
  await expect.poll(beside).toBe(false);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(beside).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("side-peek")).toHaveCount(0);
  const link = recent.getByRole("link", { name: new RegExp(title) });
  await link.press("Alt+Enter");
  await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
});

test("Copy for Agent checks and previews documents by keyboard without losing the selection", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const workspace = await personalWorkspaceId(page);
  const key = unique("Brief");
  for (const title of [`${key} A`, `${key} B`]) await save(page, workspace, title);
  await page.goto(mySpacePaths(workspace).base + "/agent-context");
  const find = page.getByLabel("Find documents");
  const list = page.getByRole("list", { name: "Documents for Agent" });
  const boxes = list.getByRole("checkbox");
  const selection = page.getByRole("complementary", { name: "Selected documents" });
  // ArrowDown can arrive before the previous result set has been replaced.
  await find.fill(`${key} A`);
  await find.press("ArrowDown");
  await expect(list.getByRole("checkbox", { name: `Select ${key} A` })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(find).toBeFocused();
  await find.fill(key);
  await expect(boxes).toHaveCount(2);
  await find.press("ArrowDown");
  await expect(boxes.first()).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(boxes.last()).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Alt+Enter");
  const peek = page.getByTestId("side-peek");
  await expect(peek).toContainText(`Decisions for ${key}`, ROUND_TRIP);
  await expect(page.getByRole("button", { name: "View selected (2)" })).toBeInViewport();
  await expect.poll(() => list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(boxes.last()).toBeFocused();
  await expect(boxes.first()).toBeChecked();
  await expect(boxes.last()).toBeChecked();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(find).toBeFocused();
  await find.press("Escape");
  await expect(find).toHaveValue("");
  await expect(selection).toContainText("2 / 20");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "View selected (2)" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(selection.getByRole("heading")).toBeFocused();
  await selection.getByRole("button", { name: "Prepare context" }).click();
  const preview = page.getByLabel("Markdown preview");
  await expect(preview).toBeFocused();
  await expect(preview).toBeInViewport({ ratio: 1 });
  await expect(preview).toHaveValue(/Decisions for Brief/);
  await page.keyboard.press("Tab");
  const copy = page.getByRole("button", { name: "Copy for Agent", exact: true });
  await expect(copy).toBeFocused();
  await expect(copy).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Back to documents" }).click();
  await expect(find).toBeFocused();
  await selection.getByRole("button", { name: /^Remove / }).first().click();
  await expect(preview).toHaveCount(0);
  await expect(selection.getByRole("button", { name: /^Remove / })).toBeFocused();
});

test("a wide Inbox recovers from a failed filter without showing the old list as a match", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const { base } = mySpacePaths(await personalWorkspaceId(page));
  const latestAt = new Date().toISOString();
  const entry = {
    threadId: "t1", kind: "OWNER", documentId: "doc", sourceId: "src", documentTitle: "Planning notes",
    href: base + "/knowledge/src/doc?thread=t1", latestAt, commentCount: 1, unreadCount: 0, status: "OPEN",
    latest: { authorName: "Ann", excerpt: "Friday works for me.", createdAt: latestAt },
    following: false, mentioned: false,
  };
  let fail = true;
  await page.route("**/api/review-notifications/inbox*", route => {
    const mention = new URL(route.request().url()).searchParams.get("kind") === "mention";
    if (mention && fail) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { discussions: mention ? [] : [entry], shared: [], nextCursor: null } });
  });
  await page.goto(base + "/inbox");
  const item = page.getByRole("list", { name: "Inbox discussions" }).getByText("Planning notes");
  const select = page.getByText("Select a discussion", { exact: true });
  await expect(item).toBeVisible();
  await expect(select).toBeVisible();
  const filters = page.getByRole("group", { name: "Inbox relationships" });
  const mentions = filters.getByRole("button", { name: "Mentions" });
  await mentions.click();
  await expect(page.getByText("Discussions are temporarily unavailable.")).toBeVisible();
  await expect(item).toHaveCount(0);
  await expect(select).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry" }).press("Enter");
  await expect(page.getByRole("heading", { name: "No discussions match these filters." })).toBeVisible();
  await expect(mentions).toBeFocused();
  await expect(mentions).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/kind=mention/);
  await page.getByRole("button", { name: "Clear filters" }).press("Enter");
  await expect(item).toBeVisible();
  await expect(select).toBeVisible();
  await expect(filters.getByRole("button", { name: "All", exact: true })).toBeFocused();
});

test("Home guidance stays usable in the column beside a desktop preview", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const title = unique("Release");
  await save(page, workspace, title);
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto(mySpacePaths(workspace).home);
  const main = page.getByRole("main");
  const guide = main.getByRole("region", { name: "Get started", exact: true });
  const actions = main.getByRole("button", { name: "Home actions" });
  await expect(actions).toBeVisible();
  const restoreHidden = !await guide.isVisible();
  if (restoreHidden) {
    await actions.click();
    await page.getByRole("menuitem", { name: "Show getting started guide" }).click();
  } else {
    await guide.locator("summary").click();
  }
  const drawing = guide.locator("[data-illustration]").first();
  await expect(drawing).toBeVisible();
  const preview = main.getByRole("button", { name: `Open in side peek: ${title}`, exact: true }).first();
  // Make the first recent document reachable without scrolling the Home actions away.
  await expect(preview).toBeInViewport({ ratio: 1 });
  await preview.press("Enter");
  await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
  await expect(main.getByRole("button", { name: /Search articles and notes/ })).toBeInViewport({ ratio: 1 });
  await expect(main.getByRole("link", { name: "Create document", exact: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(preview).toBeFocused();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(drawing).toBeVisible();
  await preview.click();
  await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
  await expect(drawing).toBeHidden();
  await expect(guide.getByRole("listitem")).toHaveCount(4);
  await expect(guide.getByRole("link", { name: "Search My Space" })).toBeVisible();
  await expect.poll(() => guide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(drawing).toBeVisible();

  if (restoreHidden) {
    await guide.getByRole("button", { name: "Hide guidance" }).click();
    await expect(guide).toBeHidden();
  }
});

test("the widest sidebar leaves room for Home actions and the active Agents tab beside a preview", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const { home, base } = mySpacePaths(workspace);
  const title = unique("Checklist");
  await save(page, workspace, title);
  await page.setViewportSize({ width: 1024, height: 720 });
  for (const path of [home, base + "/agent-context"]) {
    await page.goto(path);
    const edge = page.getByRole("separator", { name: "Sidebar width" });
    await edge.press("End");
    await expect(edge).toHaveAttribute("aria-valuenow", "480");
    const main = page.getByRole("main");
    await main.getByRole("button", { name: `Open in side peek: ${title}`, exact: true }).first().click();
    await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
    const control = path === home
      ? main.getByRole("button", { name: /Search articles and notes/ })
      : main.getByRole("navigation", { name: "Agents", exact: true });
    await expect(control).toBeInViewport({ ratio: 1 });
    await expect.poll(() => control.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (path === home) await expect(main.getByRole("link", { name: "Create document", exact: true })).toBeInViewport({ ratio: 1 });
    else await expect(control.getByRole("link", { name: "Copy for Agent" })).toBeInViewport({ ratio: 1 });
  }
});

test("forced colors distinguish checked documents, the preview origin and the current Inbox filter", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 1440, height: 860 });
  const workspace = await personalWorkspaceId(page);
  const { base } = mySpacePaths(workspace);
  const title = unique("Agenda");
  await save(page, workspace, title);
  await page.goto(base + "/agent-context");
  const field = page.getByLabel("Find documents");
  await field.fill(title);
  await field.press("ArrowDown");
  const box = page.getByRole("checkbox", { name: new RegExp(title) });
  await expect(box).toBeFocused();
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  // A check drawn with a background mask becomes the same colour as the box.
  await expect(box).toHaveCSS("appearance", "auto");
  await expect(box).toHaveCSS("outline-style", "solid");
  await expect(field).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Alt+Enter");
  await expect(page.getByTestId("side-peek")).toContainText(title, ROUND_TRIP);
  await expect(page.locator("[data-peek-origin]")).toHaveCSS("outline-style", "dashed");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();

  await page.goto(base + "/inbox?kind=mention");
  const tabs = page.getByRole("group", { name: "Inbox relationships" });
  const current = tabs.getByRole("button", { name: "Mentions" });
  const idle = tabs.getByRole("button", { name: "All", exact: true });
  await expect(current).toHaveAttribute("aria-pressed", "true");
  await expect(current).not.toHaveCSS("border-bottom-color", await idle.evaluate(el => getComputedStyle(el).borderBottomColor));
  const unread = page.getByRole("checkbox", { name: "Unread", exact: true });
  await unread.check();
  await expect(unread).toBeChecked();
  await expect(unread).toHaveCSS("opacity", "1");
});

test("a desktop document list prefetches the focused row without warming the entire viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspace = await personalWorkspaceId(page);
  const query = unique("Intent");
  for (let i = 0; i < 3; i++) await save(page, workspace, query + " " + i);
  const warmed = new Set<string>();
  page.on("request", request => {
    if (request.headers()["next-router-prefetch"]) warmed.add(new URL(request.url()).pathname);
  });
  await page.goto(`${mySpacePaths(workspace).base}/search?q=${encodeURIComponent(query)}`);
  await expect(page.getByRole("search")).toHaveAttribute("data-live-search-ready", "true");
  const hits = page.locator("a[data-search-result]");
  await expect(hits).toHaveCount(3);
  const paths = await hits.evaluateAll(links => links.map(link => (link as HTMLAnchorElement).pathname));
  await page.locator("#search-q").press("ArrowDown");
  await expect(hits.first()).toBeFocused();
  await expect.poll(() => warmed.has(paths[0]), ROUND_TRIP).toBe(true);
  expect(paths.filter(path => warmed.has(path))).toEqual([paths[0]]);
  await hits.last().hover();
  await expect.poll(() => warmed.has(paths[2]), ROUND_TRIP).toBe(true);
  expect(warmed.has(paths[1])).toBe(false);
  await hits.last().click();
  await expect(page.locator("main [contenteditable=true]").first()).toContainText("Decisions for " + query, ROUND_TRIP);
});

test("the preview hint follows focus across rows and leaves with a filtered document", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspace = await personalWorkspaceId(page);
  const key = unique("Hints");
  for (const title of [`${key} A`, `${key} B`]) await save(page, workspace, title);
  await page.goto(mySpacePaths(workspace).base + "/agent-context");
  const find = page.getByLabel("Find documents");
  await find.fill(key);
  const list = page.getByRole("list", { name: "Documents for Agent" });
  const buttons = list.getByRole("button", { name: /Open in side peek/ });
  const hint = page.getByText("Open in side peek", { exact: true });
  await expect(buttons).toHaveCount(2);
  await find.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(buttons.first()).toBeFocused();
  await expect(hint).toBeVisible();
  await expect(buttons.first()).toHaveAttribute("data-popup-open", "");
  await buttons.last().focus();
  await expect(buttons.last()).toHaveAttribute("data-popup-open", "");
  await expect(buttons.first()).not.toHaveAttribute("data-popup-open");
  await expect(hint).toHaveCount(1);
  await find.fill(key + " missing");
  await expect(buttons).toHaveCount(0);
  await expect(hint).toHaveCount(0);
});
