import { expect, test, type Locator, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/**
 * Reader chrome (docs/superpowers/specs/2026-11-25-reader-chrome-polish-design.md): the title before its meta line,
 * Read only as a badge with a popover, the breadcrumb that keeps the page's name, an icon-only Share, and a table that
 * scrolls sideways only where its words do not fit. It writes into the E2E user's My Space, so it sorts last.
 */

const ROUND_TRIP = { timeout: 15_000 };
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const TABLE = [
  "| metric | headcount_daily | owner_email_address |",
  "| --- | --- | --- |",
  "| attendance | headcount_daily_rollup | someone.with.a.long.name@example.com |",
].join("\n");
/** One long column beside short ones, and more than one word in every short one's way. */
const WORDY = [
  "| Table | Refresh | Owner | Consumers | Retention | Notes |",
  "| --- | --- | --- | --- | --- | --- |",
  "| headcount | Hourly | Platform | Recruiting | Seven years | Counts everyone employed on the day at midnight, contractors left out, and is rebuilt from the attendance feed whenever a correction reaches it after the fact. |",
  "| attendance | Daily | Operations | Compensation | Eighteen months | One line for each person and day, taken from the badge readers and the shift plan, with the reason when the two disagree and someone has settled which of them is right. |",
].join("\n");
const ADDRESS = "https://example.com/handbook/peopleoperations/attendance/howthedailyheadcountiscounted/2026/therulebookofeverysinglecount";
const ADDRESSES = ["| Subject | Where |", "| --- | --- |", `| Headcount | ${ADDRESS} |`, `| Attendance | [attendance_daily_rollup](${ADDRESS}) |`].join("\n");
const MARKDOWN = (title: string, table = TABLE) => `# ${title}\n\nA paragraph that opens the page.\n\n## Numbers\n\n${table}\n\nAfter the table.\n`;

function unique(label: string) {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** A synced folder source with `handbook/leave.md`, which is read only; returns where to open it. */
async function syncedPage(page: Page, table = TABLE) {
  const workspaceId = await mySpace(page);
  const request = page.request;
  const title = "Leave policy";
  const files = [{ path: "handbook/leave.md", bytes: Buffer.from(MARKDOWN(title, table), "utf8") }];
  const staged = await request.post(`/api/workspaces/${workspaceId}/source-imports`, {
    data: { sourceName: unique("Sample wiki"), rootName: "Knowledge folder", manifest: files.map((f, i) => ({ uploadKey: `m${i}`, relativePath: f.path, kind: "MARKDOWN", size: f.bytes.length })) },
  });
  expect(staged.ok()).toBe(true);
  const { snapshotId } = (await staged.json()) as { snapshotId: string };
  const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = { entries: JSON.stringify(files.map((_, i) => ({ uploadKey: `m${i}`, field: `f${i}` }))) };
  files.forEach((f, i) => { multipart[`f${i}`] = { name: "leave.md", mimeType: "text/markdown", buffer: f.bytes }; });
  expect((await request.post(`/api/source-imports/${snapshotId}/entries`, { multipart })).ok()).toBe(true);
  expect((await request.post(`/api/source-imports/${snapshotId}/finalize`, { data: {} })).ok()).toBe(true);
  const applied = await request.post(`/api/source-imports/${snapshotId}/apply`, { data: {} });
  expect(applied.ok()).toBe(true);
  const { sourceId } = (await applied.json()) as { sourceId: string };
  const tree = await (await request.get(`/api/workspaces/${workspaceId}/sources/${sourceId}/tree`)).json() as { tree: { type: string; documentId?: string }[] };
  const documentId = tree.tree.find((item) => item.type === "document")!.documentId!;
  return { workspaceId, sourceId, documentId, title, url: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}

async function writersNote(page: Page, table = TABLE) {
  const workspaceId = await mySpace(page);
  const title = unique("Writer note");
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: MARKDOWN(title, table) } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  return { title, url: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}

const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const scrolls = (region: Locator) => region.evaluate((element) => element.scrollWidth > element.clientWidth);

/** The words of a table that are drawn over more than one line. */
const splitWords = (region: Locator) => region.evaluate((element) => {
  const split: string[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (const word of node.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) split.push(word[0]);
    }
  }
  return split;
});

test.describe("a read-only synced page", () => {
  test("phone: the title comes first, the badge explains itself from the keyboard, the table keeps its words whole", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const doc = await syncedPage(page);
    await page.goto(doc.url);
    const title = page.locator("main article h1").first();
    await expect(title).toHaveText(doc.title, ROUND_TRIP);
    const meta = page.locator("[data-document-meta]");
    await expect(meta).toContainText("Updated");
    const [titleBox, metaBox] = await Promise.all([title.boundingBox(), meta.boundingBox()]);
    expect(titleBox!.y).toBeLessThan(metaBox!.y);
    expect(titleBox!.y).toBeLessThan(160);
    // The meta line is one badge and a short line, not three lines of prose above the title.
    expect(metaBox!.height).toBeLessThan(60);
    expect(await noPageScroll(page)).toBe(true);

    const badge = meta.getByRole("button", { name: "Read only" });
    expect((await badge.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await badge.focus();
    await page.keyboard.press("Enter");
    const popup = page.getByRole("dialog").filter({ hasText: "Edit the file in your folder" });
    await expect(popup).toBeVisible();
    const update = popup.getByRole("link", { name: "update from folder" });
    await expect(update).toBeVisible();
    await expect(update).toHaveCSS("text-decoration-line", "underline");
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
    await expect(badge).toBeFocused();

    const region = page.getByRole("region", { name: "Table", exact: true });
    await region.scrollIntoViewIfNeeded();
    const facts = await region.evaluate((element) => {
      const style = getComputedStyle(element);
      const cell = [...element.querySelectorAll("th")].find((item) => item.textContent === "headcount_daily")!;
      const range = document.createRange();
      range.selectNodeContents(cell);
      return { scrolls: element.scrollWidth > element.clientWidth, tabIndex: element.getAttribute("tabindex"), overflowY: style.overflowY, tall: element.scrollHeight > element.clientHeight + 1, lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size };
    });
    expect(facts.scrolls).toBe(true);
    expect(facts.tabIndex).toBe("0");
    expect(facts.overflowY).toBe("hidden");
    expect(facts.tall).toBe(false);
    expect(facts.lines).toBe(1);
    expect(await noPageScroll(page)).toBe(true);
  });

  test("phone: the breadcrumb keeps the page's name whole and folds the middle into a menu", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const doc = await syncedPage(page);
    await page.goto(doc.url);
    const nav = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(nav.locator("[aria-current=page]")).toHaveText(doc.title, ROUND_TRIP);
    const whole = await nav.locator("[aria-current=page]").evaluate((element) => element.scrollWidth <= element.clientWidth + 1);
    expect(whole).toBe(true);
    await expect(nav.getByText("handbook", { exact: true })).toBeHidden();
    const more = nav.getByRole("button", { name: /more level/ });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "handbook" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("desktop: every level is shown, the table fits whole with no scrollbar, and the title is first", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const doc = await syncedPage(page);
    await page.goto(doc.url);
    const title = page.locator("main article h1").first();
    await expect(title).toHaveText(doc.title, ROUND_TRIP);
    const nav = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(nav.getByText("handbook", { exact: true })).toBeVisible();
    await expect(nav.getByRole("button", { name: /more level/ })).toBeHidden();
    const [titleBox, metaBox] = await Promise.all([title.boundingBox(), page.locator("[data-document-meta]").boundingBox()]);
    expect(titleBox!.y).toBeLessThan(metaBox!.y);
    const region = page.getByRole("region", { name: "Table", exact: true });
    const facts = await region.evaluate((element) => ({ scrolls: element.scrollWidth > element.clientWidth, tabIndex: element.getAttribute("tabindex") }));
    expect(facts).toEqual({ scrolls: false, tabIndex: null });
  });

  // Fixes from the interface review, §9 (2026-12-27): a wide table cut "Refresh" in two beside a column with room to spare.
  test("desktop: a word is cut nowhere in a table, a written address is, and paper cuts nothing off", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto((await syncedPage(page, WORDY)).url);
    const region = page.getByRole("region", { name: "Table", exact: true });
    await expect(region).toContainText("Compensation", ROUND_TRIP);
    expect(await splitWords(region)).toEqual([]);
    expect(await scrolls(region)).toBe(false);
    // No room for its words: it scrolls, and can be scrolled from the keyboard.
    await page.setViewportSize(PHONE);
    await expect.poll(() => scrolls(region)).toBe(true);
    expect(await splitWords(region)).toEqual([]);
    await expect(region).toHaveAttribute("tabindex", "0");
    await page.emulateMedia({ media: "print" });
    expect(await scrolls(region)).toBe(false);
    await page.emulateMedia({ media: "screen" });

    await page.setViewportSize(DESKTOP);
    await page.goto((await syncedPage(page, ADDRESSES)).url);
    await expect(region).toContainText(ADDRESS, ROUND_TRIP);
    expect(await splitWords(region)).toEqual([ADDRESS]);
    expect(await scrolls(region)).toBe(false);
  });
});

test.describe("a writer's own note", () => {
  test("desktop: the editor's table keeps its words whole too, and lets a written address break", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const region = page.locator("main .kh-editor .kh-markdown-table").first();
    await page.goto((await writersNote(page, WORDY)).url);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
    expect(await splitWords(region)).toEqual([]);
    expect(await scrolls(region)).toBe(false);
    await page.goto((await writersNote(page, ADDRESSES)).url);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
    expect(await splitWords(region)).toEqual([ADDRESS]);
    expect(await scrolls(region)).toBe(false);
  });

  test("desktop: the title is above its meta line, and Share is the icon alone", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const note = await writersNote(page);
    await page.goto(note.url);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
    const title = page.locator("main .kh-editor h1").first();
    const meta = page.locator("[data-document-meta]");
    await expect(meta).toContainText("Updated");
    await expect(page.locator("[data-title-meta]")).toHaveCount(1);
    const [titleBox, metaBox] = await Promise.all([title.boundingBox(), meta.boundingBox()]);
    expect(titleBox!.y).toBeLessThan(metaBox!.y);
    const share = page.getByRole("button", { name: "Share link…" });
    await expect(share).toBeVisible();
    await expect(share).toHaveText("");
    // The saved page does not carry the slot.
    expect(await page.locator("main .kh-editor").first().evaluate((element) => element.textContent?.includes("Updated"))).toBe(true);
  });

  test("phone: Share is the icon alone, and the editor's table scrolls sideways only", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const note = await writersNote(page);
    await page.goto(note.url);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
    const share = page.getByRole("button", { name: "Share link…" });
    await expect(share).toBeVisible();
    await expect(share).toHaveText("");
    const title = page.locator("main .kh-editor h1").first();
    const [titleBox, metaBox] = await Promise.all([title.boundingBox(), page.locator("[data-document-meta]").boundingBox()]);
    expect(titleBox!.y).toBeLessThan(metaBox!.y);
    const region = page.locator("main .kh-editor .kh-markdown-table").first();
    const facts = await region.evaluate((element) => ({ scrolls: element.scrollWidth > element.clientWidth, overflowY: getComputedStyle(element).overflowY }));
    expect(facts).toEqual({ scrolls: true, overflowY: "hidden" });
    expect(await noPageScroll(page)).toBe(true);
  });
});

