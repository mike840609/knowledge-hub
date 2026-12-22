import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";
import { unique } from "./fixtures/organize";

const editor = (page: Page) => page.getByRole("textbox", { name: "Content", exact: true });
const title = (page: Page) => page.getByRole("textbox", { name: "Title", exact: true });
const offer = (page: Page) => page.getByRole("button", { name: "Import Markdown file" });
const saved = (page: Page) => expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", { timeout: 15000 });
const choose = (page: Page, name: string, text: string) =>
  page.locator('input[type="file"][accept=".md,.markdown"]').setInputFiles({ name, mimeType: "text/markdown", buffer: Buffer.from(text) });

async function newNote(page: Page): Promise<string> {
  await page.goto("/w/" + await personalWorkspaceId(page) + "/knowledge/new");
  await expect(offer(page)).toBeVisible({ timeout: 15000 });
  return new URL(page.url()).pathname.split("/").at(-1)!;
}
async function stored(page: Page, id: string): Promise<{ title: string; markdown: string; revisionId: string }> {
  return (await page.request.get("/api/documents/" + id + "/peek?brief")).json();
}

test("a new note takes a Markdown file and goes on being edited", async ({ page }) => {
  const id = await newNote(page);
  const url = page.url();
  const name = unique("Imported plan");
  await choose(page, "plan.md", `---\ntitle: ${name}\nowner: hr\n---\nSee [[Target note]].\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nLast line\n`);

  await expect(title(page)).toHaveValue(name);
  await expect(editor(page)).toContainText("Last line");
  await expect(editor(page).locator("table")).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  expect(page.url()).toBe(url);
  // The tree names it at once.
  await expect(page.getByRole("complementary", { name: "Workspace navigation" }).getByText(name)).toBeVisible();

  await editor(page).getByText("Last line").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and more");
  await expect.poll(async () => (await stored(page, id)).markdown).toContain("Last line and more");
  await saved(page);

  const document = await stored(page, id);
  expect(document.title).toBe(name);
  // The rendered editor wrote the link back as a link.
  expect(document.markdown).toContain("[[Target note]]");
  expect(document.markdown).not.toContain("\\[");
  // The file's other properties outlive the autosave that followed.
  const { revisionNo } = await (await page.request.patch("/api/documents/" + id, { data: { title: document.title, markdown: document.markdown, expectedCurrentRevisionId: document.revisionId } })).json();
  const kept = await (await page.request.get(`/api/documents/${id}/recovery-metadata?revision=${revisionNo}`)).json();
  expect(kept.metadata).toMatchObject({ title: name, owner: "hr" });
  await page.reload();
  await expect(title(page)).toHaveValue(name, { timeout: 15000 });
  await expect(editor(page)).toContainText("Last line and more");
});

test("a file that opens with a heading is named by it", async ({ page }) => {
  const id = await newNote(page);
  const name = unique("Heading");
  await choose(page, "other.md", `# ${name}\n\nBody\n`);
  await expect(editor(page).getByRole("heading", { name, level: 1 })).toBeVisible();
  expect((await stored(page, id)).title).toBe(name);
});

