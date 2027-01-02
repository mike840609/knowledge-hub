import { expect, test } from "./fixtures/test";
import { phase3Origin } from "./fixtures/phase3-identities";

test("an empty workspace offers its first import regardless of other test data", async ({ browser }) => {
  test.skip(!process.env.KM_PHASE3_APP_ROOT, "Requires the isolated Company SSO server with an empty personal library.");
  const context = await browser.newContext({ baseURL: phase3Origin("empty") });
  try {
    const workspace = (await (await context.request.get("/api/workspaces")).json()).items[0];
    const page = await context.newPage();
    await page.goto(`/w/${workspace.id}/knowledge`);
    // The guide offers the two creation paths and a sample at the import page’s language picker.
    await expect(page).toHaveURL(`/w/${workspace.id}/home`);
    const guide = page.locator("#kh-workspace-main").getByRole("region", { name: "Get started", exact: true });
    await expect(guide.getByRole("link", { name: "Import a folder", exact: true })).toHaveAttribute("href", `/w/${workspace.id}/sources/import`);

    await expect(guide.getByRole("link", { name: "Try a sample wiki", exact: true })).toHaveAttribute("href", `/w/${workspace.id}/sources/import#sample-wiki`);
    const explorer = page.getByRole("complementary", { name: "Knowledge explorer" });
    await expect(explorer.getByRole("region", { name: "Get started" }).getByRole("link", { name: /^Import your first knowledge source/ })).toHaveAttribute("href", `/w/${workspace.id}/sources/import`);
    await explorer.getByRole("button", { name: "Document options", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Import folder", exact: true })).toHaveAttribute("href", `/w/${workspace.id}/sources/import`);
    await page.keyboard.press("Escape");
    await guide.getByRole("link", { name: "Create document", exact: true }).click();
    // The note is made at once and opened in the editor.
    await expect(page).toHaveURL(new RegExp(`/w/${workspace.id}/knowledge/[^/]+/[^/?#]+$`));
  } finally { await context.close(); }
});
