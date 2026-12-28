import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/**
 * The prose measure and heading scale, read from the browser where the text is laid out
 * (reader-measure spec §4): in the editor, a read-only revision, and a shared page, at two
 * desktop widths. Sorted last for the reason zz-reading-code.spec.ts gives.
 */

const LONG = "知識庫的閱讀體驗取決於行長與層級。A paragraph long enough to wrap several times at any desktop width, mixing English and 中文. ".repeat(6);
const MARKDOWN = [
  "Opening paragraph. " + LONG, "",
  "# One", "", LONG, "",
  "## Two", "", LONG, "",
  "### Three", "", LONG, "",
  "#### Four", "", LONG, "",
  "##### Five", "", LONG, "",
  "###### Six", "", LONG, "",
  "- a list item " + LONG, "",
  "| A | B | C |", "|---|---|---|", `| ${"wide cell ".repeat(12)} | ${"wide cell ".repeat(12)} | x |`, "",
].join("\n");

type Measured = { limits: string[]; maxText: number; table: number; sizes: Record<string, number>; body: number; leading: number; above: number; below: number };

/** The widest text block, the table's width, each heading's and the body's font size, the body's leading, and the room above and below an h2, in px. */
function measure(page: Page, root: string) {
  return page.evaluate((selector): Measured => {
    const scope = document.querySelector(selector)!;
    const width = (element: Element) => element.getBoundingClientRect().width;
    const px = (element: Element | null) => (element ? parseFloat(getComputedStyle(element).fontSize) : 0);
    const text = Array.from(scope.querySelectorAll("p, ul, ol, dl, blockquote, h1, h2, h3, h4, h5, h6"));
    const h2 = scope.querySelector("h2")!;
    const box = (element: Element | null) => element!.getBoundingClientRect();
    return {
      limits: [...new Set(text.map(element => getComputedStyle(element).maxWidth))],
      maxText: Math.max(...text.map(width)),
      table: width(scope.querySelector("table")!),
      // Not the opening `#`, which is the page's title when it is first.
      sizes: Object.fromEntries(["h1", "h2", "h3", "h4", "h5", "h6"].map((tag) => [tag, px(Array.from(scope.querySelectorAll(tag)).find((element) => element.previousElementSibling) ?? null)])),
      body: px(scope.querySelector("p")),
      leading: parseFloat(getComputedStyle(scope.querySelector("p")!).lineHeight),
      above: box(h2).top - box(h2.previousElementSibling).bottom,
      below: box(h2.nextElementSibling).top - box(h2).bottom,
    };
  }, root);
}

function expectMeasured(measured: Measured) {
  expect(measured.limits).toEqual(["640px"]);
  expect(measured.maxText).toBeLessThanOrEqual(640);
  // A table is not prose: it keeps the column, wider than the measure.
  expect(measured.table).toBeGreaterThan(640);
  // Reader typography spec (2026-12-10) §1, §3.
  expect(measured.sizes).toEqual({ h1: 30, h2: 24, h3: 20, h4: 17, h5: 16, h6: 16 });
  expect(measured.body).toBe(16);
  expect(measured.leading).toBe(26);
  // A heading sits on its own section: less room below it than above it.
  expect(measured.below).toBeLessThan(measured.above);
  for (const size of Object.values(measured.sizes)) expect(size).toBeGreaterThanOrEqual(measured.body);
}

