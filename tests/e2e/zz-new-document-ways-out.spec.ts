import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// `2026-12-27-new-document-titles-and-places-design.md` §5–§11. Server-bound assertions only wait this long.
const ROUND_TRIP = { timeout: 15_000 };

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const main = (page: Page) => page.locator("main");
const title = (page: Page) => main(page).getByRole("textbox", { name: "Title", exact: true });
const content = (page: Page) => main(page).locator(".ProseMirror[aria-label='Content']");
const saved = (page: Page) => expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
const archiveOffer = (page: Page) => main(page).getByRole("button", { name: "Archive empty document" });

async function make(page: Page, data: { title: string; markdown: string; parentId?: string }) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data });
  expect(response.status()).toBe(201);
  const made = await response.json() as { documentId: string; sourceId: string };
  return { ...made, workspaceId, href: `/w/${workspaceId}/knowledge/${made.sourceId}/${made.documentId}` };
}
async function folder(page: Page, name: string) {
  const response = await page.request.post(`/api/workspaces/${await mySpace(page)}/folders`, { data: { name, parentId: null } });
  expect(response.ok()).toBe(true);
  return (await response.json() as { treeNodeId: string }).treeNodeId;
}
async function open(page: Page, href: string) {
  await page.goto(href);
  await expect(content(page)).toBeEditable(ROUND_TRIP);
}
const stored = async (page: Page, documentId: string) =>
  await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json() as { title: string; markdown: string };

test("a document made by following a broken link can be archived, back to where the link is", async ({ page }) => {
  const name = unique("Missing page");
  const { href } = await make(page, { title: unique("Has a link"), markdown: `See [[${name}]].` });
  await open(page, href);
  await content(page).locator("a", { hasText: name }).click();
  await expect(title(page)).toHaveValue(name, ROUND_TRIP);
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await archiveOffer(page).click();
  await expect(content(page)).toContainText(name, ROUND_TRIP);
  await expect(page.getByText(`Archived “${name}”.`)).toBeVisible();
});

test("a letter typed and deleted leaves the offer to archive the empty document", async ({ page }) => {
  const { href, documentId, workspaceId } = await make(page, { title: "Untitled", markdown: "" });
  await open(page, href);
  await title(page).click();
  await page.keyboard.type("x");
  await expect.poll(async () => (await stored(page, documentId)).title, ROUND_TRIP).toBe("x");
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await stored(page, documentId)).title, ROUND_TRIP).toBe("Untitled");
  await saved(page);
  await expect(archiveOffer(page)).toBeEnabled(ROUND_TRIP);
  await page.goto(`/w/${workspaceId}/home`);
  await page.getByText(/^Empty documents \(/).click();
  await expect(page.locator(`details a[href$="${documentId}"]`)).toBeVisible();
});

test("a folder archived meanwhile does not stop the document from being made", async ({ page }) => {
  const id = await folder(page, unique("Going"));
  const workspaceId = await mySpace(page);
  expect((await page.request.post(`/api/tree-nodes/${id}/archive`)).ok()).toBe(true);
  await page.goto(`/w/${workspaceId}/knowledge/new?folder=${id}`);
  await expect(main(page).getByRole("alert")).toContainText("no longer exists", ROUND_TRIP);
  await title(page).fill("Kept");
  await main(page).getByRole("button", { name: "Create without a folder" }).click();
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await expect(title(page)).toHaveValue("Kept");

  await page.goto(`/w/${workspaceId}/knowledge/new?compose&folder=${id}`);
  const create = page.getByRole("button", { name: "Create document", exact: true });
  await title(page).fill("From the form");
  await expect(create).toBeEnabled(ROUND_TRIP);
  await create.click();
  await expect(main(page).getByRole("alert")).toContainText("without a folder", ROUND_TRIP);
  await create.click();
  await expect(page).not.toHaveURL(/\/new/, ROUND_TRIP);
});

test("untitled documents say their first words in the tree", async ({ page }) => {
  const words = unique("Call Mei");
  const { href } = await make(page, { title: "Untitled", markdown: `- ${words}` });
  await open(page, href);
  const row = page.getByRole("treeitem", { name: `Untitled: ${words}`, exact: true });
  await expect(row).toBeVisible(ROUND_TRIP);
  await expect(row.locator("[data-untitled-hint]")).toHaveText(words);
});

