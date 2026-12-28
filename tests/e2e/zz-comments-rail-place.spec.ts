import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";
import { createReviewDocument, selectPassage } from "./fixtures/document-review";
import { phase3Origin } from "./fixtures/phase3-identities";
import { projectReviewBlocks } from "../../src/modules/knowledge/domain/review-anchor";

/** The comments rail and the text beside it (`docs/superpowers/specs/2026-12-27-ui-review-fixes-design.md` §2 and §8). */
const paragraphs = (from: number) => Array.from({ length: 12 }, (_, i) => `Paragraph ${from + i}: a clear recommendation with enough context for a colleague to review, and to say where they would do it another way.`).join("\n\n");
const MARKDOWN = `## Alpha\n\n${paragraphs(1)}\n\n## Beta\n\n${paragraphs(13)}\n`;

async function documentWithDiscussion(request: APIRequestContext, start = "Paragraph 2:") {
  const doc = await createReviewDocument(request, MARKDOWN);
  await comment(request, doc, start, "A reviewer's remark");
  return doc;
}

async function comment(request: APIRequestContext, doc: { revisionId: string; links: { path: string }[] }, start: string, body: string) {
  const viewer = phase3Origin("viewer");
  const block = projectReviewBlocks(MARKDOWN).find((candidate) => candidate.text.startsWith(start))!;
  const created = await request.post(`${viewer}/api/share-review/threads`, { headers: { Origin: viewer }, data: {
    token: doc.links[0].path.split("/").pop(), expectedRevisionId: doc.revisionId, idempotencyKey: crypto.randomUUID(), body,
    anchor: { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 0, endUtf16: 11, exact: block.text.slice(0, 11), prefix: "", suffix: block.text.slice(11, 75) },
  } });
  expect(created.status()).toBe(201);
}

