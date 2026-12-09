import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * Pasting blocks into a toggle's title, and a selection that starts in a title and ends outside its toggle
 * (docs/superpowers/specs/2026-12-08-toggle-title-block-paste-design.md), through the real editor.
 *
 * It writes into the E2E user's My Space, so the file sorts last for the reasons
 * zz-wikilinks-composer.spec.ts gives.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const main = (page: Page) => page.locator("main");
const surfaceOf = (page: Page) => main(page).getByRole("textbox", { name: "Content" });

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`;
}

async function openEditor(page: Page, documentUrl: string) {
  await page.goto(documentUrl);
  const surface = surfaceOf(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  return surface;
}

/**
 * The write the last paste will make, per page. `data-autosave-status` is still "saved" until the
 * paste's own save starts, so reading the export as soon as it says "saved" can read the pre-paste
 * revision — the flake that made one of the closed-paragraph and Markdown-list cases fail on
 * different runs. The paste registers the wait before it dispatches, and `save` awaits it.
 */
const pendingWrite = new WeakMap<Page, Promise<unknown>>();

/** Waits for the paste's own write (when one is pending), then the saved state, then exports. */
async function save(page: Page) {
  const write = pendingWrite.get(page);
  pendingWrite.delete(page);
  if (write) await write;
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const documentId = new URL(page.url()).pathname.split("/").at(-1);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

/** The next successful write of the document, so a save after an undo is not read from a stale "saved". */
function nextWrite(page: Page) {
  return page.waitForResponse(
    (response) => response.request().method() === "PATCH"
      && response.ok()
      && /\/api\/(documents\/|workspaces\/[^/]+\/documents$)/.test(response.url()),
    ROUND_TRIP,
  );
}

/** Pastes a clipboard with both formats, as a browser does. Registers the write that paste will save. */
async function paste(page: Page, surface: ReturnType<typeof surfaceOf>, data: { html?: string; text: string }) {
  // A failed test may never reach `save`; do not leave an unhandled rejection behind.
  const write = nextWrite(page);
  void write.catch(() => undefined);
  pendingWrite.set(page, write);
  await surface.evaluate((element, clip) => {
    const transfer = new DataTransfer();
    if (clip.html) transfer.setData("text/html", clip.html);
    transfer.setData("text/plain", clip.text);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, data);
}

/** A caret at the end of the first toggle's title. */
async function caretAtTitleEnd(page: Page, surface: ReturnType<typeof surfaceOf>) {
  await surface.evaluate((element) => {
    const text = element.querySelector("details summary")?.firstChild;
    if (!text) throw new Error("no toggle title");
    const range = document.createRange();
    range.setStart(text, text.textContent?.length ?? 0);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  });
  await page.waitForTimeout(200);
}

/** Selects from the start of the first toggle's title through the paragraph after the toggle. */
async function selectAcrossToggle(page: Page, surface: ReturnType<typeof surfaceOf>) {
  await surface.evaluate((element) => {
    const text = element.querySelector("details summary")?.firstChild;
    const after = Array.from(element.querySelectorAll("p")).find((paragraph) => paragraph.textContent === "After")?.firstChild;
    if (!text || !after) throw new Error("no title or following paragraph");
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(after, after.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  });
  await page.waitForTimeout(200);
}

/** The toggles of the rendered surface: their titles and the number with no title. */
async function toggles(surface: ReturnType<typeof surfaceOf>) {
  return surface.evaluate((element) => {
    const details = Array.from(element.querySelectorAll("details"));
    return { count: details.length, titles: details.map((node) => node.querySelector("summary")?.textContent ?? ""), empty: details.filter((node) => !(node.querySelector("summary")?.textContent ?? "").trim()).length };
  });
}

const TOGGLE = "<details><summary>Pasted toggle</summary><div data-details-body><p>Pasted body.</p></div></details>";
const OUTER = "<details>\n<summary>Outer</summary>\n\nBody\n\n</details>\n\nAfter\n\n";

test.describe("pasting blocks into a toggle's title", () => {
  test("two paragraphs keep one toggle: the first joins the title, the second tops the body", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Two paragraphs"), OUTER));
    await caretAtTitleEnd(page, surface);
    await paste(page, surface, { html: "<p>Pasted one.</p><p>Pasted two.</p>", text: "Pasted one.\n\nPasted two." });
    await expect(surface.locator("details")).toHaveCount(1);
    await expect(surface.locator("details summary")).toHaveText("OuterPasted one.");
    await expect(surface.locator("details summary")).not.toHaveText(/Pasted two/);
    const body = surface.locator("details [data-details-body]");
    await expect(body.locator("p").first()).toHaveText("Pasted two.");
    await expect(body.getByText("Body", { exact: true })).toBeVisible();
    expect((await toggles(surface)).empty).toBe(0);
    const markdown = await save(page);
    expect(markdown).toContain("<summary>OuterPasted one.</summary>");
    expect(markdown.indexOf("Pasted two.")).toBeLessThan(markdown.indexOf("Body"));
  });

  test("a Markdown list pastes as a list: the first item joins the title, never as `- x` text", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Markdown list"), OUTER));
    await caretAtTitleEnd(page, surface);
    await paste(page, surface, { text: "- x\n- y" });
    await expect(surface.locator("details summary")).toHaveText("Outerx");
    await expect(surface.locator("details summary")).not.toContainText("- x");
    const body = surface.locator("details [data-details-body]");
    await expect(body.locator("li")).toHaveText("y");
    expect((await toggles(surface)).empty).toBe(0);
    const markdown = await save(page);
    expect(markdown).toContain("<summary>Outerx</summary>");
    expect(markdown).toContain("- y");
  });
});

test.describe("a selection from a title through its toggle", () => {
  test("a pasted toggle replaces it with no empty toggle ahead; one undo restores the document and one redo brings it back", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Across"), OUTER));
    const original = await save(page);
    await selectAcrossToggle(page, surface);
    await paste(page, surface, { html: TOGGLE, text: "Pasted toggle\n\nPasted body." });
    const rendered = await toggles(surface);
    expect(rendered.count).toBe(1);
    expect(rendered.titles).toEqual(["Pasted toggle"]);
    expect(rendered.empty).toBe(0);
    await expect(surface.getByText("Body", { exact: true })).toHaveCount(0);
    await expect(surface.getByText("After", { exact: true })).toHaveCount(0);
    const pasted = await save(page);
    expect(pasted).toContain("<summary>Pasted toggle</summary>");

    await surface.focus();
    const undoWrite = nextWrite(page);
    await page.keyboard.press("ControlOrMeta+z");
    await undoWrite;
    // The rendered surface is back to the original before the export is read.
    await expect(surface.locator("details summary")).toHaveText("Outer");
    await expect(surface.getByText("After", { exact: true })).toBeVisible();
    await expect(surface.locator("details summary")).not.toHaveText(/Pasted/);
    // The stored Markdown keeps the file's trailing blank line; the editor writes one final newline.
    expect((await save(page)).trim()).toBe(original.trim());

    const redoWrite = nextWrite(page);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await redoWrite;
    await expect(surface.locator("details summary")).toHaveText("Pasted toggle");
    expect((await save(page)).trim()).toBe(pasted.trim());
  });
});

/** Selects the text of the table cell that reads `cell`, with the editor focused, as a drag inside it would. */
async function selectCell(page: Page, surface: ReturnType<typeof surfaceOf>, cell: string) {
  await surface.evaluate((element, wanted) => {
    const text = Array.from(element.querySelectorAll("td, th")).find((node) => node.textContent === wanted)?.querySelector("p")?.firstChild ?? null;
    if (!text) throw new Error(`no cell ${wanted}`);
    (element as HTMLElement).focus();
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, text.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  }, cell);
  await page.waitForTimeout(200);
}

type Copied = { html: string; text: string };

/** Copies with the keyboard and returns what the editor put on the clipboard, read as the copy event bubbles. */
async function copyWithKeyboard(page: Page): Promise<Copied> {
  await page.evaluate(() => {
    const store = window as unknown as { __copied?: Copied };
    delete store.__copied;
    window.addEventListener("copy", (event) => {
      store.__copied = { html: event.clipboardData?.getData("text/html") ?? "", text: event.clipboardData?.getData("text/plain") ?? "" };
    }, { once: true });
  });
  await page.keyboard.press("ControlOrMeta+c");
  const handle = await page.waitForFunction(() => (window as unknown as { __copied?: Copied }).__copied);
  return (await handle.jsonValue()) as Copied;
}

test.describe("an in-cell copy, a whole title and a closed paragraph pasted into a title", () => {
  test("the text of one table cell, copied with the keyboard, runs into a toggle's title; no table is added", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Cell copy"), `${OUTER}| c1 | c2 |\n| --- | --- |\n| d1 | d2 |\n`));
    await expect(surface.locator("table")).toHaveCount(1);
    await selectCell(page, surface, "d1");
    const copied = await copyWithKeyboard(page);
    expect(copied.html).toContain("d1");
    await caretAtTitleEnd(page, surface);
    await paste(page, surface, copied);
    await expect(surface.locator("details summary")).toHaveText("Outerd1");
    await expect(surface.locator("table")).toHaveCount(1);
    await expect(surface.locator("details table")).toHaveCount(0);
    const rendered = await toggles(surface);
    expect(rendered.count).toBe(1);
    expect(rendered.empty).toBe(0);
    expect(await save(page)).toContain("<summary>Outerd1</summary>");
  });

  test("the whole title of a toggle with an empty body, pasted over, is replaced; the toggle stays", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Empty body"), "<details open>\n<summary>Old title</summary>\n\n</details>\n\nAfter\n"));
    await surface.evaluate((element) => {
      const text = element.querySelector("details summary")?.firstChild;
      if (!text) throw new Error("no toggle title");
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, text.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await page.waitForTimeout(200);
    await paste(page, surface, { text: "New title" });
    await expect(surface.locator("details summary")).toHaveText("New title");
    await expect(surface.locator("details")).toHaveCount(1);
    await expect(surface.getByText("After", { exact: true })).toBeVisible();
    expect(await save(page)).toContain("<summary>New title</summary>");
  });

  test("a closed single paragraph runs into a toggle's title as text", async ({ page }) => {
    const surface = await openEditor(page, await createNote(page, await mySpace(page), unique("Closed paragraph"), OUTER));
    await caretAtTitleEnd(page, surface);
    await paste(page, surface, { html: '<p data-pm-slice="0 0 []">Closed one.</p>', text: "Closed one." });
    await expect(surface.locator("details summary")).toHaveText("OuterClosed one.");
    await expect(surface.locator("details [data-details-body] p").first()).toHaveText("Body");
    const rendered = await toggles(surface);
    expect(rendered.count).toBe(1);
    expect(rendered.empty).toBe(0);
    expect(await save(page)).toContain("<summary>OuterClosed one.</summary>");
  });
});