test("the palette creates beside the document being read, also from a name it did not find", async ({ page }) => {
  const folderName = unique("Reports");
  const parentId = await folder(page, folderName);
  const { href } = await make(page, { title: unique("In a folder"), markdown: "Text.", parentId });
  await open(page, href);
  const palette = page.getByRole("listbox", { name: "Actions and documents" });
  await page.keyboard.press("Control+k");
  await expect(palette.getByRole("option", { name: `Create document in “${folderName}”` })).toBeVisible();
  const name = unique("Zebra");
  await page.keyboard.type(name);
  const create = palette.getByRole("option", { name: `Create document “${name}”` });
  await expect(create).toBeVisible(ROUND_TRIP);
  await expect(create).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("ArrowDown");
  await expect(create).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveValue(name, ROUND_TRIP);
  await expect(main(page).getByRole("navigation", { name: "Breadcrumb" })).toContainText(folderName, ROUND_TRIP);
});

test("a template names a page without a name, and a copy of an unnamed page has none", async ({ page }) => {
  const { href, documentId } = await make(page, { title: "Untitled", markdown: "" });
  await open(page, href);
  await page.getByRole("button", { name: "Start from a template" }).click();
  await page.getByRole("menuitem", { name: "Meeting notes" }).click();
  await expect(title(page)).toHaveValue("Meeting notes");
  await expect.poll(() => stored(page, documentId), ROUND_TRIP).toMatchObject({ title: "Meeting notes", markdown: expect.stringContaining("## Agenda") });

  const blank = await make(page, { title: "Untitled", markdown: "" });
  const copy = await page.request.post(`/api/documents/${blank.documentId}/duplicate`);
  expect(copy.ok()).toBe(true);
  expect((await stored(page, (await copy.json()).documentId)).title).toBe("Untitled");
});

test("a file fills a page that has a title, which it keeps", async ({ page }) => {
  const name = unique("Leave policy");
  const { href, documentId } = await make(page, { title: name, markdown: "" });
  await open(page, href);
  await main(page).locator('input[type="file"][accept=".md,.markdown"]').setInputFiles({
    name: "other.md", mimeType: "text/markdown", buffer: Buffer.from("---\ntitle: Other\n---\n\nFrom the file."),
  });
  await expect(content(page)).toContainText("From the file.", ROUND_TRIP);
  await expect(title(page)).toHaveValue(name);
  expect(await stored(page, documentId)).toMatchObject({ title: name, metadataTitle: name });
});

test("uploading from the form leaves no draft behind", async ({ page }) => {
  const workspaceId = await mySpace(page);
  const compose = `/w/${workspaceId}/knowledge/new?compose`;
  await page.goto(compose);
  await expect(page.getByRole("button", { name: "Upload .md" })).toBeEnabled(ROUND_TRIP);
  const drafted = page.waitForResponse(response => response.url().includes("/personal") && response.request().method() === "PUT" && response.ok());
  await title(page).fill(unique("Draft"));
  await drafted;
  await main(page).locator('input[type="file"][accept=".md,.markdown"]').setInputFiles({ name: "up.md", mimeType: "text/markdown", buffer: Buffer.from("Uploaded.") });
  await expect(content(page)).toContainText("Uploaded.", ROUND_TRIP);
  await page.goto(compose);
  await expect(page.getByRole("button", { name: "Upload .md" })).toBeEnabled(ROUND_TRIP);
  await expect(title(page)).toHaveValue("");
});

for (const width of [1440, 820, 390]) {
  test(`the title and the prompt stay where they are when the editor takes over, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const workspaceId = await mySpace(page);
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/api/workspaces/${workspaceId}/documents`, async route => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    });
    await page.goto(`/w/${workspaceId}/knowledge/new`);
    await expect(page.getByText("Creating the document…")).toBeVisible(ROUND_TRIP);
    const place = async () => ({
      title: await title(page).evaluate(element => { const { x, y, width: w } = element.getBoundingClientRect(); return [x, y, w].map(Math.round); }),
      content: await main(page).getByRole("textbox", { name: "Content", exact: true }).evaluate(element => {
        // Where its text starts: the editor's own box also holds the gutter for block handles.
        const { x, y } = element.getBoundingClientRect();
        const { paddingLeft, paddingTop } = getComputedStyle(element);
        return [x + parseFloat(paddingLeft), y + parseFloat(paddingTop)].map(Math.round);
      }),
    });
    const before = await place();
    release();
    await expect(content(page)).toBeEditable(ROUND_TRIP);
    await expect(archiveOffer(page)).toBeVisible(ROUND_TRIP);
    expect(await place()).toEqual(before);
  });
}
