import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

const ROUND_TRIP = { timeout: 15_000 };

for (const scheme of ["light", "dark"] as const) test(`the document clicked in the sidebar takes the selected colour at once, and keeps it while it has focus (${scheme})`, async ({ page }) => {
  await page.addInitScript((theme) => localStorage.setItem("kh:theme", theme), scheme);
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspaceId = await personalWorkspaceId(page);
  const stamp = crypto.randomUUID().slice(0, 8);
  const create = async (title: string) => (await (await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Text." } })).json()) as { sourceId: string; documentId: string };
  const first = await create(`First ${stamp}`);
  await create(`Second ${stamp}`);
  await page.goto(`/w/${workspaceId}/knowledge/${first.sourceId}/${first.documentId}`);
  const row = page.getByRole("treeitem", { name: `Second ${stamp}`, exact: true });
  const link = row.getByRole("link");
  await link.click();
  await expect(row).toHaveAttribute("aria-current", "page", ROUND_TRIP);
  const selected = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.backgroundColor = "var(--kh-bg-selected)";
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });
  // The pointer is still on it, then gone; focus stays in the row either way.
  await expect(row).toHaveCSS("background-color", selected);
  await page.mouse.move(900, 600);
  await link.focus();
  await page.waitForTimeout(300);
  await expect(row).toHaveCSS("background-color", selected);
});
