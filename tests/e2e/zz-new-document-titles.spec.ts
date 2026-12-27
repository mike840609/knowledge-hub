import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// `2026-12-27-new-document-titles-and-places-design.md`. Server-bound assertions only wait this long.
const ROUND_TRIP = { timeout: 15_000 };

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const main = (page: Page) => page.locator("main");
const title = (page: Page) => main(page).getByRole("textbox", { name: "Title", exact: true });
const content = (page: Page) => main(page).locator(".ProseMirror[aria-label='Content']");
const saved = (page: Page) => expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);

async function make(page: Page, data: { title: string; markdown: string; parentId?: string }) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data });
  expect(response.status()).toBe(201);
  const made = await response.json() as { documentId: string; sourceId: string };
  return { ...made, workspaceId, href: `/w/${workspaceId}/knowledge/${made.sourceId}/${made.documentId}` };
}

async function open(page: Page, href: string) {
  await page.goto(href);
  await expect(content(page)).toBeEditable(ROUND_TRIP);
}

const stored = async (page: Page, documentId: string) =>
  await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json() as { title: string; markdown: string };

test("a page without a title takes the first one typed, also after a reload", async ({ page }) => {
  const { href, documentId } = await make(page, { title: "Untitled", markdown: "" });
  await open(page, href);
  await expect(title(page)).toHaveValue("");
  await expect(title(page)).toHaveAttribute("placeholder", "Untitled");
  await title(page).click();
  await page.keyboard.type("Weekly plan");
  await saved(page);
  await expect.poll(async () => (await stored(page, documentId)).title, ROUND_TRIP).toBe("Weekly plan");
});

test("a typed title outlives an opening heading, and every reader shows both", async ({ page }) => {
  const name = unique("Q1 hiring plan");
  const { href, documentId } = await make(page, { title: name, markdown: "" });
  await open(page, href);
  await content(page).click();
  await page.keyboard.type("# Background");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Text.");
  await saved(page);
  await expect(title(page)).toHaveValue(name);
  await expect.poll(() => stored(page, documentId), ROUND_TRIP).toMatchObject({ title: name, markdown: expect.stringContaining("# Background") });
  await page.reload();
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await expect(title(page)).toHaveValue(name);

  const share = await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: "Titles" } });
  expect(share.ok()).toBe(true);
  const { link } = await share.json() as { link: { path: string } };
  await page.goto(link.path);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText([name, "Background"], ROUND_TRIP);
});

test("the opening heading names a page nobody named, and goes on renaming it", async ({ page }) => {
  const { href, documentId } = await make(page, { title: "Untitled", markdown: "" });
  await open(page, href);
  await content(page).click();
  await page.keyboard.type("# Runbook");
  await saved(page);
  await expect.poll(async () => (await stored(page, documentId)).title, ROUND_TRIP).toBe("Runbook");
  await expect(title(page)).toHaveCount(0);
  await page.reload();
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await expect(title(page)).toHaveCount(0);
  await content(page).locator("h1").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" v2");
  await saved(page);
  await expect.poll(async () => (await stored(page, documentId)).title, ROUND_TRIP).toBe("Runbook v2");
});

test("a title emptied above a heading keeps its field until the caret leaves", async ({ page }) => {
  const { href } = await make(page, { title: "Plan", markdown: "# Background\n\ntext" });
  await open(page, href);
  await title(page).fill("");
  await expect(title(page)).toBeFocused();
  await page.keyboard.type("New plan");
  await expect(title(page)).toHaveValue("New plan");
  await title(page).fill("");
  await content(page).locator("p").first().click();
  await expect(title(page)).toHaveCount(0);
});

for (const slow of [false, true]) {
  test(`a note a broken link names is written in at once, its title untouched${slow ? ", also while it is being made" : ""}`, async ({ page }) => {
    const target = unique("Leave policy");
    const { workspaceId } = await make(page, { title: unique("Handbook"), markdown: `See [[${target}]].` });
    let release = () => {};
    if (slow) {
      const gate = new Promise<void>((resolve) => { release = resolve; });
      await page.route(`**/api/workspaces/${workspaceId}/documents`, async (route) => { await gate; await route.continue(); });
    }
    await page.goto(`/w/${workspaceId}/knowledge/new?title=${encodeURIComponent(target)}`);
    if (slow) {
      await expect(main(page).getByRole("textbox", { name: "Content" })).toBeFocused(ROUND_TRIP);
      await page.keyboard.type("Annual leave ");
      release();
    }
    await expect(content(page)).toBeFocused(ROUND_TRIP);
    await page.keyboard.type("is 14 days.");
    await expect(title(page)).toHaveValue(target);
    await expect(content(page)).toHaveText(slow ? "Annual leave is 14 days." : "is 14 days.");
    await saved(page);
  });
}

test("a folder keeps taking new documents after its source is renamed", async ({ page }) => {
  const { sourceId, workspaceId } = await make(page, { title: unique("Seed"), markdown: "" });
  const folder = await (await page.request.post(`/api/workspaces/${workspaceId}/folders`, { data: { name: unique("Folder"), parentId: null } })).json() as { treeNodeId: string };
  const rename = (name: string) => page.request.post(`/api/sources/${sourceId}/rename`, { data: { name } });
  expect((await rename("My notes")).ok()).toBe(true);
  try {
    expect((await make(page, { title: unique("In folder"), markdown: "", parentId: folder.treeNodeId })).sourceId).toBe(sourceId);
    expect((await make(page, { title: unique("At the top"), markdown: "" })).sourceId).toBe(sourceId);
  } finally { await rename("Notes"); }
});
