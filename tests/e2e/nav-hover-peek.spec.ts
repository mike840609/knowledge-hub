import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

async function collapsed(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
  const workspace = `/w/${await personalWorkspaceId(page)}`;
  await page.goto(`${workspace}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  // The peek is off until storage has been read; hovering earlier would be ignored by design.
  await expect(aside).not.toHaveAttribute("data-nav-restoring", "");
  // Start from a pointer that is not on the rail, so "at rest" means what it says.
  await page.mouse.move(720, 450);
  return { workspace, aside, toggle: aside.getByRole("button", { name: "Expand navigation", exact: true }), panel: aside.locator("[data-nav-peek]") };
}

test("the collapsed rail keeps its icons and holds the expand toggle until the pointer arrives", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  // A browser that reports no hover capability (headless Linux) gets the standing control instead;
  // the reveal rule itself can only be observed where the media query matches.
  const hovers = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
  await expect(aside).toHaveCSS("width", "48px");
  await expect(toggle).toHaveCSS("opacity", hovers ? "0" : "1");
  await expect(aside.getByRole("link", { name: "Home", exact: true })).toBeVisible();
  await toggle.hover();
  await expect(toggle).toHaveCSS("opacity", "1");
  await expect(aside).toHaveCSS("width", "48px");
});

test("resting on the collapsed rail peeks the labels and the tree without moving the document", async ({ page }) => {
  const { aside, toggle, panel } = await collapsed(page);
  const main = page.locator("#kh-workspace-main");
  const before = await main.boundingBox();
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  await expect(aside).toHaveCSS("width", "48px");
  expect((await main.boundingBox())!.x).toBe(before!.x);
  // A peek is not a disclosure, and it never becomes the stored state.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.mouse.move(900, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
  expect(await page.evaluate(() => localStorage.getItem("kh:nav-collapsed"))).toBe("true");
});

test("a still pointer keeps the peek open", async ({ page }) => {
  const { panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  for (let i = 0; i < 6; i += 1) {
    await page.waitForTimeout(200);
    await expect(panel).toHaveAttribute("data-nav-peek", "open");
  }
});

test("clicking the toggle during a peek pins the panel open", async ({ page }) => {
  const { aside, toggle, panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await toggle.click();
  await page.mouse.move(900, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  await expect(aside).toHaveCSS("width", "272px");
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
});

test("Escape closes a peek and the pointer resting on the rail does not reopen it", async ({ page }) => {
  const { panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
  await page.mouse.move(24, 500);
  await page.waitForTimeout(500);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
});

test("a peek closes when its navigation changes the page", async ({ page }) => {
  const { aside, workspace, panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  const graph = aside.getByRole("link", { name: "Graph", exact: true });
  await graph.click();
  await expect(page).toHaveURL(`${workspace}/graph`);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
});

test("a peek hands focus to the toggle instead of dropping it", async ({ page }) => {
  const { aside, toggle, panel } = await collapsed(page);
  await aside.getByRole("link", { name: "Home", exact: true }).focus();
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await expect(toggle).toBeFocused();
});

test("collapsing while the pointer rests on the rail does not peek it back open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  const panel = aside.locator("[data-nav-peek]");
  await expect(aside).not.toHaveAttribute("data-nav-restoring", "");
  await expect(aside).toHaveCSS("width", "272px");
  await page.mouse.move(24, 420);
  await page.keyboard.press("ControlOrMeta+Backslash");
  await expect(aside).toHaveCSS("width", "48px");
  await page.waitForTimeout(500);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
});

test("a workspace menu keeps the peek up while the pointer is on the menu", async ({ page }) => {
  const { aside, panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await aside.getByRole("button", { name: /^Workspace:/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem").first().hover();
  await page.waitForTimeout(600);
  await expect(menu).toBeVisible();
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
});

test("a menu opened before the intent lands keeps its trigger mounted", async ({ page }) => {
  const { aside, panel } = await collapsed(page);
  const trigger = aside.getByRole("button", { name: /^Workspace:/ });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.waitForTimeout(500);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
  await expect(menu).toBeVisible();
});

test("a pointer already on the rail opens the peek once it moves", async ({ page }) => {
  // The pointer can be resting on the rail before the page loads — the CI browser starts there.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
  await page.mouse.move(24, 420);
  await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  const panel = aside.locator("[data-nav-peek]");
  await expect(aside).not.toHaveAttribute("data-nav-restoring", "");
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
  await page.mouse.move(24, 430);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
});

// A document page mounts the block editor's menus at rest, hidden and with role="menu"; they must not hold the peek
// shut (PR #439 critique, 2026-12-10).
test("the peek opens on a document page and closes when the pointer leaves", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
  const workspaceId = await personalWorkspaceId(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Peek ${Date.now().toString(36)}`, markdown: "A paragraph to read.\n" } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}`);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  const panel = aside.locator("[data-nav-peek]");
  await expect(aside).not.toHaveAttribute("data-nav-restoring", "");
  expect(await page.locator('[role="menu"]').count()).toBeGreaterThan(0);
  await page.mouse.move(720, 450);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await page.mouse.move(900, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "closed");
});

test("during a peek the toggle offers to keep the panel open, and is still named Expand navigation", async ({ page }) => {
  const { toggle, panel } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(panel).toHaveAttribute("data-nav-peek", "open");
  await expect(toggle).toHaveAccessibleName("Expand navigation");
  await expect(toggle).toHaveAttribute("data-peeking", "");
  await toggle.hover();
  await expect(page.getByText("Keep navigation open", { exact: true })).toBeVisible();
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 900 } });

  test("a touch viewport keeps the expand toggle in sight", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
    await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
    const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
    await expect(aside).not.toHaveAttribute("data-nav-restoring", "");
    await expect(aside.getByRole("button", { name: "Expand navigation", exact: true })).toHaveCSS("opacity", "1");
  });
});
