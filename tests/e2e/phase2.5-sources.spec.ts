import { expect, test } from "./fixtures/test";

const QUERY_MASTER_WORKSPACE = "0199f110-0000-7000-8000-000000000001";
const OBSIDIAN_SOURCE = "0199f110-0000-7000-8000-000000000101";

test("sources list renders compact rows", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/sources`);

  await expect(page.getByRole("heading", { name: "Sources", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Managed in Hub", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synced folders", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Managed in Hub" }).getByRole("link", { name: /^Obsidian Wiki/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Synced folders" }).getByRole("link", { name: /^Vendor Compliance Vault/ })).toBeVisible();
  // The two groups are the list's only headings; "All sources" is the page's tab (2026-12-27-page-homes-design.md §1).
  await expect(page.getByRole("heading", { name: /All sources/ })).toHaveCount(0);
  await expect(page.getByText("All sources", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Sources", exact: true }).getByRole("link", { name: "All sources", exact: true })).toHaveAttribute("aria-current", "page");
});

test("source detail renders overview and hides folder update for a Hub-managed source", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/sources/${OBSIDIAN_SOURCE}`);

  await expect(page.getByRole("heading", { name: "Obsidian Wiki" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Update from folder" })).toHaveCount(0);
  await expect(page.getByText("Technical details")).toBeVisible();
});

test("folder update route rejects a non-syncable source", async ({ page }) => {
  await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/sources/${OBSIDIAN_SOURCE}/update`);

  await expect(page.getByRole("heading", { name: "Not found or no access" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Update from folder" })).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
});
