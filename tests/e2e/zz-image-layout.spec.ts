import { expect, test, type Locator, type Page } from "./fixtures/test";
import { expectCaret } from "./fixtures/editor-caret";
import { actions, editInAnotherTab, imageMenu, openNote, png } from "./fixtures/image-actions";

const panel = (page: Page) => page.getByRole("dialog", { name: "Size and alignment" });
const grip = (page: Page, edge: "left" | "right") => page.locator(`[data-image-resize="${edge}"]`);

async function settings(image: Locator) {
  const menu = await imageMenu(image);
  await menu.getByRole("menuitem", { name: "Size and alignment" }).click({ timeout: 4000 });
  return panel(image.page());
}

async function measure(image: Locator) {
  return image.evaluate(element => {
    const box = element.getBoundingClientRect();
    const parent = element.parentElement!.getBoundingClientRect();
    return {
      width: Math.round(box.width * 100 / parent.width),
      left: Math.round((box.left - parent.left) * 100 / parent.width),
      ratio: +((box.width - 2) / (box.height - 2)).toFixed(1),
      column: parent.width,
    };
  });
}

async function startDrag(page: Page, image: Locator, edge: "left" | "right", delta: number) {
  await image.hover();
  const handle = grip(page, edge);
  await expect(handle).toBeVisible({ timeout: 4000 });
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta, y + 12, { steps: 8 });
}

test("save an occurrence's size and alignment with the original image, title and wiki link", async ({ page, baseURL }) => {
  const { images, documentId, url } = await openNote(page, baseURL!);
  const first = images.first();
  const dialog = await settings(first);
  await dialog.getByRole("button", { name: "50%" }).click();
  await dialog.getByRole("button", { name: "Align center" }).click();
  const save = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/api/documents/" + documentId));
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => measure(first)).toMatchObject({ width: 50, left: 25, ratio: 1.8 });
  const response = await save;
  expect(response.ok()).toBeTruthy();
  const { markdown } = response.request().postDataJSON();
  expect(markdown).toContain(`![One](${url} "Caption")<!-- kh-image width=50% align=center -->`);
  expect(markdown).toContain("[[Photo guide]]");
  expect(markdown.match(/kh-image/g)).toHaveLength(1);
  await page.reload();
  await expect(first).toHaveAttribute("title", "Caption", { timeout: 15_000 });
  await expect.poll(() => measure(first)).toMatchObject({ width: 50, left: 25 });
  await expect(images.last()).not.toHaveAttribute("data-kh-layout");
});

test("edge dragging previews until release, cancels cleanly and takes one undo step", async ({ page, baseURL }) => {
  const { images, editor } = await openNote(page, baseURL!, { layout: "<!-- kh-image width=50% align=center -->" });
  const first = images.first();
  const delta = (await measure(first)).column / 8;
  await startDrag(page, first, "right", delta);
  await expect.poll(() => measure(first)).toMatchObject({ width: 75 });
  await expect(first).toHaveAttribute("data-kh-layout", "width=50% align=center");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => measure(first)).toMatchObject({ width: 50 });
  await startDrag(page, first, "left", -delta);
  await page.mouse.up();
  await expect(first).toHaveAttribute("data-kh-layout", "width=75% align=center");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => measure(first)).toMatchObject({ width: 50, left: 25 });
});

test("preview is reversible and Auto restores the natural width independently of alignment", async ({ page, baseURL }) => {
  const { images, url, documentId } = await openNote(page, baseURL!, { layout: "<!-- kh-image width=75% align=right -->" });
  const first = images.first();
  const changes: string[] = [];
  page.on("request", req => {
    if (req.method() === "PATCH" && req.url().endsWith("/api/documents/" + documentId)) changes.push(req.postDataJSON().markdown);
  });
  const dialog = await settings(first);
  const slider = dialog.getByRole("slider", { name: "Image width" });
  await expect(slider).toBeFocused();
  const box = await slider.boundingBox();
  await slider.press("Home");
  await expect.poll(() => measure(first)).toMatchObject({ width: 25, left: 75 });
  await dialog.getByRole("button", { name: "Align left" }).click();
  await expect.poll(() => measure(first)).toMatchObject({ width: 25, left: 0 });
  expect(await slider.boundingBox()).toEqual(box);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect.poll(() => measure(first)).toMatchObject({ width: 75, left: 25 });
  await settings(first);
  await dialog.getByRole("button", { name: "Auto" }).click();
  await expect(dialog.getByRole("button", { name: "Align right" })).toHaveAttribute("aria-pressed", "true");
  expect(changes).toEqual([]);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => first.evaluate(image => image.getBoundingClientRect().width)).toBe(162);
  await expect.poll(() => changes).toHaveLength(1);
  expect(changes[0]).toContain(`![One](${url} "Caption")<!-- kh-image width=auto align=right -->`);
  const source = page.getByRole("button", { name: "Markdown source" });
  await source.click();
  await expect(page.getByRole("textbox", { name: "Markdown" })).toHaveValue(/kh-image width=auto align=right/);
  await source.click();
  await expect(first).toHaveAttribute("data-kh-layout", "width=auto align=right");
});