type Frame = { x: number; y: number; width: number; rail: boolean };
/** Writes down, from the first frame that shows the text on, where its first paragraph is and whether the rail stands beside it. */
async function watchFrames(page: Page) {
  await page.addInitScript(() => {
    const seen: unknown[] = [];
    (window as unknown as { __frames: unknown[] }).__frames = seen;
    const frame = () => {
      const paragraph = [...document.querySelectorAll("[data-review-document] p")].find((element) => element.getClientRects().length);
      if (paragraph) {
        const box = paragraph.getBoundingClientRect();
        const rail = [...document.querySelectorAll<HTMLElement>(".kh-review-panel")].some((element) => element.getClientRects().length);
        const now = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), rail };
        if (JSON.stringify(seen.at(-1)) !== JSON.stringify(now)) seen.push(now);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  return () => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);
}

/** Holds the discussions back, so that what the page does without them can be seen. */
async function holdDiscussions(page: Page, documentId: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/api/documents/${documentId}/review-threads`, async (route) => { await held; await route.continue().catch(() => undefined); });
  return () => release();
}

const rail = (page: Page) => page.getByRole("complementary", { name: "Document comments" });
const drawer = (page: Page) => page.getByRole("dialog", { name: "Comments", exact: true });
const cards = (page: Page) => page.locator("[data-review-thread]").filter({ visible: true });
const editor = (page: Page) => page.getByRole("textbox", { name: "Content", exact: true });
/** Answers the one discussion there is, in the rail. */
async function reply(page: Page, words: string) {
  await expect(cards(page)).toHaveCount(1);
  await cards(page).getByRole("button", { name: "Reply", exact: true }).click();
  await page.getByRole("textbox", { name: "Reply", exact: true }).filter({ visible: true }).fill(words);
  await cards(page).locator("form").getByRole("button", { name: "Reply", exact: true }).click();
  await expect(cards(page)).toContainText(words);
}

// 1488: the outline gives its place to the rail. 1100: the text is narrower than its measure, so the marks' margin wraps it too.
for (const width of [1488, 1100]) {
  test(`a document whose comments await its owner does not move while it opens, at ${width}px`, async ({ page, request }) => {
    const doc = await documentWithDiscussion(request);
    await page.setViewportSize({ width, height: 900 });
    const frames = await watchFrames(page);
    const release = await holdDiscussions(page, doc.documentId);
    await page.goto(doc.href);
    await expect(editor(page)).toBeVisible();
    // Nothing has said what the comments are yet, and their place is there.
    await expect(rail(page)).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    release();
    await expect(cards(page)).toHaveCount(1);
    await expect(page.locator("[data-review-marker]")).toBeVisible();
    await page.waitForTimeout(300);
    expect(await frames()).toEqual([{ ...(await frames())[0], rail: true }]);
  });
}

test("the comments have their place though the page is called loaded before its text is shown", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1488, height: 900 });
  // What the server sent waits hidden for a frame to be shown in, and the load event may come before that frame. Here it does
  // every time, and React, which would else draw the page itself, comes later.
  await page.route("**/_next/static/chunks/**", async (route) => { await new Promise((resolve) => setTimeout(resolve, 700)); await route.continue(); });
  await page.addInitScript(() => {
    const draw = window.requestAnimationFrame.bind(window);
    let waiting: FrameRequestCallback[] | null = [];
    window.requestAnimationFrame = (callback) => waiting ? waiting.push(callback) : draw(callback);
    document.addEventListener("DOMContentLoaded", () => {
      window.dispatchEvent(new Event("load"));
      const held = waiting ?? [];
      waiting = null;
      held.forEach((callback) => draw(callback));
    });
  });
  const frames = await watchFrames(page);
  await page.goto(doc.href);
  await expect(cards(page)).toHaveCount(1);
  await expect(editor(page)).toBeVisible();
  expect((await frames())[0].rail).toBe(true);
  expect(new Set((await frames()).map((frame) => `${frame.x} ${frame.width}`)).size).toBe(1);
});

test("comments the owner has closed do not appear and go again", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Close comments", exact: true }).click();
  await expect(rail(page)).toBeHidden();
  const frames = await watchFrames(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Show comments, 1 comments" })).toBeVisible();
  await expect(editor(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await frames()).toEqual([{ ...(await frames())[0], rail: false }]);
  // Something new brings it back, in its place from the start.
  await comment(request, doc, "Paragraph 4:", "Something new");
  const again = await watchFrames(page);
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  expect((await again())[0].rail).toBe(true);
});

test("a link to one discussion has its rail there from the start, though it was closed before", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  const owner = phase3Origin("reviewOwner");
  const { threads } = await (await request.get(`${owner}/api/documents/${doc.documentId}/review-threads`)).json();
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Close comments", exact: true }).click();
  const frames = await watchFrames(page);
  await page.goto(`${doc.href}?thread=${threads[0].id}`);
  await expect(cards(page)).toHaveCount(1);
  await expect(editor(page)).toBeVisible();
  expect(new Set((await frames()).map((frame) => `${frame.x} ${frame.width} ${frame.rail}`)).size).toBe(1);
  expect((await frames())[0].rail).toBe(true);
});

test("opening the comments by hand does not swing the text to the right first", async ({ page, request }) => {
  const doc = await createReviewDocument(request, MARKDOWN);
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  const entry = page.getByRole("button", { name: /^Show comments/ });
  await expect(entry).toBeVisible();
  await expect(editor(page)).toBeVisible();
  const walked = await page.evaluate(async () => {
    const paragraph = [...document.querySelectorAll("[data-review-document] p")].find((element) => element.getClientRects().length)!;
    const at = () => paragraph.getBoundingClientRect().x;
    const path = [at()];
    [...document.querySelectorAll<HTMLElement>("button")].find((button) => /^Show comments/.test(button.getAttribute("aria-label") ?? "") && button.getClientRects().length)!.click();
    const start = performance.now();
    while (performance.now() - start < 400) { await new Promise(requestAnimationFrame); path.push(at()); }
    return path;
  });
  await expect(rail(page)).toBeVisible();
  // To the left as far as the rail needs, or not at all.
  expect(Math.max(...walked)).toBeLessThanOrEqual(walked[0] + 0.5);
});

test("an open rail steps aside for the side peek and for a narrow window, and is back when there is room", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  const beside = await createReviewDocument(request, "A second document to look at.");
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  await expect(rail(page)).toBeVisible();
  await expect(cards(page)).toHaveCount(1);

  await page.setViewportSize({ width: 740, height: 900 });
  await expect(rail(page)).toBeHidden();
  await expect(page.getByRole("button", { name: /^Show comments/ })).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1680, height: 900 });
  await expect(rail(page)).toBeVisible();

  // What is being written survives stepping aside.
  await cards(page).getByRole("button", { name: "Reply", exact: true }).click();
  await page.getByRole("textbox", { name: "Reply", exact: true }).filter({ visible: true }).fill("Half an answer");
  await page.evaluate(({ documentId, sourceId }) => window.dispatchEvent(new CustomEvent("kh:request-peek", { detail: { documentId, sourceId } })), beside);
  const peek = page.getByTestId("side-peek");
  await expect(peek).toContainText("A second document to look at.", { timeout: 15_000 });
  await expect(rail(page)).toBeHidden();
  await expect(drawer(page)).toHaveCount(0);
  // On purpose, the comments open over both.
  await page.getByRole("button", { name: /^Show comments/ }).click();
  const reply = page.getByRole("textbox", { name: "Reply", exact: true }).filter({ visible: true });
  await expect(drawer(page)).toBeVisible();
  await expect(reply).toHaveValue("Half an answer");
  await reply.fill("Half an answer, and more of it");
  await page.getByRole("button", { name: "Close comments", exact: true }).filter({ visible: true }).click();
  await expect(drawer(page)).toHaveCount(0);
  await peek.getByRole("button", { name: "Close preview" }).click();
  await expect(peek).toHaveCount(0);
  await expect(rail(page)).toBeVisible();
  await cards(page).click();
  await expect(reply).toHaveValue("Half an answer, and more of it");
});

test("an edit being written is kept when the panel changes its shape", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  await reply(page, "Yes, with the pool");
  await cards(page).getByRole("button", { name: "Reply options" }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Edit comment", exact: true }).filter({ visible: true });
  await field.fill("Yes, with the pool, and");
  await page.setViewportSize({ width: 740, height: 900 });
  await expect(field).toHaveCount(0);
  await page.getByRole("button", { name: /^Show comments/ }).click();
  await expect(drawer(page)).toBeVisible();
  await expect(field).toHaveValue("Yes, with the pool, and");
  await field.fill("Yes, with the pool, and off peak");
  await page.getByRole("button", { name: "Close comments", exact: true }).filter({ visible: true }).click();
  await expect(drawer(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1680, height: 900 });
  await cards(page).click();
  await expect(field).toHaveValue("Yes, with the pool, and off peak");
  await page.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
  await expect(cards(page)).toContainText("Yes, with the pool, and off peak");
  await expect(field).toHaveCount(0);
});

test("coming back does not open the rail for comments the owner has answered since", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  await reply(page, "Answered");
  await page.getByRole("button", { name: "Close comments", exact: true }).click();
  await expect(rail(page)).toBeHidden();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home" }).click();
  await expect(editor(page)).toHaveCount(0);
  // The page is shown as it was first answered, when the comment still waited.
  await page.goBack();
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Show comments, 1 comment/ })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(rail(page)).toBeHidden();
});

test("a comment being started is kept when the panel changes its shape", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  await expect(cards(page)).toHaveCount(1);
  const field = page.getByRole("textbox", { name: "Add comment", exact: true }).filter({ visible: true });
  await expect(editor(page)).toBeEditable({ timeout: 15_000 });
  await selectPassage(page, "Paragraph 1");
  await page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: "Comment on selection" }).click();
  await field.fill("Started beside the text");
  await page.setViewportSize({ width: 740, height: 900 });
  await expect(field).toHaveCount(0);
  await page.getByRole("button", { name: /^Show comments/ }).click();
  await expect(drawer(page)).toBeVisible();
  await expect(field).toHaveValue("Started beside the text");
  await field.fill("Started beside the text, finished over it");
  await page.setViewportSize({ width: 1680, height: 900 });
  await expect(rail(page)).toBeVisible();
  // The drawer slides out with the words still in it.
  await expect(drawer(page)).toHaveCount(0);
  await expect(field).toHaveValue("Started beside the text, finished over it");
  // Closed on purpose it is given up, and does not turn up under the next passage.
  await page.getByRole("button", { name: "Close comments", exact: true }).filter({ visible: true }).click();
  await page.locator("[data-review-document] p").filter({ hasText: "Paragraph 3:" }).hover();
  await page.locator("[data-hovered]").getByRole("button", { name: /^Comment on paragraph/ }).click();
  await expect(field).toHaveValue("");
});
