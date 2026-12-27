import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

/** 2026-12-24-page-merges-design.md: Task results is an Agents tab; Insights' folder lists are a Sources filter. */
const ROUND_TRIP = { timeout: 15_000 };

test("Agents, Task results and Copy for Agent are tabs of one place, each at its own address", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`/w/${workspace}/agents`);
  const tabs = page.getByRole("navigation", { name: "Agents", exact: true });
  await expect(tabs.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page", ROUND_TRIP);
  await tabs.getByRole("link", { name: "Task results", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/tasks$`), ROUND_TRIP);
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Task results", exact: true })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Copy for Agent", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/agent-context$`), ROUND_TRIP);
  await expect(tabs.getByRole("link", { name: "Copy for Agent", exact: true })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/agents$`), ROUND_TRIP);
});

// 2026-12-27-page-homes-design.md §1, §3
test("Updates is Sources' second tab, and Knowledge leads Home", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`/w/${workspace}/sources`);
  const tabs = page.getByRole("navigation", { name: "Sources", exact: true });
  await tabs.getByRole("link", { name: "Updates", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/updates$`), ROUND_TRIP);
  await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Updates", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Sources", exact: true })).toHaveAttribute("aria-current", "location");
  await page.goto(`/w/${workspace}/knowledge`);
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/home$`), ROUND_TRIP);
});

test("an old folder-list link lands on Sources filtered, and the filter comes off", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`/w/${workspace}/profile/sync?filter=folders`);
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/sources\\?sync=folders$`), ROUND_TRIP);
  const chip = page.getByRole("link", { name: "Remove filter: Synced folders" });
  await expect(chip).toContainText("Synced folders ·");
  await chip.click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}/sources$`), ROUND_TRIP);
  await expect(page.getByRole("link", { name: /^Remove filter/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Check source health" })).toHaveCount(0);
});
