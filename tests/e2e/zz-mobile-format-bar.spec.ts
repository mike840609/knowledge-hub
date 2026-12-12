import { devices } from "@playwright/test";
import { expect, test, type Locator, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * The formatting bar above a phone's keyboard (docs/superpowers/specs/2026-12-05-mobile-format-bar-design.md), in a
 * Pixel 7 context (Chromium, touch, no hover), each command read back from the saved Markdown. It writes documents into
 * the E2E user's My Space, so it sorts last like the other editor specs.
 */

async function openNote(page: Page, markdown: string) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Phone ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  await page.goto(`/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`);
  const surface = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(surface).toBeEditable(ROUND_TRIP);
  await expect(page.locator(".kh-format-bar")).toBeAttached(ROUND_TRIP);
  return { surface, documentId: created.documentId };
}

const exported = async (page: Page, documentId: string) => (await page.request.get(`/api/documents/${documentId}/export`)).text();
const bar = (page: Page) => page.getByRole("toolbar", { name: "Text formatting" });

/** Taps the line whose text is `text` and puts the caret at its end, settled for ProseMirror. */
async function caretAtEnd(page: Page, line: Locator, text: string) {
  await line.tap();
  await page.keyboard.press("End");
  await expect.poll(() => page.evaluate((expected) => {
    const selection = window.getSelection();
    return !!selection?.isCollapsed && selection.focusNode?.textContent === expected && selection.focusOffset === expected.length;
  }, text)).toBe(true);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("selectionchange"));
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  await page.waitForTimeout(150);
}

