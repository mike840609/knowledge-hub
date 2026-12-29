import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths } from "./fixtures/my-space";
import { ROUND_TRIP, mySpace, openKnowledge, revealAppendedNote, row, unique } from "./fixtures/organize";

/**
 * Side peek split (Notion-style 50/50): a row's "Open in side peek" action
 * opens the document beside the one being read instead of navigating.
 *
 * Runs at the Desktop Chrome viewport (1280px, >=lg), so the layout shows the
 * split rather than the narrow-screen Drawer. Assumes the PeekPane contract:
 * it renders the peeked document's title text, follows wikilinks inside the
 * peek, and offers a Close button that calls onClose.
 */

async function apiDocument(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, {
    data: { title, markdown },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { documentId: string; sourceId: string };
}

async function setUp(page: Page, mainParagraphs = 0) {
  const workspaceId = await mySpace(page);
  const mainTitle = unique("Peek Main");
  const peekTitle = unique("Peek Target");
  const thirdTitle = unique("Peek Third");
  const main = await apiDocument(page, workspaceId, mainTitle, `Body of ${mainTitle}.\n\n${"More main document content.\n\n".repeat(mainParagraphs)}`);
  await apiDocument(page, workspaceId, peekTitle, `See [[${thirdTitle}]].`);
  await apiDocument(page, workspaceId, thirdTitle, `Body of ${thirdTitle}.`);
  await openKnowledge(page, workspaceId);
  await row(page, mainTitle).click();
  const mainContent = page.getByRole("region", { name: "Document content" }).first();
  await expect(mainContent).toContainText(mainTitle, ROUND_TRIP);
  await expect(page).toHaveURL(mySpacePaths(workspaceId).document(main), ROUND_TRIP);
  return { workspaceId, mainTitle, peekTitle, thirdTitle, reading: page.url() };
}

test("right-click row opens the split with the peeked title, main unchanged", async ({ page }) => {
  const { mainTitle, peekTitle, reading } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toBeVisible(ROUND_TRIP);
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);

  const mainContent = page.getByRole("region", { name: "Document content" }).first();
  await expect(mainContent).toContainText(mainTitle);
  await expect(mainContent).not.toContainText(peekTitle);
  expect(page.url()).toBe(reading);
});

test("the direct preview preserves reader scroll and returns focus to its button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { peekTitle, reading } = await setUp(page, 75);
  await page.mouse.move(0, 0);
  const main = page.getByRole("region", { name: "Document content", exact: true }).first();
  await main.evaluate(node => { node.scrollTop = 400; });
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(400);
  const target = row(page, peekTitle);
  const button = target.getByRole("button", { name: `Open in side peek: ${peekTitle}` });
  const opacity = () => button.evaluate(node => getComputedStyle(node.parentElement!.parentElement!).opacity);
  await expect.poll(opacity).toBe("0");
  await target.hover();
  await expect.poll(opacity).toBe("1");
  await page.mouse.move(0, 0);
  await target.focus();
  await expect.poll(opacity).toBe("1");
  await button.focus();
  await page.keyboard.press("Enter");

  const preview = page.getByTestId("side-peek");
  await expect(preview.getByRole("button", { name: "Close preview" })).toBeFocused(ROUND_TRIP);
  await expect(preview).toContainText(peekTitle, ROUND_TRIP);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0, ROUND_TRIP);
  await expect(button).toBeFocused();
  expect(page.url()).toBe(reading);
  expect(await main.evaluate(node => node.scrollTop)).toBe(400);
});

test("a wikilink click in the peek changes the peek, main and URL unchanged", async ({
  page,
}) => {
  const { mainTitle, peekTitle, thirdTitle, reading } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);
  await sidePeek.getByRole("link", { name: thirdTitle }).click();

  // The third document's body only renders after the peek follows the link:
  // asserting the title alone would pass on the link label itself.
  await expect(sidePeek).toContainText(`Body of ${thirdTitle}.`, ROUND_TRIP);
  const mainContent = page.getByRole("region", { name: "Document content" }).first();
  await expect(mainContent).toContainText(mainTitle);
  await expect(mainContent).not.toContainText(thirdTitle);
  expect(page.url()).toBe(reading);
});

test("closing the peek restores the single column", async ({ page }) => {
  const { peekTitle } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toBeVisible(ROUND_TRIP);
  await sidePeek.getByRole("button", { name: /close/i }).click();
  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
});

test("Open as full page closes the peek and opens the peeked document", async ({ page }) => {
  const { peekTitle, reading } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);
  await sidePeek.getByRole("link", { name: "Open as full page" }).click();

  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
  const mainContent = page.getByRole("region", { name: "Document content" }).first();
  await expect(mainContent).toContainText(peekTitle, ROUND_TRIP);
  expect(page.url()).not.toBe(reading);
});