test("one undo reverses an entire panel edit and preserves earlier typing", async ({ page, baseURL }) => {
  const { editor, images } = await openNote(page, baseURL!);
  const firstParagraph = editor.locator("p").first();
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+Home");
  await expectCaret(firstParagraph, 0);
  await page.keyboard.insertText("Earlier ");
  await expect(firstParagraph).toHaveText("Earlier Before");
  const dialog = await settings(images.first());
  await dialog.getByRole("button", { name: "50%" }).click();
  await dialog.getByRole("slider").press("ArrowRight");
  await dialog.getByRole("button", { name: "Align right" }).click();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(images.first()).toHaveAttribute("data-kh-layout", "width=51% align=right");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images.first()).not.toHaveAttribute("data-kh-layout");
  await expect(firstParagraph).toHaveText("Earlier Before");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(images.first()).toHaveAttribute("data-kh-layout", "width=51% align=right");
});

test("a shared page and a historical version keep independent layouts and full-size previews", async ({ page, baseURL }) => {
  const { images, documentId, url } = await openNote(page, baseURL!, { layout: "<!-- kh-image width=75% align=right -->" });
  const documentUrl = page.url();
  const dialog = await settings(images.first());
  await dialog.getByRole("button", { name: "25%" }).click();
  await dialog.getByRole("button", { name: "Align left" }).click();
  const saved = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/api/documents/" + documentId));
  await dialog.getByRole("button", { name: "Apply" }).click();
  expect((await saved).ok()).toBeTruthy();
  const share = await page.request.post(`/api/documents/${documentId}/share-links`, { data: {} });
  expect(share.ok()).toBeTruthy();
  const { link } = await share.json();
  const preview = page.getByRole("button", { name: "Enlarge image: One", exact: true });
  try {
    await page.goto(link.path);
    await expect(preview.locator("img")).toHaveAttribute("src", link.path + url.slice(4));
    await expect.poll(() => measure(preview)).toMatchObject({ width: 25, left: 0 });
    await preview.hover();
    await expect(actions(page)).toHaveCount(0);
    await preview.click();
    await expect(page.getByRole("dialog").getByRole("img", { name: "One" })).toHaveJSProperty("naturalWidth", 160);
    await page.keyboard.press("Escape");
  } finally {
    await page.request.post(`/api/share-links/${link.id}/revoke`);
  }
  await page.goto(documentUrl + "?revision=1");
  await expect(page.getByText("Viewing revision 1")).toBeVisible();
  await expect.poll(() => measure(preview)).toMatchObject({ width: 75, left: 25 });
  await preview.hover();
  await expect(grip(page, "right")).toHaveCount(0);
});

test("sizing in focus mode preserves the layout when the file is replaced", async ({ page, baseURL }) => {
  const { images, url } = await openNote(page, baseURL!);
  await page.getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
  const first = images.first();
  await first.click();
  await page.keyboard.press("Tab");
  await expect(actions(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Size and alignment" }).press("Enter");
  const dialog = panel(page);
  await dialog.getByRole("slider").press("End");
  await dialog.getByRole("button", { name: "Apply" }).press("Enter");
  await expect.poll(() => measure(first)).toMatchObject({ width: 100, left: 0 });
  const menu = await imageMenu(first);
  const picker = page.waitForEvent("filechooser");
  await menu.getByRole("menuitem", { name: "Replace image" }).click();
  await (await picker).setFiles({ name: "wide.png", mimeType: "image/png", buffer: await png(220) });
  await expect(first).toHaveJSProperty("naturalWidth", 220);
  await expect(first).toHaveAttribute("data-kh-layout", "width=100% align=left");
  await expect(first).toHaveAttribute("title", "Caption");
  await expect(images.last()).toHaveAttribute("src", url);
  await expect.poll(() => measure(first)).toMatchObject({ width: 100, ratio: 2.5 });
});

test("a preview cannot overwrite an edit saved by another tab", async ({ page, baseURL }) => {
  const { images, documentId, editor } = await openNote(page, baseURL!);
  const dialog = await settings(images.first());
  await dialog.getByRole("button", { name: "50%" }).click();
  await expect.poll(() => measure(images.first())).toMatchObject({ width: 50 });
  await editInAnotherTab(page, editor, documentId);
  await expect(dialog.getByRole("alert")).toContainText("document changed");
  await expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(images.first()).not.toHaveAttribute("data-kh-layout");
  await expect.poll(() => images.first().evaluate(img => img.getBoundingClientRect().width)).toBe(162);
  await expect(editor).toContainText("After from another tab");
});

test("a small thumbnail leaves its center free for image selection and the native menu", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, { data: await png(80, 40) });
  const first = images.first();
  await first.hover();
  await expect(actions(page)).toBeVisible();
  expect(await first.evaluate(image => {
    const box = image.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === image;
  })).toBe(true);
  await first.click();
  await page.keyboard.press("Tab");
  await expect(actions(page)).toBeFocused();
});

