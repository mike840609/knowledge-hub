import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** Actions on an open page use what is on screen (2026-12-27-operation-gaps-design.md, part 1). */
const ROUND_TRIP = { timeout: 15_000 };
const REFUSED = (done: string) => `Your latest changes to this page could not be saved, so it was not ${done}. Save or discard them, then try again.`;

async function openNote(page: Page, markdown = "Settled wording.") {
  const workspaceId = await mySpace(page);
  const title = `Unsaved ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  const href = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  await page.goto(href);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable(ROUND_TRIP);
  return { workspaceId, title, documentId, href, editor, main: page.locator("main") };
}
type Note = Awaited<ReturnType<typeof openNote>>;

/** Every save of this page waits, so the action is always asked for before the words are on the server. */
async function holdSaves(page: Page, documentId: string, ms = 1500) {
  await page.route(`**/api/documents/${documentId}`, async (route) => {
    if (route.request().method() === "PATCH") await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
}
/** Types in the rendered editor, then chooses at once from the page's own menu. */
async function typeThenChoose(page: Page, { editor, main }: Note, action: string) {
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" LASTWORDS");
  await main.getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}
const saved = async (page: Page, documentId: string) =>
  ((await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json()) as { markdown: string }).markdown;

test("Duplicate copies the words just typed", async ({ page }) => {
  const note = await openNote(page);
  await holdSaves(page, note.documentId);
  await typeThenChoose(page, note, "Duplicate document");
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(`${note.title} copy`, ROUND_TRIP);
  await expect(note.editor).toContainText("Settled wording. LASTWORDS", ROUND_TRIP);
});

test("Download Markdown holds the words just typed", async ({ page }) => {
  const note = await openNote(page);
  await holdSaves(page, note.documentId);
  const downloading = page.waitForEvent("download", ROUND_TRIP);
  await typeThenChoose(page, note, "Download Markdown");
  expect(await readFile(await (await downloading).path(), "utf8")).toContain("Settled wording. LASTWORDS");
  await expect(page).toHaveURL(note.href);
});

test("Archive keeps the words just typed", async ({ page }) => {
  const note = await openNote(page);
  await holdSaves(page, note.documentId);
  await typeThenChoose(page, note, "Archive document");
  await expect(page.getByRole("status").filter({ hasText: `Archived “${note.title}”.` })).toBeVisible(ROUND_TRIP);
  await expect(page).not.toHaveURL(note.href, ROUND_TRIP);
  await page.goto(`${note.href}?includeArchived=true`);
  await expect(page.locator("main").getByText("Settled wording. LASTWORDS")).toBeVisible(ROUND_TRIP);
});

test("Archive keeps words typed while it waits, and a version saved elsewhere that it merges with", async ({ page }) => {
  const note = await openNote(page, "First paragraph.\n\nMiddle paragraph.\n\nLast paragraph.");
  const { revisionId } = (await (await page.request.get(`/api/documents/${note.documentId}/peek?brief`)).json()) as { revisionId: string };
  const elsewhere = await page.request.patch(`/api/documents/${note.documentId}`, { data: { title: note.title, markdown: "First paragraph, edited elsewhere.\n\nMiddle paragraph.\n\nLast paragraph.", expectedCurrentRevisionId: revisionId } });
  expect(elsewhere.ok()).toBe(true);
  await holdSaves(page, note.documentId);
  await typeThenChoose(page, note, "Archive document");
  await note.editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" AFTERTHOUGHT");
  await expect(page.getByRole("status").filter({ hasText: `Archived “${note.title}”.` })).toBeVisible(ROUND_TRIP);
  await page.goto(`${note.href}?includeArchived=true`);
  await expect(page.locator("main").getByText("First paragraph, edited elsewhere.")).toBeVisible(ROUND_TRIP);
  await expect(page.locator("main").getByText("Last paragraph. LASTWORDS AFTERTHOUGHT")).toBeVisible();
});

test("Duplicate waits for a word being composed with an input method", async ({ page }) => {
  const note = await openNote(page);
  await holdSaves(page, note.documentId, 1000);
  await typeThenChoose(page, note, "Duplicate document");
  await note.editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "設", selectionStart: 1, selectionEnd: 1 });
  // Past the first save, which used to end in a refusal here.
  await page.waitForResponse((response) => response.url().endsWith(`/api/documents/${note.documentId}`) && response.request().method() === "PATCH");
  await page.waitForTimeout(500);
  await expect(page.getByRole("status").filter({ hasText: REFUSED("duplicated") })).toHaveCount(0);
  await expect(page).toHaveURL(note.href);
  await cdp.send("Input.insertText", { text: "設計" });
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(`${note.title} copy`, ROUND_TRIP);
  await expect(note.editor).toContainText("LASTWORDS設計", ROUND_TRIP);
});

test("Duplicate waits for a merge that began when the composing ended", async ({ page }) => {
  const note = await openNote(page, "First paragraph.\n\nLast paragraph.");
  const { revisionId } = (await (await page.request.get(`/api/documents/${note.documentId}/peek?brief`)).json()) as { revisionId: string };
  await holdSaves(page, note.documentId, 800);
  // The other version, read while the action waits.
  await page.route(`**/api/documents/${note.documentId}/peek?brief`, async (route) => { await new Promise((resolve) => setTimeout(resolve, 1500)); await route.continue(); });
  const elsewhere = await page.request.patch(`/api/documents/${note.documentId}`, { data: { title: note.title, markdown: "First paragraph, edited elsewhere.\n\nLast paragraph.", expectedCurrentRevisionId: revisionId } });
  expect(elsewhere.ok()).toBe(true);
  await note.editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  const refused = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${note.documentId}`) && response.request().method() === "PATCH");
  await page.keyboard.type(" LASTWORDS");
  await page.waitForRequest((request) => request.url().endsWith(`/api/documents/${note.documentId}`) && request.method() === "PATCH");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "設", selectionStart: 1, selectionEnd: 1 });
  expect((await refused).status()).toBe(409);
  await cdp.send("Input.insertText", { text: "設計" });
  await note.main.getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Duplicate document", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(`${note.title} copy`, ROUND_TRIP);
  await expect(note.editor).toContainText("First paragraph, edited elsewhere.", ROUND_TRIP);
  await expect(note.editor).toContainText("LASTWORDS設計");
});

