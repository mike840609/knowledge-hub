import { randomUUID } from "node:crypto";
import { databaseConfig } from "../../src/infrastructure/database/mariadb/config";
import { createDatabasePool } from "../../src/infrastructure/database/mariadb/pool";
import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { chooseOption } from "./fixtures/select-menu";

/** 2026-12-28-ui-review-fourth-round-design.md. */

test("a report without a category is not sent, and the focus goes to what is missing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Report a problem", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Report a problem", exact: true });
  await dialog.getByLabel("What happened?").fill("The fourth round");
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a category.");
  await expect(dialog.getByLabel("Category")).toBeFocused();
  await chooseOption(dialog.getByLabel("Category"), "Reading");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByLabel("What happened?").fill("  ");
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Describe what happened.");
  await expect(dialog.getByLabel("What happened?")).toBeFocused();
});

test("an empty source names itself, on its page and in the sidebar, and its main action has words", async ({ page }) => {
  const ws = await personalWorkspaceId(page);
  const id = randomUUID();
  const pool = createDatabasePool(databaseConfig("e2e"));
  try {
    await pool.query(
      "INSERT INTO knowledge_sources (id, workspace_id, name, source_type, ownership, status, sync_version, created_by, updated_by) SELECT ?, id, 'Empty handbook', 'FOLDER_SYNC', 'SOURCE_MANAGED', 'ACTIVE', 0, created_by, created_by FROM workspaces WHERE id = ?",
      [id, ws],
    );
    await page.goto(`/w/${ws}/knowledge/${id}`);
    const main = page.locator("#kh-workspace-main");
    await expect(main.getByRole("heading", { level: 1, name: "Empty handbook" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Create document" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Document tree" }).getByRole("button", { name: /^Empty handbook/ }).first()).toHaveAttribute("aria-current", "page");
    await page.goto(`/w/${ws}/sources/${id}`);
    await expect(main.getByRole("link", { name: "Update from folder" })).toHaveText("Update from folder");
  } finally {
    await pool.query("DELETE FROM knowledge_sources WHERE id = ?", [id]);
    await pool.end();
  }
});