test("a resize after a title edit gives undo back to the article", async ({ page, baseURL }) => {
  const { images, editor } = await openNote(page, baseURL!);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Keep this title");
  await expect(title).toBeFocused();
  await startDrag(page, images.first(), "right", 128);
  await page.mouse.up();
  await expect(images.first()).toHaveAttribute("data-kh-layout", /width=/);
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images.first()).not.toHaveAttribute("data-kh-layout");
  await expect(title).toHaveValue("Keep this title");
});

test("a portrait scrolls under the pinned toolbar without taking over its actions", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, { data: await png(320, 1600) });
  const first = images.first();
  await first.evaluate(el => el.scrollIntoView({ block: "center" }));
  await first.hover();
  await expect(actions(page)).toBeVisible();
  const toolbar = (await page.locator("main .kh-document-toolbar").boundingBox())!;
  expect((await actions(page).boundingBox())!.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
});

test("horizontal scrolling hides actions outside the table's visible area", async ({ page, baseURL }) => {
  const { images, editor } = await openNote(page, baseURL!, {
    // Each text cell is capped at the prose measure. Make the table wide
    // enough for the first column to scroll completely out of view.
    content: (first, second) => "| Photo | Detail | Notes |\n| --- | --- | --- |\n| " + first + " | " + "w".repeat(150) + " | " + "n".repeat(150) + " |\n\n" + second,
  });
  await images.first().click();
  const table = editor.locator(".kh-editor-table");
  await expect(actions(page)).toBeVisible();
  const offscreen = await table.evaluate(el => {
    const image = el.querySelector("img[data-kh-src]")!;
    el.scrollLeft = el.scrollWidth;
    return image.getBoundingClientRect().right <= el.getBoundingClientRect().left;
  });
  expect(offscreen).toBe(true);
  await expect(page.locator("[data-image-actions]")).toBeHidden();
  await table.evaluate(el => { el.scrollLeft = 0; });
  await expect(actions(page)).toBeVisible();
});

test("scrolling a selected image offscreen hides its actions until it returns", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, {
    content: (first, second) => first + "\n\n" + "Between\n\n".repeat(50) + second,
  });
  const first = images.first();
  await first.click();
  const trigger = page.locator("[data-image-actions]");
  await expect(trigger).toBeVisible();
  await images.last().evaluate(el => el.scrollIntoView({ block: "center" }));
  await expect(first).not.toBeInViewport();
  await expect(grip(page, "left")).toBeHidden();
  await expect(trigger).toBeHidden();
  await first.evaluate(el => el.scrollIntoView({ block: "center" }));
  await expect(trigger).toBeInViewport({ ratio: 1 });
});

test("a narrow portrait keeps its image menu on screen", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, { data: await png(48, 1600) });
  await images.first().evaluate(el => el.scrollIntoView({ block: "center" }));
  await images.first().hover();
  await expect(actions(page)).toBeInViewport({ ratio: 1 });
  await actions(page).click();
  await expect(page.getByRole("menuitem", { name: "Size and alignment" })).toBeVisible();
});

test("a small icon can be selected or resized from either side", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, { data: await png(32, 32) });
  const first = images.first();
  await first.hover();
  await expect(grip(page, "left")).toBeVisible();
  await expect(grip(page, "right")).toBeVisible();
  await first.click();
  await startDrag(page, first, "right", (await measure(first)).column / 2);
  await page.mouse.up();
  await expect(first).toHaveAttribute("data-kh-layout", /width=5\d% align=left/);
});

