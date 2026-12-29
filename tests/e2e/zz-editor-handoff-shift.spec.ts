import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * The read-only stand-in the page shows while the editor loads, and the editor that replaces it, lay a note
 * out alike (docs/superpowers/specs/2026-11-25-editor-page-polish-design.md, decision 1). It writes a note into
 * the E2E user's My Space, so it sorts last like zz-table-controls.spec.ts.
 */

const NOTE = [
  "Intro line with a [[Nowhere in particular]] link and some more words after it.",
  "",
  "## Plan",
  "",
  "- first bullet",
  "- second bullet",
  "- [ ] open task",
  "- [x] done task",
  // A line that ends in a wikilink: ProseMirror draws a separator <img> after it that must not grow the line.
  "- [ ] read the [[Somewhere unresolved]]",
  "- last bullet",
  "",
  "> A quoted sentence that carries a second thought.",
  "",
  // The editor's empty paragraph, as it writes it: the reader must give it a paragraph's height too.
  "<br />",
  "",
  "### Details",
  "",
  "| A | B |",
  "| - | - |",
  "| one | two |",
  "",
  "Closing paragraph.",
  "",
].join("\n");

function unique(label: string) {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

async function createNote(page: Page, markdown: string, title = unique("Handoff")) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`;
}

/** Runs before the page's own scripts: samples the article's blocks every frame and every layout shift. */
function recorder() {
  const frames: { editable: boolean; blocks: { tag: string; top: number; height: number; left: number }[]; meta: number }[] = [];
  let shift = 0;
  new PerformanceObserver(list => { for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) shift += entry.value; }).observe({ type: "layout-shift", buffered: true });
  const win = window as unknown as { __frames: typeof frames; __shift: () => number };
  win.__frames = frames;
  win.__shift = () => shift;
  const sample = () => {
    const surface = document.querySelector<HTMLElement>('main [contenteditable="true"]');
    const root = surface ?? document.querySelector<HTMLElement>("main article");
    if (root) {
      const parent = surface ? root : (root.firstElementChild as HTMLElement | null);
      const blocks = Array.from(parent?.children ?? []).map(child => {
        const box = child.getBoundingClientRect();
        return { tag: child.tagName, top: box.top + window.scrollY, height: box.height, left: box.left };
      });
      const time = document.querySelector("main header time");
      frames.push({ editable: !!surface, blocks, meta: time?.parentElement?.getBoundingClientRect().height ?? 0 });
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

test("the editor takes over without moving the article's blocks", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const url = await createNote(page, NOTE);
  await page.addInitScript(recorder);
  // Hold the lazily loaded chunks back, so the stand-in is on screen long enough to be sampled.
  await page.route("**/_next/static/chunks/**", async route => { await new Promise(resolve => setTimeout(resolve, 600)); await route.continue(); });
  await page.goto(url);
  await expect(page.locator('main [contenteditable="true"]')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);

  const result = await page.evaluate(() => {
    const win = window as unknown as { __frames: { editable: boolean; blocks: { tag: string; top: number; height: number; left: number }[]; meta: number }[]; __shift: () => number };
    const frames = win.__frames;
    const firstEditable = frames.findIndex(frame => frame.editable);
    return { before: frames[firstEditable - 1] ?? null, after: frames[firstEditable + 2] ?? null, shift: win.__shift(), count: frames.length };
  });
  expect(result.before, "the stand-in was sampled before the editor").not.toBeNull();
  expect(result.after).not.toBeNull();
  const before = result.before!;
  const after = result.after!;
  expect(after.blocks.map(block => block.tag)).toEqual(before.blocks.map(block => block.tag));
  after.blocks.forEach((block, index) => {
    const was = before.blocks[index]!;
    expect(Math.abs(block.top - was.top), `block ${index} <${block.tag}> top`).toBeLessThanOrEqual(1);
    expect(Math.abs(block.height - was.height), `block ${index} <${block.tag}> height`).toBeLessThanOrEqual(1);
    expect(Math.abs(block.left - was.left), `block ${index} <${block.tag}> left`).toBeLessThanOrEqual(1);
  });
  expect(Math.abs(after.meta - before.meta), "the meta line keeps its height").toBeLessThanOrEqual(1);
});

test("a to-do, a quote and a link read alike before and after the editor", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const url = await createNote(page, NOTE);
  await page.route("**/_next/static/chunks/**", async route => { await new Promise(resolve => setTimeout(resolve, 600)); await route.continue(); });
  await page.goto(url, { waitUntil: "commit" });
  const article = page.locator("main article").first();
  await expect(article.locator("li").first()).toBeVisible({ timeout: 20_000 });
  const read = () => page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('main [contenteditable="true"]') ?? document.querySelector<HTMLElement>("main article");
    const items = Array.from(root!.querySelectorAll("li")).map(li => {
      const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let text = walker.nextNode();
      while (text && !text.textContent?.trim()) text = walker.nextNode();
      range.selectNodeContents(text!);
      const box = range.getBoundingClientRect();
      return { text: li.textContent?.trim(), left: Math.round(box.left), top: Math.round(box.top), list: getComputedStyle(li).listStyleType, kind: li.querySelector("input") ? "input" : li.getAttribute("data-item-type") ?? "plain" };
    });
    const link = root!.querySelector("[data-unresolved-link]");
    const quote = root!.querySelector("blockquote");
    const look = (element: Element | null) => {
      if (!element) return null;
      const style = getComputedStyle(element);
      return [style.color, style.fontWeight, style.textDecorationLine, style.borderBottomStyle, style.borderLeftWidth].join(" ");
    };
    return { items, link: look(link), quote: look(quote) };
  });
  const standIn = await read();
  expect(standIn.link, "the stand-in drew the unresolved link").not.toBeNull();
  await expect(page.locator('main [contenteditable="true"] [data-unresolved-link]').first()).toBeVisible({ timeout: 20_000 });
  const editor = await read();
  expect(editor.items.map(item => item.left)).toEqual(standIn.items.map(item => item.left));
  expect(editor.items.map(item => item.top)).toEqual(standIn.items.map(item => item.top));
  // A to-do is a box with no bullet, before and after.
  expect(standIn.items.map(item => item.list)).toEqual(editor.items.map(item => item.list));
  expect(editor.items.filter(item => item.kind !== "plain").map(item => item.list)).toEqual(["none", "none", "none"]);
  expect(editor.link).toBe(standIn.link);
  expect(editor.quote).toBe(standIn.quote);
});

async function outlineOf(page: Page, url: string) {
  await page.goto(url);
  const rail = page.locator('aside[aria-label="On this page"]:visible').first();
  await expect(rail).toBeVisible(ROUND_TRIP);
  return rail.locator("li a").allTextContents();
}

test("the outline lists the same headings on the editor page and the read-only page", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  for (const markdown of ["# Opening title\n\nIntro.\n\n## Alpha\n\nText.\n\n## Beta\n\nText.\n", "Intro.\n\n## Alpha\n\nText.\n\n### Beta\n\nText.\n"]) {
    const url = await createNote(page, markdown);
    const editing = await outlineOf(page, url);
    const reading = await outlineOf(page, `${url}?revision=1`);
    console.log(JSON.stringify({ markdown: markdown.slice(0, 20), editing, reading }));
    expect(editing).toEqual(reading);
  }
});

test("reloading keeps the article within two horizontal pixels through editor handoff", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const url = await createNote(page, NOTE);
  await page.goto(url);
  const first = page.locator('main [contenteditable="true"] > p').first();
  await expect(first).toBeVisible(ROUND_TRIP);
  const initial = await first.evaluate(p => p.getBoundingClientRect().left);
  await page.addInitScript(recorder);
  await page.route("**/_next/static/chunks/**", async route => {
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.continue();
  });
  await page.reload();
  await expect(first).toBeVisible(ROUND_TRIP);
  const samples = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const win = window as unknown as { __frames: { editable: boolean; blocks: { left: number; height: number }[] }[] };
    return win.__frames.filter(frame => frame.blocks[0]?.height > 0)
      .map(frame => ({ editable: frame.editable, left: frame.blocks[0].left }));
  });
  expect(samples.some(frame => !frame.editable)).toBe(true);
  expect(samples.some(frame => frame.editable)).toBe(true);
  expect(Math.max(...samples.map(frame => Math.abs(frame.left - initial)))).toBeLessThanOrEqual(2);
});

test("Chinese and Japanese IME keys leave the page in rendered editing mode", async ({ page }) => {
  await page.goto(await createNote(page, "- [ ] 項目"));
  const editor = page.locator('main [contenteditable="true"]').first();
  await expect(editor).toBeVisible(ROUND_TRIP);
  await editor.locator("p").first().click();
  for (const text of ["中文", "日本語"]) {
    await editor.dispatchEvent("compositionstart", { data: "" });
    await page.keyboard.insertText(text);
    const consumed = await editor.evaluate((element, composing) => {
      return ["/", "Enter", "s"].filter(key => !element.dispatchEvent(new KeyboardEvent("keydown", {
        key, ctrlKey: true, cancelable: true, bubbles: true, isComposing: composing, keyCode: composing ? 13 : 229,
      })));
    }, text === "中文");
    expect(consumed).toEqual([]);
    await editor.dispatchEvent("compositionend", { data: text });
    await expect(editor).toContainText(text);
    await expect(editor.getByRole('checkbox')).not.toBeChecked();
  }
});

// Hold hydration so the first measurement is the streamed article, even on a fast machine.
// At the normal 640px measure the last space on the first line falls just outside the line box.
const WRAPPING_NOTE = [
  "How do people find a note they wrote six months ago? We asked eight writers to walk us through their last search. The Research plan and Field notes cover the full study.",
  "This paragraph should stay in place.",
].join("\n\n");

for (const mode of ["normal", "full width", "focus", "custom focus", "phone", "phone focus"] as const) {
  test(`loading a note keeps its reading position in ${mode} mode`, async ({ page }) => {
    await page.setViewportSize({ width: mode.startsWith("phone") ? 390 : 1600, height: 900 });
    const title = unique("Loading a note with a wrapping title");
    const url = await createNote(page, WRAPPING_NOTE, title);
    if (mode === "phone" || mode === "normal") await createNote(page, `See [[${title}]].`);
    await page.addInitScript(({ mode, id }) => {
      if (mode === "full width") localStorage.setItem("kh.document-full-width", "true");
      if (mode.endsWith("focus")) localStorage.setItem("kh.focus.note." + id, "true");
      if (mode === "custom focus") {
        localStorage.setItem("kh.focus.size", JSON.stringify("Large"));
        localStorage.setItem("kh.focus.font", JSON.stringify("Mono"));
        localStorage.setItem("kh.focus.narrow", "true");
        localStorage.setItem("kh.focus.relaxed", "true");
      }
    }, { mode, id: url.split("/").at(-1)! });
    let release!: () => void;
    const hydration = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/_next/static/chunks/**", async route => {
      await hydration;
      await route.continue();
    });
    const paragraph = page.locator("main article:visible p").nth(1);
    const actions = page.locator('main button[aria-label="Markdown source"], main [data-document-meta] button');
    const positions = () => actions.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().left));
    let before;
    let buttons;
    try {
      await page.goto(url, { waitUntil: "commit" });
      await expect(paragraph).toBeVisible(ROUND_TRIP);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      before = await paragraph.boundingBox();
      if (mode === "normal") buttons = await positions();
    } finally {
      release();
    }
    await expect(page.locator("main .ProseMirror")).toBeEditable(ROUND_TRIP);
    const after = await paragraph.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    for (const field of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after![field] - before![field]), field).toBeLessThanOrEqual(1);
    }
    if (buttons) {
      expect(buttons).toHaveLength(2);
      expect(await positions()).toEqual(buttons);
    }
  });
}

test("forced colors keep completed tasks, disclosure arrows and external links visible in the editor", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  const url = await createNote(page, [
    "- [x] Done", "- [ ] Open", "", "<details>", "<summary>Agenda</summary>", "",
    "Review the plan.", "", "</details>", "", "Read the [brief](https://example.org/brief).",
  ].join("\n"));
  await page.goto(url);
  const editor = page.locator("main .kh-editor");
  const done = editor.locator('li[data-checked="true"]');
  await expect(done).toBeVisible(ROUND_TRIP);
  const box = await done.evaluate(el => getComputedStyle(el, "::before").backgroundColor);
  // Forced colors would otherwise replace each masked icon's ink with the canvas.
  expect(await done.evaluate(el => getComputedStyle(el, "::after").backgroundColor)).not.toBe(box);
  expect(await editor.locator("summary").evaluate(el => getComputedStyle(el, "::before").backgroundColor)).not.toBe(box);
  expect(await editor.getByRole("link", { name: "brief" }).evaluate(el => getComputedStyle(el, "::after").backgroundColor)).not.toBe(box);
});
