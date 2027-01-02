import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** What is typed, pasted, dropped or imported is checked, or refused aloud (2026-12-27-operation-gaps-design.md, part 3). */
const ROUND_TRIP = { timeout: 15_000 };
const REFUSED = "This field doesn’t accept files.";
const unique = (name: string) => `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function openNote(page: Page) {
  const workspaceId = await mySpace(page);
  const title = unique("Checked");
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Settled wording." } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  const href = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  await page.goto(href);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable(ROUND_TRIP);
  return { title, documentId, href, editor, main: page.locator("main") };
}
const peek = async (page: Page, documentId: string) =>
  (await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json()) as { title: string; markdown: string };

test("a title pasted over several lines becomes one, with the caret kept", async ({ page }) => {
  const { documentId, main } = await openNote(page);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Review");
  await title.press("Home");
  // What a paste does to the field: the text goes in at the caret, line breaks and all.
  await page.evaluate(() => document.execCommand("insertText", false, "Plan\nfor Q3 \n\n"));
  await expect(title).toHaveValue("Plan for Q3 Review");
  await page.keyboard.type("x");
  await expect(title).toHaveValue("Plan for Q3 xReview");
  await expect(main.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  expect((await peek(page, documentId)).title).toBe("Plan for Q3 xReview");
});

test("an unsupported file pasted or dropped on the note is refused aloud and leaves the page as it was", async ({ page }) => {
  const { documentId, href, editor } = await openNote(page);
  await editor.click();
  const said = page.getByRole("alert").filter({ hasText: "PNG, JPEG or WebP" });
  for (const kind of ["paste", "drop"] as const) {
    const handled = await editor.evaluate((element, kind) => {
      const event = kind === "paste"
        ? new ClipboardEvent("paste", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
        : new DragEvent("drop", { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true });
      // Firefox creates its own empty clipboard for a synthetic paste.
      const data = event instanceof ClipboardEvent ? event.clipboardData! : event.dataTransfer!;
      data.items.add(new File(["file contents"], "report.pdf", { type: "application/pdf" }));
      return !element.dispatchEvent(event);
    }, kind);
    // Not left to the browser, which opens a dropped file.
    expect(handled).toBe(true);
    await expect(said).toBeVisible();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(editor).toBeEditable(ROUND_TRIP);
  }
  await expect(page).toHaveURL(href);
  expect((await peek(page, documentId)).markdown.trim()).toBe("Settled wording.");
});

test("words copied beside a picture are still pasted", async ({ page }) => {
  const { editor } = await openNote(page);
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await editor.evaluate((element) => {
    const event = new ClipboardEvent("paste", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    const data = event.clipboardData!;
    data.setData("text/plain", " and pasted words");
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
    element.dispatchEvent(event);
  });
  await expect(editor).toContainText("Settled wording. and pasted words");
  await expect(page.getByRole("status").filter({ hasText: REFUSED })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "PNG, JPEG or WebP" })).toHaveCount(0);
});

async function preview(page: Page, name: string, files: Record<string, string>) {
  const folder = await mkdtemp(path.join(tmpdir(), "checked-"));
  for (const [file, text] of Object.entries(files)) await writeFile(path.join(folder, file), text);
  await page.goto(`/w/${await mySpace(page)}/sources/import`);
  await page.getByLabel("Source name").fill(name);
  await page.locator("#import-folder").setInputFiles(folder);
  await expect(page.getByRole("heading", { name: "Import preview" })).toBeVisible(ROUND_TRIP);
}

test("a second import under the same name says there is one already, and leads to it", async ({ page }) => {
  const name = unique("Handbook");
  await preview(page, name, { "a.md": "# A\n" });
  await expect(page.getByRole("region", { name: "Same name" })).toHaveCount(0);
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByRole("heading", { name: "Import preview" })).toHaveCount(0, ROUND_TRIP);

  await preview(page, ` ${name.toUpperCase()}`, { "a.md": "# A\n" });
  const note = page.getByRole("region", { name: "Same name" });
  await expect(note).toContainText(`You already have a source named “${name}”. Applying this import makes a second one.`);
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeEnabled();
  await note.getByRole("link", { name: "Update the existing source" }).click();
  await expect(page).toHaveURL(/\/sources\/[^/]+\/update$/, ROUND_TRIP);
  await expect(page.locator("main")).toContainText(name);
});

test("a folder with no Markdown is not applied into an empty source", async ({ page }) => {
  await preview(page, unique("Pictures"), { "shot.png": "not really a picture" });
  await expect(page.getByText("This folder has no Markdown files, so there is nothing to import.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeDisabled();
  await page.getByRole("link", { name: "Choose another folder" }).click();
  await expect(page).toHaveURL(/\/sources\/import$/, ROUND_TRIP);
});