/**
 * The page's own name gives way last: it is drawn whole (its text's width against the box it was given; a scrollWidth
 * check rounds away the fraction of a pixel an ellipsis needs), or the first level has already given all it can.
 */
async function expectPageNameLast(page: Page, title: string) {
  const nav = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(nav.locator("[aria-current=page]")).toHaveText(title, ROUND_TRIP);
  const facts = await nav.evaluate((element) => {
    const name = element.querySelector("[aria-current=page]")!;
    const first = element.querySelector<HTMLElement>("[data-crumb=first]")!;
    const range = document.createRange();
    range.selectNodeContents(name);
    const facts = { text: range.getBoundingClientRect().width, box: name.getBoundingClientRect().width, first: first.getBoundingClientRect().width, firstMin: 0 };
    // min-width is `min(3ch, 16%)`, which computed style leaves unresolved: lay the item out at nothing to read it.
    first.style.flex = "0 0 0px";
    facts.firstMin = first.getBoundingClientRect().width;
    first.style.flex = "";
    return facts;
  });
  if (facts.text > facts.box) expect(facts.first, `"${title}" is cut while the first level could give more`).toBeLessThanOrEqual(facts.firstMin + 0.5);
  return facts;
}

test.describe("on a touch phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("the Read only control has a touch target and opens the underlined update link", async ({ page }) => {
    await page.goto((await syncedPage(page)).url);
    const badge = page.locator("[data-document-meta]").getByRole("button", { name: "Read only" });
    await expect(badge).toBeVisible(ROUND_TRIP);
    expect((await badge.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await badge.tap();
    const update = page.getByRole("dialog").getByRole("link", { name: "update from folder" });
    await expect(update).toBeInViewport({ ratio: 1 });
    await expect(update).toHaveCSS("text-decoration-line", "underline");
  });

  test("the breadcrumb gives way at its first level before the page's name, three levels deep and two", async ({ page }) => {
    const doc = await syncedPage(page);
    await page.goto(doc.url);
    await expectPageNameLast(page, doc.title);

    const workspaceId = await mySpace(page);
    const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: "Onboarding guide", markdown: "Body.\n" } });
    expect(created.ok()).toBe(true);
    const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
    await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}`);
    // Two levels: the first is also the parent, and still gives way before the name.
    await expectPageNameLast(page, "Onboarding guide");
    expect(await noPageScroll(page)).toBe(true);
  });
});