async function homeWithDocument(page: Page) {
  const workspaceId = await mySpace(page);
  const title = unique("Peek Home");
  const created = await apiDocument(page, workspaceId, title, `Body of ${title}.`);
  await page.goto(mySpacePaths(workspaceId).home);
  const homeRow = page.locator("#kh-workspace-main").getByRole("link", { name: title }).first();
  await expect(homeRow).toBeVisible(ROUND_TRIP);
  return { title, path: mySpacePaths(workspaceId).document(created), homeRow, home: page.url() };
}

test("Home's Open in side peek opens the split beside Home", async ({ page }) => {
  const { title, homeRow, home } = await homeWithDocument(page);
  await homeRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(`Body of ${title}.`, ROUND_TRIP);
  expect(page.url()).toBe(home);
  await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();
});

test("the workspace tree opens a side peek beside Sources", async ({ page }) => {
  const workspaceId = await mySpace(page);
  const title = unique("Peek from Sources");
  await apiDocument(page, workspaceId, title, `Body of ${title}.`);
  const sources = `${mySpacePaths(workspaceId).base}/sources`;
  await page.goto(sources);

  const tree = page.getByRole("navigation", { name: "Document tree", exact: true });
  const notes = tree.getByRole("button", { name: "Notes", exact: true });
  if (await notes.getAttribute("aria-expanded") === "false") await notes.click();
  await revealAppendedNote(page.getByRole("complementary", { name: "Knowledge explorer" }), title);
  await tree.getByRole("treeitem", { name: title, exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  await expect(page.getByTestId("side-peek")).toContainText(`Body of ${title}.`, ROUND_TRIP);
  await expect(page.getByRole("heading", { name: "Sources", exact: true })).toBeVisible();
  await expect(page).toHaveURL(sources);
});

test("a narrow Home peeks in the drawer, and Open as full page leaves it", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  const { title, path, homeRow } = await homeWithDocument(page);
  await homeRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(`Body of ${title}.`, ROUND_TRIP);
  await drawer.getByRole("link", { name: "Open as full page" }).click();
  await expect(page).toHaveURL(path, ROUND_TRIP);
  await expect(page.getByRole("dialog")).toHaveCount(0, ROUND_TRIP);
});

test("Open as full page on the document already open still closes the peek", async ({ page }) => {
  const { mainTitle, reading } = await setUp(page);
  await row(page, mainTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();

  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(mainTitle, ROUND_TRIP);
  await sidePeek.getByRole("link", { name: "Open as full page" }).click();

  // The route does not move, so only the finished growth can take the peek away.
  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
  expect(page.url()).toBe(reading);
});

test("Open as full page never uncovers the loading skeleton", async ({ page }) => {
  const { peekTitle } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);

  // Hold the document's server render so the route's loading.tsx skeleton is on screen for a while.
  const target = new URL((await sidePeek.getByRole("link", { name: "Open as full page" }).getAttribute("href"))!, page.url()).pathname;
  await page.route((url) => url.pathname === target, async (route) => {
    if (route.request().headers()["rsc"]) await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.evaluate(() => {
    const w = window as unknown as { uncovered: boolean };
    w.uncovered = false;
    new MutationObserver(() => {
      const skeleton = document.querySelector('[role="region"][aria-label="Document content"][aria-busy="true"]');
      if (skeleton && !document.querySelector('[data-testid="side-peek"]')) w.uncovered = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });

  await sidePeek.getByRole("link", { name: "Open as full page" }).click();
  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
  await expect(page.getByRole("region", { name: "Document content" }).first()).toContainText(peekTitle);
  expect(await page.evaluate(() => (window as unknown as { uncovered: boolean }).uncovered)).toBe(false);
});

test("Close preview slides the peek out and returns focus to the row that opened it", async ({ page }) => {
  const { peekTitle } = await setUp(page);
  const peekRow = row(page, peekTitle);
  await peekRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);

  await sidePeek.getByRole("button", { name: "Close preview" }).click();
  // It slides out rather than vanishing: for its 160ms it is still there, leaving.
  await expect(sidePeek).toHaveClass(/kh-peek-leaving/);
  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  expect(await peekRow.evaluate((element) => element.contains(document.activeElement))).toBe(true);
});

test("Escape closes the peek the same way", async ({ page }) => {
  const { peekTitle } = await setUp(page);
  await row(page, peekTitle).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  const sidePeek = page.getByTestId("side-peek");
  await expect(sidePeek).toContainText(peekTitle, ROUND_TRIP);
  await sidePeek.getByRole("button", { name: "Close preview" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("side-peek")).toHaveCount(0, ROUND_TRIP);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});