for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
  test(`at ${width}px, running text keeps the measure and headings step down to body size`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const workspaceId = await mySpace(page);
    const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Measure ${width} ${Date.now().toString(36)}`, markdown: MARKDOWN } });
    expect(created.ok()).toBe(true);
    const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
    const url = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;

    // The rendered editor.
    await page.goto(url);
    const editor = page.getByRole("textbox", { name: "Content", exact: true });
    await expect(editor).toBeEditable({ timeout: 15_000 });
    expectMeasured(await measure(page, '[role="textbox"][aria-label="Content"]'));

    // The reader, on a revision.
    await page.goto(`${url}?revision=1`);
    await expect(page.locator("article table")).toBeVisible({ timeout: 15_000 });
    expectMeasured(await measure(page, "article"));

    // A shared page.
    const shared = await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: "measure", expiresInDays: 1 } });
    const { link } = (await shared.json()) as { link: { path: string } };
    await page.goto(link.path);
    await expect(page.locator("article table")).toBeVisible({ timeout: 15_000 });
    expectMeasured(await measure(page, "article"));
  });
}

// Page-chrome spec (2026-11-20), amended 2026-12-10: Full width lifts the measure too. A stored choice is set before the
// page loads, as a reader who chose it has it; the column is the pane, so running text is as wide as the table.
test("with Full width on, running text fills the column as tables do", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => { if (localStorage.getItem("kh.document-full-width") === null) localStorage.setItem("kh.document-full-width", "true"); });
  const workspaceId = await mySpace(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Wide ${Date.now().toString(36)}`, markdown: MARKDOWN } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  const url = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  const expectWide = (measured: Measured) => {
    expect(measured.limits).toEqual(["none"]);
    expect(measured.maxText).toBeGreaterThan(900);
    // Text and table share the column: neither is wider than the other by more than the table's own borders.
    expect(Math.abs(measured.maxText - measured.table)).toBeLessThan(80);
  };

  await page.goto(url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
  expectWide(await measure(page, '[role="textbox"][aria-label="Content"]'));

  // The revision page is server-rendered narrow; the pane takes `data-full-width` once the page has hydrated.
  await page.goto(`${url}?revision=1`);
  await expect(page.locator(".kh-document-pane[data-full-width]")).toBeAttached({ timeout: 15_000 });
  await expect(page.locator("article table")).toBeVisible();
  expectWide(await measure(page, "article"));

  // Turned off again (what the menu item writes, and the event it raises), the measure is back.
  await page.evaluate(() => { localStorage.setItem("kh.document-full-width", "false"); window.dispatchEvent(new Event("kh:full-width")); });
  await expect(page.locator(".kh-document-pane[data-full-width]")).toHaveCount(0);
  expect((await measure(page, "article")).maxText).toBeLessThanOrEqual(640);
});

// In a pane under 60rem the outline is a disclosure above the text, held to the text's width, so with Full width on it
// is as wide as the text and not 640px short of it.
test("with Full width on, the outline disclosure ends where the text does", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh.document-full-width", "true"));
  const workspaceId = await mySpace(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Disclosure ${Date.now().toString(36)}`, markdown: MARKDOWN } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };

  await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}?revision=1`);
  await expect(page.locator(".kh-document-pane[data-full-width]")).toBeAttached({ timeout: 15_000 });
  const widths = await page.evaluate(() => {
    const width = (element: Element | null) => element!.getBoundingClientRect().width;
    const text = Array.from(document.querySelectorAll("article p")).find((element) => width(element) > 0);
    return { disclosure: width(document.querySelector(".kh-outline-inline > details")), text: width(text!) };
  });
  expect(widths.text).toBeGreaterThan(640);
  expect(Math.abs(widths.disclosure - widths.text)).toBeLessThan(2);
});

// Reader typography spec (2026-12-10) §4: the page's own title is 40/700 from sm up and 32/700 below it, in the
// editor, the reader and on a shared page alike.
for (const [width, height, size] of [[1440, 900, "40px"], [390, 844, "32px"]] as const) {
  test(`at ${width}px, the page's own title is ${size} bold`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const workspaceId = await mySpace(page);
    const title = `Title ${width} ${Date.now().toString(36)}`;
    const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: `# ${title}\n\nBody text.\n` } });
    expect(created.ok()).toBe(true);
    const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
    const url = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
    const expectTitle = async () => {
      const heading = page.getByRole("heading", { level: 1, name: title });
      await expect(heading).toHaveCSS("font-size", size, { timeout: 15_000 });
      await expect(heading).toHaveCSS("font-weight", "700");
    };

    await page.goto(url);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
    await expectTitle();

    await page.goto(`${url}?revision=1`);
    await expectTitle();

    const shared = await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: "title", expiresInDays: 1 } });
    const { link } = (await shared.json()) as { link: { path: string } };
    await page.goto(link.path);
    await expectTitle();
  });
}

