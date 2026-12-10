import { expect, test, type Page } from "./fixtures/test";
import { showMarkdown } from "./composer-helpers";

/**
 * Creates documents in the E2E user's own My Space, and the specs share one
 * database and run in file-name order. phase2.5-routing.spec.ts asserts that a
 * fresh My Space is empty, so this file must sort after it — which is why it is
 * named `reading-…` and not `document-…`. share-link.spec.ts relies on the same
 * ordering for the same reason.
 */

// Same budget and reasoning as phase5-authoring.spec.ts: create and save are a
// POST, a navigation and a server render.
const ROUND_TRIP = { timeout: 15_000 };

const filler = (count: number) =>
  Array.from({ length: count }, (_, index) => `Paragraph ${index} lorem ipsum dolor sit amet, consectetur adipiscing elit.`).join("\n\n");

/** Creates a document in the E2E user's own My Space and lands on it. */
async function createMySpaceDocument(page: Page, title: string, body: string): Promise<{ workspaceId: string }> {
  const workspaces = await page.request.get("/api/workspaces");
  expect(workspaces.ok()).toBe(true);
  const workspaceId = ((await workspaces.json()) as { items: { id: string; type: string }[] }).items
    .find((workspace) => workspace.type === "PERSONAL")?.id;
  if (!workspaceId) throw new Error("Personal workspace not found");
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, {
    data: { title, markdown: body },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { sourceId: string; documentId: string };
  // Outline interactions start on a settled document, without the composer's arrival refresh.
  await page.goto(`/w/${workspaceId}/knowledge/${document.sourceId}/${document.documentId}`);
  await expect(page.getByRole("region", { name: "Document content" })).toBeVisible(ROUND_TRIP);
  return { workspaceId };
}

const longDocument = ["# Runbook", filler(6), "## 請假流程", filler(14), "## Setup", filler(14), "### Install", filler(14), "## Setup", filler(14), "## Usage", filler(3)].join("\n\n");

test.describe("document outline", () => {
  test("is a rail beside the content, follows the reader, and scrolls to a heading", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createMySpaceDocument(page, `Outline ${Date.now()}`, longDocument);

    const rail = page.getByRole("complementary", { name: "On this page" });
    await expect(rail).toBeVisible();
    await expect(rail.getByRole("link")).toHaveText(["Runbook", "請假流程", "Setup", "Install", "Setup", "Usage"]);
    await expect(rail.getByRole("link", { name: "Runbook" })).toHaveAttribute("aria-current", "location");

    const historyBefore = await page.evaluate(() => window.history.length);
    await rail.getByRole("link", { name: "Install" }).click();
    await expect(page).toHaveURL(/#install$/);
    await expect(rail.getByRole("link", { name: "Install" })).toHaveAttribute("aria-current", "location");
    // Landed near the top of the pane, not left below the fold — and clear of the pinned breadcrumb bar,
    // not tucked under it (a heading's scroll margin is shorter than the bar).
    await expect
      .poll(() =>
        page.evaluate(() => {
          const pane = document.querySelector('[role="region"][aria-label="Document content"]');
          const bar = document.querySelector("[data-pinned]");
          const heading = document.getElementById("install");
          if (!pane || !bar || !heading) return null;
          const top = heading.getBoundingClientRect().top;
          return top >= bar.getBoundingClientRect().bottom && top - pane.getBoundingClientRect().top < 100;
        }),
      )
      .toBe(true);
    // Following an outline entry is not a page visit: Back must leave the document.
    expect(await page.evaluate(() => window.history.length)).toBe(historyBefore);

    // A repeated heading gets its own anchor.
    await expect(page.locator("#setup")).toHaveCount(1);
    await expect(page.locator("#setup-1")).toHaveCount(1);

    // The last section is reachable and highlighted even though it is too short to reach the top.
    await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollTo({ top: pane.scrollHeight }));
    await expect(rail.getByRole("link", { name: "Usage" })).toHaveAttribute("aria-current", "location");
  });

  test("a long outline keeps the heading being read in view, and shows its scrollbar only under the pointer", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 560 });
    const headings = Array.from({ length: 40 }, (_, index) => `## Section ${index + 1}\n\n${filler(6)}`).join("\n\n");
    await createMySpaceDocument(page, `Long outline ${Date.now()}`, headings);

    const rail = page.getByRole("complementary", { name: "On this page" });
    await expect(rail).toBeVisible();
    expect(await rail.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

    const thumb = () => rail.evaluate((element) => getComputedStyle(element).scrollbarColor);
    await page.mouse.move(700, 20);
    const rest = await thumb();
    await rail.hover();
    expect(await thumb()).not.toBe(rest);
    await page.mouse.move(700, 20);
    await expect.poll(thumb).toBe(rest);

    await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollTo({ top: pane.scrollHeight }));
    const last = rail.getByRole("link", { name: "Section 40" });
    await expect(last).toHaveAttribute("aria-current", "location");
    // Inside the rail's own box, not merely scrolled to by the page.
    await expect
      .poll(() => rail.evaluate((box) => {
        const link = box.querySelector("[aria-current]")!.getBoundingClientRect();
        const frame = box.getBoundingClientRect();
        return link.top >= frame.top && link.bottom <= frame.bottom;
      }))
      .toBe(true);
  });

  test("is a disclosure above the content when the pane is narrow, and a tab in the inspector", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await createMySpaceDocument(page, `Outline narrow ${Date.now()}`, longDocument);

    await expect(page.getByRole("complementary", { name: "On this page" })).toBeHidden();
    const disclosure = page.getByRole("group").filter({ hasText: "On this page" }).first();
    await disclosure.getByText("On this page").click();
    await disclosure.getByRole("link", { name: "請假流程" }).click();
    await expect(page).toHaveURL(/#%E8%AB%8B%E5%81%87%E6%B5%81%E7%A8%8B$/);

    await page.getByRole("button", { name: "Details" }).first().click();
    await page.getByRole("tab", { name: "Outline" }).click();
    await expect(page.getByRole("navigation", { name: "Document outline" }).getByRole("link")).toHaveCount(6);
  });

  test("a document with a single heading has no outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createMySpaceDocument(page, `No outline ${Date.now()}`, "# Only one\n\nJust text.");
    await expect(page.getByRole("complementary", { name: "On this page" })).toHaveCount(0);
    await page.getByRole("button", { name: "Details" }).first().click();
    await expect(page.getByRole("tab", { name: "Outline" })).toHaveCount(0);
  });

  test("a historical revision shows that revision's outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const title = `Outline history ${Date.now()}`;
    await createMySpaceDocument(page, title, "## One\n\ntext\n\n## Two\n\ntext\n");
    const documentUrl = page.url();

    await page.goto(`${documentUrl}/edit`);
    // `main form` + first(): the repo's convention for the editor (see phase5-authoring) —
    // a route transition can leave a hidden duplicate of the form, and a bare label matches both.
    const editorForm = page.locator("main");
    await (await showMarkdown(editorForm)).fill("## One\n\ntext\n\n## Two\n\ntext\n\n## Three\n\ntext\n");
    // The route transition can leave a hidden duplicate form; read the one in the live document region.
    const content = page.getByRole("region", { name: "Document content" });
    await expect(content.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
    await expect(page).toHaveURL(documentUrl, ROUND_TRIP);
    // The outline belongs to rendered headings, and the Markdown source keeps none (2026-12-06).
    await content.getByRole("button", { name: "Markdown source", exact: true }).click();
    await expect(content.getByRole("textbox", { name: "Content", exact: true })).toBeVisible(ROUND_TRIP);

    const rail = page.getByRole("complementary", { name: "On this page" });
    await expect(rail.getByRole("link")).toHaveText(["One", "Two", "Three"]);
    await page.goto(`${documentUrl}?revision=1`);
    await expect(rail.getByRole("link")).toHaveText(["One", "Two"]);
  });
});
