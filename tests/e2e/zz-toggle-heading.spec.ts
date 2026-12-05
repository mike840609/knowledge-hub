import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * A toggle heading made from `/`, saved, and read on a shared page
 * (docs/superpowers/specs/2026-12-05-toggle-heading-design.md). It writes into the E2E user's My Space, so it sorts
 * last for the reasons zz-wikilinks-composer.spec.ts gives.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return { url: `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`, documentId: created.documentId };
}

test("toggle heading: made from /, saved as a heading in a summary, and folded with the keyboard on the shared page", async ({ page }) => {
  const workspaceId = await mySpace(page);
  const target = unique("Target");
  const note = await createNote(page, workspaceId, unique("Toggle heading"), "Start");
  await page.goto(note.url);
  const surface = page.locator("main").getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.locator("p").first().click();
  await page.keyboard.press("Control+End");
  // ProseMirror learns of a caret the browser moved on `selectionchange`, a task later than the key.
  await page.waitForTimeout(150);

  await page.keyboard.press("Enter");
  await page.keyboard.type("/th2");
  await page.getByRole("listbox").getByRole("option", { name: /Toggle heading 2/ }).click();
  const summary = surface.locator("summary.kh-toggle-heading");
  await expect(summary.locator("h2")).toHaveCount(1);
  // Empty: the placeholder and the chevron sit on the heading's one line.
  const metrics = () => summary.evaluate((element) => {
    const heading = element.querySelector("h2")!;
    const chevron = getComputedStyle(element, "::before");
    return {
      height: element.getBoundingClientRect().height,
      headingLine: parseFloat(getComputedStyle(heading).lineHeight),
      chevronHeight: parseFloat(chevron.height),
      chevronTop: parseFloat(chevron.top),
      placeholder: getComputedStyle(element, "::after").content,
    };
  });
  const empty = await metrics();
  expect(empty.placeholder).toContain("Toggle heading");
  expect(empty.height).toBeLessThanOrEqual(empty.headingLine * 1.2);
  expect(Math.abs(empty.chevronHeight - empty.headingLine)).toBeLessThanOrEqual(1);
  expect(empty.chevronTop).toBe(0);

  await page.keyboard.type("Setup");
  // Enter in the title goes to the body's first line.
  await page.keyboard.press("Enter");
  await page.keyboard.type(`See [[${target}]].`);
  await expect(surface.locator("details [data-details-body]")).toContainText(`See ${target}`);
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const exported = await page.request.get(`/api/documents/${note.documentId}/export`);
  expect(exported.ok()).toBe(true);
  const markdown = await exported.text();
  expect(markdown).toContain("<details open>\n<summary>\n\n## Setup\n\n</summary>");
  expect(markdown).toContain(`See [[${target}]].`);

  // The reader: a disclosure whose summary is the heading, with its anchor, folded and opened by the keyboard.
  const shared = await page.request.post(`/api/documents/${note.documentId}/share-links`, { data: { label: "toggle heading", expiresInDays: 1 } });
  expect(shared.status()).toBe(201);
  const { link } = (await shared.json()) as { link: { path: string } };
  await page.goto(link.path);
  const article = page.locator("article");
  const disclosure = article.locator("details", { has: page.locator("summary.kh-toggle-heading") });
  const heading = disclosure.locator("summary > h2#setup");
  await expect(heading).toHaveText("Setup");
  await expect(disclosure).toHaveAttribute("open", "");
  const body = disclosure.locator(":scope > div");
  await expect(body).toContainText(`See ${target}`);
  await disclosure.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(body).toBeHidden();
  await expect(heading).toBeVisible();
  await page.keyboard.press("Space");
  await expect(body).toBeVisible();
});

// Toggle heading spec, Follow-up fixes 4: toggle HTML pasted at the end of a paragraph with text in it.
test("toggle heading: a toggle list and a toggle heading pasted as HTML at the end of a paragraph land after it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const workspaceId = await mySpace(page);
  const note = await createNote(page, workspaceId, unique("Toggle paste"), "First line\n\nSecond line");
  await page.goto(note.url);
  const surface = page.locator("main").getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  const pasteHtmlAtEndOf = async (text: string, html: string, plain: string) => {
    await surface.locator(":scope > p", { hasText: text }).click();
    await page.keyboard.press("End");
    // ProseMirror learns of a caret the browser moved on `selectionchange`, a task later than the key.
    await page.waitForTimeout(150);
    await page.evaluate(async ([markup, words]) => {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([markup], { type: "text/html" }),
        "text/plain": new Blob([words], { type: "text/plain" }),
      })]);
    }, [html, plain]);
    await page.keyboard.press("ControlOrMeta+v");
  };

  await pasteHtmlAtEndOf("First line", "<details open><summary>Pasted list</summary><div data-details-body><p>List body</p></div></details>", "Pasted list\n\nList body");
  await expect(surface.locator("details summary", { hasText: "Pasted list" })).toHaveCount(1);
  await pasteHtmlAtEndOf("Second line", "<details open><summary><h2>Pasted heading</h2></summary><div data-details-body><p>Heading body</p></div></details>", "Pasted heading\n\nHeading body");
  await expect(surface.locator("details summary.kh-toggle-heading h2", { hasText: "Pasted heading" })).toHaveCount(1);
  // Each lands as a block after its paragraph, which keeps its text.
  await expect(surface.locator(":scope > p")).toHaveText(["First line", "Second line"]);
  await expect(surface.locator(":scope > details")).toHaveCount(2);

  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const exported = await page.request.get(`/api/documents/${note.documentId}/export`);
  expect(exported.ok()).toBe(true);
  expect(await exported.text()).toContain([
    "First line",
    "<details open>\n<summary>Pasted list</summary>\n\nList body\n\n</details>",
    "Second line",
    "<details open>\n<summary>\n\n## Pasted heading\n\n</summary>\n\nHeading body\n\n</details>\n",
  ].join("\n\n"));
});
