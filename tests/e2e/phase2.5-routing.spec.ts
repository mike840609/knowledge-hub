import { urlCode } from "../fixtures/url";
import { openKnowledgeDestinations } from "./fixtures/knowledge-destinations";
import { expect, test } from "./fixtures/test";

const QUERY_MASTER_WORKSPACE = "0199f100-0000-7000-8000-000000000001";
const OBSIDIAN_SOURCE = "0199f100-0000-7000-8000-000000000101";

test("root resolves deterministically into My Space", { tag: ["@smoke-team", "@smoke-personal"] }, async ({ page }) => {
  await page.goto("/");
  const navigation = await (await page.request.get("/api/workspaces")).json();
  const personal = navigation.items.find((item: { type: string }) => item.type === "PERSONAL");
  const personalOnly = process.env.KM_TEAM_WORKSPACES_ENABLED === "false";
  await expect(page).toHaveURL(personalOnly ? "/" : new RegExp(`/w/${personal.id}/knowledge(?:/|$)`));
  const switcher = page.getByLabel("Workspace: My Space", { exact: true });
  if (personalOnly) await expect(switcher).toHaveCount(0);
  else await expect(switcher).toBeVisible();
  // Routing does not depend on whether earlier specs populated this workspace.
  await expect(page.getByRole("navigation", { name: "Document tree", exact: true })).toBeVisible();
});

test.describe("Team-enabled fixture routes", () => {
  test.skip(process.env.KM_TEAM_WORKSPACES_ENABLED === "false", "Team fixture routes require Team-enabled mode.");

  test("source-only route resolves the first readable Document", async ({ page }) => {
    await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/${OBSIDIAN_SOURCE}`);
    await expect(page).toHaveURL(
      new RegExp(`/w/${QUERY_MASTER_WORKSPACE}/knowledge/${OBSIDIAN_SOURCE}/[0-9a-f-]+`),
    );
    const scoped = new URL(page.url()).pathname;
    const id = scoped.split("/").at(-1)!;
    // Team membership does not give this note a personal address.
    const blocked = await page.request.get("/d/" + urlCode(id), { maxRedirects: 0 });
    expect(blocked.status()).toBe(404);
    expect(await blocked.text()).not.toMatch(/Query Master architecture notes|Team runbooks for Query Master operations/i);

    await page.goto(scoped + "/edit?revision=1&graph=2");
    await expect(page).toHaveURL(scoped + "?revision=1&graph=2");
  });

  test("renders the persistent Workspace shell", async ({ page }) => {
    await page.goto(`/w/${QUERY_MASTER_WORKSPACE}/knowledge`);
    await expect(page.getByText("Knowledge Hub", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByLabel("Workspace: Query Master", { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Document tree", exact: true })).toBeVisible();
    await expect((await openKnowledgeDestinations(page)).getByRole("link", { name: "Sources", exact: true })).toBeVisible();
    await expect(page.getByText(/Organization:/)).toHaveCount(0);
  });
});
