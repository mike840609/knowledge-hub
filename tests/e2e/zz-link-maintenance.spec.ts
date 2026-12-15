import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

test("linking a title and previewing a broken link repair persist both edits", async ({ page }) => {
  // Exercise editing in the persistent inspector, independent of the drawer animation.
  await page.setViewportSize({ width: 1500, height: 900 });
  const workspace = await personalWorkspaceId(page);
  const title = "Checklist " + Date.now();
  async function create(name: string, markdown: string) {
    const response = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: name, markdown } });
    expect(response.ok()).toBeTruthy();
    return response.json();
  }
  await create(title, "Target text");
  const { documentId, sourceId } = await create("Maintenance", `Read ${title}. See [[Missing guide|appendix]].`);
  await page.goto(`/w/${workspace}/knowledge/${sourceId}/${documentId}`);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  const links = page.getByRole("tab", { name: "Links", exact: true });
  await links.click();
  await expect(links).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Unlinked mentions" })).toContainText(title, { timeout: 15_000 });
  await page.getByRole("button", { name: "Link " + title, exact: true }).click();
  await page.getByLabel("Replace Missing guide with").selectOption({ label: title });
  await page.getByRole("button", { name: "Preview repairs" }).click();
  await expect(page.locator("ins")).toContainText(`[[${title}|appendix]]`);
  await page.getByRole("button", { name: "Apply 1 repair" }).click();
  await expect.poll(async () => {
    const saved = await page.request.get(`/api/documents/${documentId}/peek`);
    return (await saved.json()).markdown.trim();
  }).toBe(`Read [[${title}]]. See [[${title}|appendix]].`);
});
