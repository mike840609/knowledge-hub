import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { expectBrowserMenu } from "./fixtures/context-menu";

async function note(page: Page) {
  const workspaceId = await personalWorkspaceId(page);
  const paths = mySpacePaths(workspaceId);
  const title = "Weekly planning " + Date.now();
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, {
    data: { title, markdown: "Project timeline for the next quarter.\n" },
  });
  expect(response.ok()).toBe(true);
  const doc = await response.json();
  return { paths, title, href: paths.document(doc), documentId: doc.documentId as string };
}

const items = (page: Page) => page.getByRole("menu").getByRole("menuitem");

test("source rows mirror the overflow actions, scoped to the source and folder eligibility", async ({ page }) => {
  const paths = mySpacePaths(await personalWorkspaceId(page));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(paths.base + "/sources");
  const rows = page.locator("main [data-list-row]");
  const hub = rows.filter({ hasText: "Obsidian Wiki" });
  const folder = rows.filter({ hasText: "Vendor Compliance Vault" });
  const hubActions = ["Open in new tab", "Copy source link", "Rename source", "Archive source"];
  await hub.click({ button: "right" });
  await expect(items(page)).toHaveText(hubActions);
  await page.getByRole("menuitem", { name: "Copy source link" }).click();
  const address = await hub.evaluate(el => (el as HTMLAnchorElement).href);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await page.getByRole("button", { name: "Source actions: Obsidian Wiki" }).click();
  await expect(items(page)).toHaveText(hubActions);
  await page.getByRole("menuitem", { name: "Archive source" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Archive Obsidian Wiki?");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await folder.press("Shift+F10");
  await expect(items(page)).toHaveText([...hubActions.slice(0, 2), "Update from folder", ...hubActions.slice(2)]);
  await page.getByRole("menuitem", { name: "Rename source" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename source" });
  await expect(dialog.getByRole("textbox", { name: "Source name" })).toHaveValue("Vendor Compliance Vault");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await folder.click({ button: "right" });
  const destination = await folder.evaluate(el => (el as HTMLAnchorElement).href);
  await page.getByRole("menuitem", { name: "Update from folder" }).click();
  await expect(page).toHaveURL(destination + "/update");
});

test("share metadata acts on that link and leaves document titles native", async ({ page }) => {
  const { paths, title, documentId } = await note(page);
  const label = "Team review";
  for (const name of ["Private review", label]) {
    expect((await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: name } })).ok()).toBe(true);
  }
  await page.goto(paths.base + "/shares?status=all");
  const rows = page.getByRole("list", { name: "Share links" }).getByRole("listitem").filter({ hasText: title });
  const row = rows.filter({ hasText: label });
  await expectBrowserMenu(row.locator("a[data-list-row]"));
  const metadata = row.locator("p").filter({ hasText: label }).first();
  const actions = ["Copy share link", "Show details", "Revoke"];
  const expiry = row.getByText(/^Expires .+/);
  for (const cell of [metadata, row.getByText("Active", { exact: true }), expiry, row.getByText(/0 views/)]) {
    await cell.click({ button: "right" });
    await expect(items(page)).toHaveText(actions);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  const trigger = row.getByRole("button", { name: /Share actions for/ });
  await trigger.press("Shift+F10");
  await expect(items(page)).toHaveText(actions);
  await page.getByRole("menuitem", { name: "Show details" }).click();
  await expect(row.getByText(/Created /)).toBeVisible();
  await metadata.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(label);
  await dialog.getByRole("button", { name: "Keep" }).click();
  await expect(row.getByText("Active", { exact: true })).toBeVisible();
  await trigger.click();
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  await dialog.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(row.getByText("Revoked", { exact: true })).toBeVisible();
  await expect(rows.filter({ hasText: "Private review" }).getByText("Active", { exact: true })).toBeVisible();
  await metadata.click({ button: "right" });
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toHaveText(/details/);
});

test("discussion headers use the specific comment or reply while text and inputs stay native", async ({ page }) => {
  const { href } = await note(page);
  await page.goto(href);
  const editor = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await editor.locator("p").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.getByRole("button", { name: "Comment on selection" }).filter({ visible: true }).first().click();
  const body = "Confirm dates with design.";
  await page.getByRole("textbox", { name: "Add comment", exact: true }).filter({ visible: true }).first().fill(body);
  await page.getByRole("button", { name: "Add comment", exact: true }).filter({ visible: true }).first().click();
  const thread = page.locator("[data-review-thread]").filter({ visible: true }).first();
  const comments = thread.locator("ol > li");
  await expectBrowserMenu(thread.getByText(body, { exact: true }));
  await comments.first().locator("p").first().click({ button: "right" });
  const actions = ["Copy link to discussion", "Edit", "Delete", "Hide thread"];
  await expect(items(page)).toHaveText(actions);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  const options = thread.getByRole("button", { name: "Comment options" });
  await options.focus();
  await expect(options).toBeFocused();
  await page.keyboard.press("Shift+F10");
  await expect(items(page)).toHaveText(actions);
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  const reply = thread.getByRole("button", { name: "Reply", exact: true });
  await reply.click();
  const field = thread.getByRole("textbox", { name: "Reply", exact: true });
  await expectBrowserMenu(field);
  await field.fill("Confirmed.");
  await reply.click();
  const posted = comments.filter({ has: page.getByRole("button", { name: "Reply options" }) });
  await expect(posted).toContainText("Confirmed.");
  await posted.locator("p").first().click({ button: "right" });
  await expect(items(page)).toHaveText(["Edit", "Delete", "Hide reply"]);
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await expect(thread.getByRole("textbox", { name: "Edit comment" })).toHaveValue("Confirmed.");
  await expect(thread.getByText(body, { exact: true })).toBeVisible();
});
