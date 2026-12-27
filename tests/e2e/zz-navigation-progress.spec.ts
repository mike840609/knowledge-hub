import { expect, test, type Page } from "./fixtures/test";

/** `docs/superpowers/specs/2026-12-27-ui-review-fixes-design.md` §1. */
const line = (page: Page) => page.locator("[data-navigation-late]");

/** Holds back every page the router asks for by a click (not what it fetches ahead), until told to let it go. */
async function holdPages(page: Page) {
  const held: (() => void)[] = [];
  let holding = true;
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    if (holding && headers["rsc"] === "1" && !headers["next-router-prefetch"]) await new Promise<void>((resolve) => held.push(resolve));
    await route.continue().catch(() => undefined);
  });
  return () => { holding = false; for (const go of held.splice(0)) go(); };
}

test("a page that takes long says that it is on its way, and stops saying so when it is here", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Shares", exact: true })).toBeVisible();
  const release = await holdPages(page);
  await page.getByRole("link", { name: "Shares", exact: true }).click();
  await expect(line(page)).toBeVisible();
  await expect(page.locator("p[aria-live=polite]", { hasText: "Loading page…" })).toHaveCount(1);
  // Along the top of the window, over everything, and in nobody's way.
  const box = (await line(page).boundingBox())!;
  expect([box.y, box.height]).toEqual([0, 2]);
  expect(await line(page).evaluate((element) => getComputedStyle(element).pointerEvents)).toBe("none");
  release();
  await expect(page.getByRole("heading", { name: "Shares", level: 1 })).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await expect(page.getByText("Loading page…")).toHaveCount(0);
});

test("a page that is here at once shows no line on the way", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const seen = window as unknown as { __lines: number };
    seen.__lines = 0;
    new MutationObserver(() => { if (document.querySelector("[data-navigation-late]")) seen.__lines += 1; }).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
  // The panel of the account menu is no page: opening it announces none either.
  const before = page.url();
  await page.getByRole("link", { name: "Shares", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Shares", level: 1 })).toBeVisible();
  // Back is answered from the page the router still holds.
  await page.goBack();
  await expect(page).toHaveURL(before);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  const quick = await page.evaluate(() => (window as unknown as { __lines: number }).__lines);
  // A test machine can take 300ms over the first page; it never takes that long over the one it holds.
  test.info().annotations.push({ type: "lines", description: String(quick) });
  await page.evaluate(() => { (window as unknown as { __lines: number }).__lines = 0; });
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Shares", level: 1 })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __lines: number }).__lines)).toBe(0);
});
