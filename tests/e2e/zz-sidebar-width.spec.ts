import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths } from "./fixtures/my-space";
import { mySpace, openKnowledge, row, unique } from "./fixtures/organize";

/** Room for a document's name in the sidebar (`docs/superpowers/specs/2026-12-27-ui-review-fixes-design.md` §3). */
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Workspace navigation", exact: true });
const edge = (page: Page) => page.getByRole("separator", { name: "Sidebar width" });
const width = (page: Page) => sidebar(page).evaluate((element) => element.getBoundingClientRect().width);

async function longNote(page: Page) {
  const workspaceId = await mySpace(page);
  const title = unique("Weekly platform sync notes for the last week of the quarter");
  expect((await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Agenda." } })).ok()).toBe(true);
  await openKnowledge(page, workspaceId);
  return title;
}

test("a document's name has its row to itself; what can be done to it floats over the end", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = await longNote(page);
  const note = row(page, title);
  const link = note.getByRole("link", { name: title, exact: true });
  await page.mouse.move(900, 400);
  const [rowBox, linkBox] = [(await note.boundingBox())!, (await link.boundingBox())!];
  expect(Math.abs(rowBox.x + rowBox.width - (linkBox.x + linkBox.width))).toBeLessThan(1);
  const star = note.getByRole("button", { name: `Add to favorites: ${title}`, exact: true });
  const actions = star.locator("xpath=..");
  await expect(actions).toHaveCSS("opacity", "0");
  await note.hover();
  await expect(actions).toHaveCSS("opacity", "1");
  // The star stays the last one, at the row's end, where it always was.
  const boxes = await Promise.all(["Open in side peek", "Actions for", "Add to favorites"].map((name) => note.getByRole("button", { name: new RegExp(`^${name}`) }).boundingBox()));
  expect(boxes.map((box) => box!.x)).toEqual(boxes.map((box) => box!.x).sort((a, b) => a - b));
  expect(rowBox.x + rowBox.width - (boxes[2]!.x + boxes[2]!.width)).toBeLessThanOrEqual(5);
  await star.click();
  await expect(note.getByRole("button", { name: `Remove from favorites: ${title}`, exact: true })).toBeVisible();
});

test("the sidebar is as wide as its reader drags it, from the first paint on", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(sidebar(page)).toHaveCSS("width", "272px");
  await expect(edge(page)).toHaveAttribute("aria-valuenow", "272");
  const box = (await edge(page).boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 500);
  expect(await edge(page).evaluate((element) => getComputedStyle(element).cursor)).toBe("col-resize");
  await page.mouse.down();
  await page.mouse.move(x + 60, 520, { steps: 4 });
  await page.mouse.move(x + 120, 480, { steps: 4 });
  await expect(sidebar(page)).toHaveCSS("width", "392px");
  await page.mouse.up();
  // Nothing on the way was selected.
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  await expect(edge(page)).toHaveAttribute("aria-valuenow", "392");

  await page.addInitScript(() => {
    const widths: number[] = [];
    (window as unknown as { __widths: number[] }).__widths = widths;
    const frame = () => {
      const aside = document.querySelector('aside[aria-label="Workspace navigation"]');
      const now = aside?.getBoundingClientRect().width;
      if (now && widths.at(-1) !== now) widths.push(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.reload();
  await expect(sidebar(page)).not.toHaveAttribute("data-nav-restoring", "");
  expect(await page.evaluate(() => (window as unknown as { __widths: number[] }).__widths)).toEqual([392]);

  // Collapsed it is the rail, which has no edge to drag; expanded it is as wide as it was.
  await sidebar(page).getByRole("button", { name: "Collapse navigation" }).click();
  await expect(sidebar(page)).toHaveCSS("width", "48px");
  await expect(edge(page)).toHaveCount(0);
  await sidebar(page).getByRole("button", { name: "Expand navigation" }).click();
  await expect(sidebar(page)).toHaveCSS("width", "392px");

  // By the keyboard, and back to where it was made.
  await edge(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(sidebar(page)).toHaveCSS("width", "376px");
  await page.keyboard.press("End");
  await expect(sidebar(page)).toHaveCSS("width", "480px");
  await page.keyboard.press("Home");
  await expect(sidebar(page)).toHaveCSS("width", "240px");
  await edge(page).dblclick();
  await expect(sidebar(page)).toHaveCSS("width", "272px");
  expect(await width(page)).toBe(272);
});

test("the Menu drawer keeps its own width", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("kh:nav-width", "440"));
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/");
  await expect(edge(page)).toBeHidden();
  await page.getByRole("button", { name: /^Open menu/ }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveCSS("width", "272px");
});

test.describe("by touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("a row keeps its menu alone, and adding to favorites is in it", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const title = unique("A name long enough to run to the end of its row");
    const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Agenda." } });
    const { sourceId, documentId } = await created.json() as { sourceId: string; documentId: string };
    await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}`);
    await page.getByRole("button", { name: /^Open menu/ }).click();
    const note = row(page, title);
    await expect(note).toBeVisible({ timeout: 15_000 });
    const menu = note.getByRole("button", { name: `Actions for ${title}`, exact: true });
    await expect(menu).toBeVisible();
    await expect(note.getByRole("button", { name: `Add to favorites: ${title}`, exact: true })).toBeHidden();
    const [name, button] = [(await note.locator("a .truncate").boundingBox())!, (await menu.boundingBox())!];
    expect(name.x + name.width).toBeLessThanOrEqual(button.x + 1);
    expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(40);
    await menu.click();
    await expect(page.getByRole("menuitem", { name: "Add to favorites", exact: true })).toBeVisible();
  });
});

test("the smallest sidebar still spells out Sources", async ({ page }) => {
  const { base } = mySpacePaths(await mySpace(page));
  await page.goto(base + "/sources");
  await edge(page).press("Home");
  await expect(sidebar(page)).toHaveCSS("width", "240px");
  const label = sidebar(page).getByRole("link", { name: "Sources", exact: true }).locator("span.truncate");
  await expect(label).toBeVisible();
  await expect.poll(() => label.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});