// Reader typography spec (2026-12-10) §5: a quote keeps the text colour and draws its 3px rule in it; a callout,
// a quote in the editor's DOM, keeps its own 2px rule.
test("a quote is drawn in the text colour and a callout keeps its own rule", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspaceId = await mySpace(page);
  const markdown = ["Plain paragraph.", "", "> A quoted question?", "", "> [!NOTE]", "> A callout.", ""].join("\n");
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Quote ${Date.now().toString(36)}`, markdown } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  const url = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  const read = (root: string) => page.evaluate((selector) => {
    const scope = document.querySelector(selector)!;
    const quote = Array.from(scope.querySelectorAll("blockquote")).find((element) => !element.hasAttribute("data-callout") && element.textContent?.includes("quoted"))!;
    const callout = scope.querySelector("[data-callout]")!;
    const style = getComputedStyle(quote);
    return {
      quote: { width: style.borderLeftWidth, rule: style.borderLeftColor, text: style.color },
      paragraph: getComputedStyle(scope.querySelector("p")!).color,
      calloutWidth: getComputedStyle(callout).borderLeftWidth,
    };
  }, root);
  const expectDrawn = (measured: Awaited<ReturnType<typeof read>>) => {
    expect(measured.quote.width).toBe("3px");
    expect(measured.quote.rule).toBe(measured.quote.text);
    expect(measured.quote.text).toBe(measured.paragraph);
    expect(measured.calloutWidth).toBe("2px");
  };

  await page.goto(url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
  expectDrawn(await read('[role="textbox"][aria-label="Content"]'));

  await page.goto(`${url}?revision=1`);
  await expect(page.locator("article [data-callout]")).toBeVisible({ timeout: 15_000 });
  expectDrawn(await read("article"));

  const shared = await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: "quote", expiresInDays: 1 } });
  const { link } = (await shared.json()) as { link: { path: string } };
  await page.goto(link.path);
  await expect(page.locator("article [data-callout]")).toBeVisible({ timeout: 15_000 });
  expectDrawn(await read("article"));
});

// Reader typography spec (2026-12-10) §6: a link in prose is the text's colour and weight, underlined; an unresolved
// link is still told apart by its dashed line.
test("a link in prose takes the text's colour and weight", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspaceId = await mySpace(page);
  const markdown = ["A [linked word](https://example.com) here.", "", "**Bold [link](https://example.com)** too.", "", "See [[Nowhere at all]].", ""].join("\n");
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Links ${Date.now().toString(36)}`, markdown } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  const url = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
  const read = (root: string) => page.evaluate((selector) => {
    const scope = document.querySelector(selector)!;
    const [plain, bold] = Array.from(scope.querySelectorAll('a[href="https://example.com"]'));
    const unresolved = scope.querySelector("[data-unresolved-link]");
    return {
      paragraph: getComputedStyle(scope.querySelector("p")!).color,
      plain: { color: getComputedStyle(plain).color, line: getComputedStyle(plain).textDecorationLine, weight: Number(getComputedStyle(plain).fontWeight) },
      boldWeight: Number(getComputedStyle(bold).fontWeight),
      unresolved: unresolved ? getComputedStyle(unresolved).borderBottomStyle : null,
    };
  }, root);
  const expectLinks = (measured: Awaited<ReturnType<typeof read>>, unresolved: boolean) => {
    expect(measured.plain.color).toBe(measured.paragraph);
    expect(measured.plain.line).toContain("underline");
    expect(measured.plain.weight).toBe(400);
    expect(measured.boldWeight).toBeGreaterThanOrEqual(600);
    if (unresolved) expect(measured.unresolved).toBe("dashed");
  };

  await page.goto(url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
  expectLinks(await read('[role="textbox"][aria-label="Content"]'), true);
  // On hover the underline takes the text colour, in the editor as in the reader (§6).
  const editorLink = page.getByRole("textbox", { name: "Content", exact: true }).locator('a[href="https://example.com"]').first();
  const underline = () => editorLink.evaluate((element) => [getComputedStyle(element).textDecorationColor, getComputedStyle(element).color]);
  const [restingLine, text] = await underline();
  expect(restingLine).not.toBe(text);
  await editorLink.hover();
  await expect.poll(async () => (await underline())[0]).toBe(text);

  await page.goto(`${url}?revision=1`);
  await expect(page.locator('article a[href="https://example.com"]').first()).toBeVisible({ timeout: 15_000 });
  expectLinks(await read("article"), true);

  const shared = await page.request.post(`/api/documents/${documentId}/share-links`, { data: { label: "links", expiresInDays: 1 } });
  const { link } = (await shared.json()) as { link: { path: string } };
  await page.goto(link.path);
  await expect(page.locator('article a[href="https://example.com"]').first()).toBeVisible({ timeout: 15_000 });
  expectLinks(await read("article"), false);
});
