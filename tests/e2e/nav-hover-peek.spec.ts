import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

async function collapsed(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
  const workspace = `/w/${await personalWorkspaceId(page)}`;
  await page.goto(`${workspace}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  return { workspace, aside, toggle: aside.getByRole("button", { name: "Expand navigation", exact: true }) };
}

test("the collapsed rail keeps its icons and holds the expand toggle until the pointer arrives", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  await expect(aside).toHaveCSS("width", "48px");
  await expect(toggle).toHaveCSS("opacity", "0");
  await expect(aside.getByRole("link", { name: "Home", exact: true })).toBeVisible();
  await toggle.hover();
  await expect(toggle).toHaveCSS("opacity", "1");
  await expect(aside).toHaveCSS("width", "48px");
});

test("resting on the collapsed rail peeks the labels and the tree without moving the document", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  const main = page.locator("#kh-workspace-main");
  const before = await main.boundingBox();
  await page.mouse.move(24, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await expect(aside).toHaveCSS("width", "48px");
  expect((await main.boundingBox())!.x).toBe(before!.x);
  // A peek is not a disclosure, and it never becomes the stored state.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.mouse.move(900, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("kh:nav-collapsed"))).toBe("true");
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 900 } });

  test("a touch viewport keeps the expand toggle in sight", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
    await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
    const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
    await expect(aside.getByRole("button", { name: "Expand navigation", exact: true })).toHaveCSS("opacity", "1");
  });
});