test.describe("on a phone", () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  test.use(phone);

  test("narrow phones keep every tool within two rows across both toolbar pages", async ({ page }) => {
    const { surface } = await openNote(page, "Plain line\n");
    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Plain line$/ }), "Plain line");
    const toolbar = bar(page);
    const more = toolbar.getByRole("button", { name: "More formatting" });
    for (const width of [320, 360, 375, 390, 393, 403]) {
      await page.setViewportSize({ width, height: 700 });
      await expect(more).toBeVisible();
      const labels = new Set<string>();
      for (const expanded of [false, true]) {
        await expect(more).toHaveAttribute("aria-expanded", String(expanded));
        const controls = await toolbar.getByRole("button").evaluateAll(buttons => buttons.map(button => ({
          ...button.getBoundingClientRect().toJSON(), label: button.getAttribute("aria-label"),
        })));
        expect(new Set(controls.map(item => item.top)).size).toBeLessThanOrEqual(2);
        for (const item of controls) {
          expect(item.width).toBeGreaterThanOrEqual(44);
          expect(item.height).toBeGreaterThanOrEqual(44);
          expect(item.right).toBeLessThanOrEqual(width);
          labels.add(item.label);
        }
        await more.tap();
        await expect(surface).toBeFocused();
      }
      expect(labels.size).toBe(18);
    }
    await page.setViewportSize({ width: 412, height: 700 });
    await expect(more).toBeHidden();
    await expect(toolbar.getByRole("button")).toHaveCount(17);
  });

  test("shows above the keyboard while the text has focus, and follows the visual viewport", async ({ page }) => {
    const { surface } = await openNote(page, "Plain line\n");
    await expect(bar(page)).toBeHidden();
    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Plain line$/ }), "Plain line");
    await expect(bar(page)).toBeVisible();
    const gap = async () => page.evaluate(() => {
      const box = document.querySelector(".kh-format-bar")!.getBoundingClientRect();
      const viewport = window.visualViewport!;
      return Math.abs(box.bottom - (viewport.offsetTop + viewport.height));
    });
    await expect.poll(gap).toBeLessThanOrEqual(1);
    const barBottom = () => page.evaluate(() => document.querySelector(".kh-format-bar")!.getBoundingClientRect().bottom);
    // Every button is a 44px target, and the bar wraps rather than hiding its right-hand actions.
    const sizes = await bar(page).getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return { left: box.left, right: box.right, width: box.width, height: box.height, top: Math.round(box.top) };
    }));
    for (const size of sizes) { expect(size.width).toBeGreaterThanOrEqual(44); expect(size.height).toBeGreaterThanOrEqual(44); }
    expect(new Set(sizes.map((size) => size.top)).size).toBeLessThanOrEqual(2);
    const barBox = (await bar(page).boundingBox())!;
    for (const size of sizes) { expect(size.left).toBeGreaterThanOrEqual(barBox.x - 1); expect(size.right).toBeLessThanOrEqual(barBox.x + barBox.width + 1); }
    const heights = await page.evaluate(() => {
      const bar = document.querySelector(".kh-format-bar")!;
      const editor = document.querySelector(".kh-editor")!;
      return { bar: bar.getBoundingClientRect().height, margin: Number.parseFloat(getComputedStyle(editor).marginBottom) };
    });
    expect(heights.margin).toBeGreaterThanOrEqual(heights.bar - 1);
    // A keyboard coming up shrinks the visual viewport and leaves the window's innerHeight alone. Emulation has no
    // keyboard, so stand in a visual viewport that differs from the window and let the window's resize reach the bar:
    // it must follow that bottom (540), which a bar placed by innerHeight (839) would not.
    const inner = await page.evaluate(() => window.innerHeight);
    await page.evaluate(() => {
      Object.defineProperty(window, "visualViewport", { configurable: true, value: Object.assign(new EventTarget(), { height: 500, offsetTop: 40 }) });
      window.dispatchEvent(new Event("resize"));
    });
    await expect.poll(barBottom).toBeCloseTo(540, 0);
    expect(await page.evaluate(() => window.innerHeight)).toBe(inner);
    // Hide keyboard puts it away with the focus.
    await bar(page).getByRole("button", { name: "Hide keyboard" }).tap();
    await expect(bar(page)).toBeHidden();
    await expect(surface).not.toBeFocused();
  });

  test("has its top and room in the same task that shows it, before any frame", async ({ page }) => {
    await openNote(page, "Plain line\n");
    const seen = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>(".kh-format-bar")!;
      const editor = document.querySelector<HTMLElement>(".kh-editor")!;
      const surface = document.querySelector<HTMLElement>('main .ProseMirror[aria-label="Content"]')!;
      const snapshot = () => ({
        hidden: bar.hidden,
        top: bar.style.top,
        room: editor.style.getPropertyValue("--kh-format-bar-height"),
        rectTop: bar.getBoundingClientRect().top,
      });
      const before = snapshot();
      // The plugin's focus listener runs inside this task, synchronously with focus(): nothing is left to a frame.
      surface.focus();
      const after = snapshot();
      const viewport = window.visualViewport;
      return { before, after, viewportBottom: viewport ? viewport.offsetTop + viewport.height : window.innerHeight };
    });
    // Nothing has shown the bar yet, so no top or room is left over from an earlier showing.
    expect(seen.before).toEqual({ hidden: true, top: "", room: "", rectTop: 0 });
    expect(seen.after.hidden).toBe(false);
    // Both are set in this task, not a frame later: on the merge before this change, both are "" at this point.
    expect(seen.after.top).toMatch(/^\d+(?:\.\d+)?px$/);
    expect(seen.after.room).toMatch(/^\d+(?:\.\d+)?px$/);
    // The top is where the bar is, and the room it asks for is the gap the selection toolbar clears from that top.
    expect(seen.after.rectTop).toBeCloseTo(Number.parseFloat(seen.after.top), 0);
    expect(seen.viewportBottom - seen.after.rectTop).toBeCloseTo(Number.parseFloat(seen.after.room), 0);
  });

  test("Block actions opens the caret block's menu on the phone, without the gutter over the text", async ({ page }) => {
    const { surface } = await openNote(page, "First line\n\nSecond line\n");
    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^First line$/ }), "First line");
    await expect(page.locator(".kh-block-gutter")).toBeHidden();
    const first = surface.locator("p").filter({ hasText: /^First line$/ });
    const box = (await first.boundingBox())!;
    const hitsGutter = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".kh-block-gutter"), { x: box.x + 4, y: box.y + box.height / 2 });
    expect(hitsGutter).toBe(false);
    await bar(page).getByRole("button", { name: "Block actions" }).tap();
    const menu = page.getByRole("menu", { name: "Block actions" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(surface).toBeFocused();
  });

  test("Inline code at a caret makes every key typed after it code", async ({ page }) => {
    const { surface, documentId } = await openNote(page, "Call\n");
    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Call$/ }), "Call");
    await page.keyboard.type(" ");
    const code = bar(page).getByRole("button", { name: "Inline code" });
    await code.tap();
    await expect(code).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.type("run()");
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toContain("Call `run()`");
  });

  test("Bold, a list, Indent and / write what the keys write", async ({ page }) => {
    const { surface, documentId } = await openNote(page, "- one\n- two\n\nPlain\n\nItem\n");
    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Plain$/ }), "Plain");
    const bold = bar(page).getByRole("button", { name: "Bold" });
    await bold.tap();
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    // The tap kept the text focused, so the keyboard stays up.
    await expect(surface).toBeFocused();
    await page.keyboard.type(" strong");
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toContain("Plain **strong**");

    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Item$/ }), "Item");
    await bar(page).getByRole("button", { name: "Bulleted list" }).tap();
    await expect(bar(page).getByRole("button", { name: "Bulleted list" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/^- Item$/m);

    await caretAtEnd(page, surface.locator("li p").filter({ hasText: /^two$/ }), "two");
    await bar(page).getByRole("button", { name: "Indent" }).tap();
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/^- one\n {2}- two$/m);

    await caretAtEnd(page, surface.locator("p").filter({ hasText: /^Plain strong$/ }), " strong");
    await bar(page).getByRole("button", { name: "Block commands" }).tap();
    const list = page.getByRole("listbox", { name: "Block commands" });
    await expect(list).toBeVisible();
    await page.keyboard.type("h2");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await page.keyboard.type("Below");
    await expect.poll(() => exported(page, documentId), ROUND_TRIP).toMatch(/^## Below$/m);
  });
});

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("never shows", async ({ page }) => {
    const { surface } = await openNote(page, "Desk line\n");
    await surface.locator("p").filter({ hasText: /^Desk line$/ }).click();
    await expect(surface).toBeFocused();
    await page.waitForTimeout(300);
    await expect(bar(page)).toBeHidden();
  });
});
