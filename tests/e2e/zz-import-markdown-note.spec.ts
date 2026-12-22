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
  await choose(page, "broken.md", "---\ntitle: No end\n");
  await expect(page.getByText("Frontmatter opening delimiter is missing a closing delimiter.")).toBeVisible();
  await expect(offer(page)).toBeEnabled();
  await editor(page).click();
  await page.keyboard.type("Still mine");
  await expect.poll(async () => (await stored(page, id)).markdown).toContain("Still mine");
});