test("a wide table keeps its text and untouched image measure before and after a drag preview", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { images, editor } = await openNote(page, baseURL!, {
    data: await png(900, 120),
    content: (first, second) => "| Photo |\n| --- |\n| " + first + " |\n| Description |\n\n" + second,
  });
  const image = images.first();
  await expect(image).toHaveJSProperty("naturalWidth", 900);
  const cellWidth = await image.evaluate(el => {
    const cell = el.closest("td")!;
    const style = getComputedStyle(cell);
    return cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  expect(cellWidth).toBeGreaterThan(640);
  await expect.poll(async () => (await image.boundingBox())?.width).toBeCloseTo(640, 0);
  await startDrag(page, image, "right", cellWidth / 2 - 640);
  await expect.poll(() => measure(image)).toMatchObject({ width: 50, column: expect.closeTo(cellWidth, 0) });
  await expect(editor.locator("td p").filter({ hasText: "Description" })).toHaveCSS("max-width", "640px");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(async () => (await image.boundingBox())?.width).toBeCloseTo(640, 0);
  await expect(image).not.toHaveAttribute("data-kh-layout");
});

test("an image in a wide table uses the whole cell for layout in the editor and reader", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { images, documentId } = await openNote(page, baseURL!, {
    layout: "<!-- kh-image width=50% align=right -->",
    content: (first, second) => "| Photo |\n| --- |\n| " + first + " |\n\n" + second,
  });
  const cellLayout = (image: Locator) => image.evaluate(el => {
    const cell = el.closest("td")!;
    const style = getComputedStyle(cell);
    const width = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const box = el.getBoundingClientRect();
    const end = cell.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
    return { percent: Math.round(100 * box.width / width), rightGap: Math.round(end - box.right) };
  });
  await expect.poll(() => cellLayout(images.first())).toEqual({ percent: 50, rightGap: 0 });
  const share = await page.request.post(`/api/documents/${documentId}/share-links`, { data: {} });
  const { link } = await share.json();
  try {
    await page.goto(link.path);
    const image = page.getByRole("img", { name: "One" });
    await expect(image).toHaveJSProperty("naturalWidth", 160);
    await expect.poll(() => cellLayout(image)).toEqual({ percent: 50, rightGap: 0 });
  } finally {
    await page.request.post(`/api/share-links/${link.id}/revoke`);
  }
});

test.describe("touch layout", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 780 } });

  test("a photo taller than the viewport keeps its grips and panel in view", async ({ page, baseURL }) => {
    const { images } = await openNote(page, baseURL!, { layout: "<!-- kh-image width=100% align=center -->", data: await png(320, 1600) });
    const first = images.first();
    await first.evaluate(image => image.scrollIntoView({ block: "start" }));
    const box = (await first.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, 300);
    await expect(grip(page, "left")).toBeInViewport();
    await first.evaluate(image => image.scrollIntoView({ block: "center" }));
    await actions(page).tap();
    await page.getByRole("menuitem", { name: "Size and alignment" }).tap();
    const dialog = panel(page);
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "25%" }).tap();
    await dialog.getByRole("button", { name: "Apply" }).tap();
    await expect(first).toHaveAttribute("data-kh-layout", "width=25% align=center");
  });

  test("the smallest right-aligned image leaves both grips reachable and supports real touch resizing", async ({ page, baseURL, browserName }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const { images } = await openNote(page, baseURL!, { layout: "<!-- kh-image width=25% align=right -->" });
    const first = images.first();
    await first.tap();
    for (const edge of ["left", "right"] as const) {
      await expect(grip(page, edge)).toBeVisible();
      expect(await grip(page, edge).evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.width >= 44 && box.height >= 44 && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    }
    if (browserName !== "chromium") return;
    const session = await page.context().newCDPSession(page);
    const delta = (await measure(first)).column / 4;
    const box = (await grip(page, "left").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    for (const end of ["touchCancel", "touchEnd"] as const) {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - delta, y: y + 12 }] });
      await expect.poll(() => measure(first)).toMatchObject({ width: 50, left: 50 });
      await session.send("Input.dispatchTouchEvent", { type: end, touchPoints: [] });
      if (end === "touchCancel") await expect.poll(() => measure(first)).toMatchObject({ width: 25, left: 75 });
    }
    await expect(first).toHaveAttribute("data-kh-layout", "width=50% align=right");
  });

  test("tap for handles and use the width slider and alignment without a mouse", async ({ page, baseURL }) => {
    const { images } = await openNote(page, baseURL!);
    const first = images.first();
    await first.tap();
    await expect(grip(page, "left")).toBeVisible({ timeout: 4000 });
    await actions(page).tap();
    await page.getByRole("menuitem", { name: "Size and alignment" }).tap();
    const dialog = panel(page);
    await dialog.getByRole("button", { name: "75%" }).tap();
    const slider = dialog.getByRole("slider", { name: "Image width" });
    await slider.press("ArrowRight");
    await dialog.getByRole("button", { name: "Align right" }).tap();
    await dialog.getByRole("button", { name: "Apply" }).tap();
    await expect.poll(() => measure(first)).toMatchObject({ width: 76, left: 24 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});
