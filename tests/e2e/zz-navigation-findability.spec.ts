import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { openPalette } from "./fixtures/palette";

/**
 * 2026-12-24-navigation-findability-design.md: the palette reaches the pages it used not to, Agents is the
 * location of Task results and Copy for Agent, and Graph is drawn as an orbit.
 */
const ROUND_TRIP = { timeout: 15_000 };

test("the palette goes to Insights and to the user guide", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`/w/${workspace}/home`);
  const field = await openPalette(page);
  await field.fill("statistics");
  // The row must be the one Enter takes, not merely on screen: until the query settles, Enter searches.
  await expect(page.getByRole("option", { name: /Go to Insights/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/profile$`), ROUND_TRIP);

  const again = await openPalette(page);
  await again.fill("user guide");
  await expect(page.getByRole("option", { name: /Open user guide/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/help$/, ROUND_TRIP);
});

test("Agents is the location on Task results and Copy for Agent, and Graph is an orbit", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const primary = page.getByRole("navigation", { name: "Primary" });
  for (const path of ["tasks", "agent-context"]) {
    await page.goto(`/w/${workspace}/${path}`);
    await expect(primary.getByRole("link", { name: "Agents", exact: true }), path).toHaveAttribute("aria-current", "location", ROUND_TRIP);
  }
  // Its header is Agents' own, whose first tab leads to the overview (2026-12-27-page-homes-design.md §2).
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Agents", exact: true }).getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("href", `/w/${workspace}/agents`);
  await expect(primary.getByRole("link", { name: "Graph", exact: true }).locator("svg.lucide-orbit")).toHaveCount(1);
});