test("the offer goes when the writer starts writing", async ({ page }) => {
  await newNote(page);
  await title(page).fill("Mine");
  await expect(offer(page)).toHaveCount(0);
  await title(page).fill("");
  await expect(offer(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.type("Words");
  await expect(offer(page)).toHaveCount(0);
});

test("a note written in elsewhere refuses the file and shows the other text", async ({ page }) => {
  const id = await newNote(page);
  const { revisionId } = await stored(page, id);
  const other = await page.request.patch("/api/documents/" + id, { data: { title: "Elsewhere", markdown: "Other text", expectedCurrentRevisionId: revisionId } });
  expect(other.ok()).toBeTruthy();
  await choose(page, "mine.md", "Imported text\n");
  await expect(editor(page)).toContainText("Other text", { timeout: 15000 });
  await expect(page.getByText("Imported text")).toHaveCount(0);
  await expect(page.getByText("This note was changed somewhere else, so the file was not imported.")).toBeVisible();
  expect((await stored(page, id)).markdown).toBe("Other text");
});

test("a file that cannot be read says so and leaves the note as it was", async ({ page }) => {
  const id = await newNote(page);
  await offer(page).focus();
  await choose(page, "broken.md", "---\ntitle: No end\n");
  await expect(offer(page)).toBeFocused();
  await expect(page.getByText("Frontmatter opening delimiter is missing a closing delimiter.")).toBeVisible();
  await expect(offer(page)).toBeEnabled();
  await editor(page).click();
  await page.keyboard.type("Still mine");
  await expect.poll(async () => (await stored(page, id)).markdown).toContain("Still mine");
});

/** Holds the import's request until the test lets it go. */
async function holdImport(page: Page) {
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/documents/*", async route => {
    if (route.request().method() === "PATCH" && route.request().postDataJSON()?.filename) await held;
    await route.continue();
  });
  return () => release();
}

test("the view cannot change while a file is on its way, so a refusal is still seen", async ({ page }) => {
  await newNote(page);
  const release = await holdImport(page);
  await choose(page, "broken.md", "---\ntitle: No end\n");
  await expect(page.getByRole("button", { name: "Importing…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Markdown source" })).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+/");
  await expect(page.getByRole("textbox", { name: "Markdown", exact: true })).toHaveCount(0);
  release();
  await expect(page.getByText("Frontmatter opening delimiter is missing a closing delimiter.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Markdown source" })).toBeEnabled();
});

test("closing the page while a file is on its way asks first", async ({ page }) => {
  await newNote(page);
  const release = await holdImport(page);
  const leaving = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await leaving()).toBe(false);
  await choose(page, "plan.md", "Body\n");
  await expect(page.getByRole("button", { name: "Importing…" })).toBeVisible();
  expect(await leaving()).toBe(true);
  release();
  await expect(editor(page)).toContainText("Body");
  expect(await leaving()).toBe(false);
});

test("the same file sent again after a lost answer is no conflict", async ({ page }) => {
  const id = await newNote(page);
  const { revisionId } = await stored(page, id);
  const data = { filename: "plan.md", markdown: "---\ntitle: Twice\n---\nBody\n", expectedCurrentRevisionId: revisionId };
  const first = await (await page.request.patch("/api/documents/" + id, { data })).json();
  const second = await page.request.patch("/api/documents/" + id, { data });
  expect(second.status()).toBe(200);
  expect(await second.json()).toMatchObject({ revisionId: first.revisionId, changed: false, title: "Twice" });
});

test("a file refused after the writer went elsewhere in the Hub still says so", async ({ page }) => {
  await newNote(page);
  const release = await holdImport(page);
  await choose(page, "broken.md", "---\ntitle: No end\n");
  await expect(page.getByRole("button", { name: "Importing…" })).toBeVisible();
  await page.getByRole("complementary", { name: "Workspace navigation" }).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  release();
  await expect(page.getByText("broken.md was not imported. Frontmatter opening delimiter is missing a closing delimiter.")).toBeVisible();
});

test("an import answered late does not put its text over a newer version", async ({ page }) => {
  const id = await newNote(page);
  let answer = () => {};
  const held = new Promise<void>(resolve => { answer = resolve; });
  const written = new Promise<{ revisionId: string }>(resolve => {
    void page.route("**/api/documents/*", async route => {
      if (route.request().method() !== "PATCH" || !route.request().postDataJSON()?.filename) return route.continue();
      const response = await route.fetch();
      resolve(await response.json());
      await held;
      await route.fulfill({ response });
    });
  });
  await choose(page, "plan.md", "Imported text\n");
  const { revisionId } = await written;
  expect((await page.request.patch("/api/documents/" + id, { data: { title: "Newer", markdown: "Newer text", expectedCurrentRevisionId: revisionId } })).ok()).toBeTruthy();
  // Coming back to the tab is what makes an idle page catch up.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(editor(page)).toContainText("Newer text", { timeout: 15000 });
  answer();
  await expect(page.getByRole("button", { name: "Importing…" })).toHaveCount(0);
  await expect(editor(page)).toContainText("Newer text");
  await expect(editor(page)).not.toContainText("Imported text");
});