test("Copy for Agent prepares the words just typed", async ({ page }) => {
  const note = await openNote(page);
  await holdSaves(page, note.documentId);
  await typeThenChoose(page, note, "Copy for Agent");
  await expect(page).toHaveURL(new RegExp(`/agent-context\\?document=${note.documentId}`), ROUND_TRIP);
  await page.getByRole("button", { name: "Prepare context", exact: true }).click();
  await expect(page.getByRole("region", { name: "Context preview" }).getByRole("textbox")).toHaveValue(/Settled wording\. LASTWORDS/, ROUND_TRIP);
});

test("nothing is archived, copied or downloaded while the words cannot be saved", async ({ page }) => {
  const note = await openNote(page);
  await page.route(`**/api/documents/${note.documentId}`, (route) => route.request().method() === "PATCH"
    ? route.fulfill({ status: 409, json: { error: { code: "DOCUMENT_LOCKED", message: "This page is locked. Unlock it to make changes." } } })
    : route.continue());
  const asked: string[] = [];
  page.on("request", (request) => { if (/\/(archive|duplicate|export)$/.test(new URL(request.url()).pathname)) asked.push(request.url()); });
  await typeThenChoose(page, note, "Archive document");
  await expect(page.getByRole("status").filter({ hasText: REFUSED("archived") })).toBeVisible(ROUND_TRIP);
  for (const [action, done] of [["Duplicate document", "duplicated"], ["Download Markdown", "downloaded"]] as const) {
    await note.main.getByRole("button", { name: "Document actions", exact: true }).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: REFUSED(done) })).toBeVisible();
  }
  expect(asked).toEqual([]);
  await expect(page).toHaveURL(note.href);
  await expect(note.editor).toContainText("LASTWORDS");
});

test("a restore refused because the page changed since shows the new version and then works", async ({ page }) => {
  const note = await openNote(page, "First wording.");
  const edit = async (markdown: string) => {
    const now = (await (await page.request.get(`/api/documents/${note.documentId}/peek?brief`)).json()) as { revisionId: string };
    const response = await page.request.patch(`/api/documents/${note.documentId}`, { data: { title: note.title, markdown, expectedCurrentRevisionId: now.revisionId } });
    expect(response.ok()).toBe(true);
  };
  await edit("Second wording.");
  await page.goto(`${note.href}?revision=1`);
  const restore = page.getByRole("button", { name: "Restore revision 1", exact: true });
  await expect(restore).toBeEnabled(ROUND_TRIP);
  // Another tab saves while this one is reading.
  await edit("Third wording.");
  await restore.click();
  await expect(note.main.getByRole("alert")).toContainText("Review it, then restore again.", ROUND_TRIP);
  await note.main.getByText("Compare revision 1 with current revision 3", { exact: true }).click(ROUND_TRIP);
  await expect(note.main.getByRole("table", { name: "Changed lines from revision 1 to 3" })).toContainText("Third wording.");
  expect(await saved(page, note.documentId)).toContain("Third wording.");
  await restore.click();
  await expect(page).toHaveURL(note.href, ROUND_TRIP);
  await expect.poll(() => saved(page, note.documentId), ROUND_TRIP).toContain("First wording.");
});
