import { expect, test, type Page } from "./fixtures/test";
import { actions, png } from "./fixtures/image-actions";
import { fingers, pictureNote, openEditor } from "./fixtures/pictures";

const ROWS = ["Size and alignment", "Put beside next image", "Replace image", "Edit alt text", "Remove from document"];
const sheet = (page: Page, name = "Image actions") => page.getByRole("dialog", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });

test("with a mouse the actions stay in the menu at the image", async ({ page, baseURL }) => {
  const note = await pictureNote(page, baseURL!, [[300, 200], [300, 200]], (a, b) => `![One](${a})\n\n![Two](${b})\n`);
  await (await openEditor(page, note.path)).locator('img[alt="One"]').hover();
  await actions(page).click();
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(ROWS);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  const open = async (page: Page, origin: string) => {
    const note = await pictureNote(page, origin, [[600, 400], [600, 400]], (a, b) => `Before\n\n![One](${a})\n\n![Two](${b})\n\nAfter\n`);
    const editor = await openEditor(page, note.path);
    const images = editor.locator('img[src^="/api/assets/"]');
    await expect(images).toHaveCount(2);
    await images.first().tap();
    await actions(page).tap();
    await expect(sheet(page)).toBeVisible();
    return { ...note, editor, images };
  };
  /** The sheet has come to rest. */
  const settled = async (page: Page, name?: string) => {
    let last = -1;
    await expect.poll(async () => { const top = (await sheet(page, name).boundingBox())!.y; const same = top === last; last = top; return same; }).toBe(true);
    return (await sheet(page, name).boundingBox())!;
  };

  test("the same actions come up from the bottom, and every way out gives the button the focus back", async ({ page, baseURL, browserName }) => {
    await open(page, baseURL!);
    const box = await settled(page);
    expect([box.x, box.width, Math.round(box.y + box.height)]).toEqual([0, 390, 844]);
    await expect(sheet(page).getByRole("menuitem")).toHaveText(ROWS);
    for (const name of ROWS) expect((await row(page, name).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Arrow keys walk the rows, as in the menu.
    await expect(row(page, ROWS[0])).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(row(page, ROWS[1])).toBeFocused();
    await page.keyboard.press("End");
    await expect(row(page, ROWS[4])).toBeFocused();

    const waysOut: (() => Promise<unknown>)[] = [
      () => page.keyboard.press("Escape"),
      () => page.touchscreen.tap(195, 120),
      () => sheet(page).getByRole("button", { name: "Close dialog" }).tap(),
    ];
    if (browserName === "chromium") {
      const touch = await fingers(page);
      const x = 195, y = box.y + 30;
      // Let go too early, it goes back to where it was.
      await touch.drag([x, y], [x, y + 50]);
      expect((await settled(page)).y).toBeCloseTo(box.y, 0);
      waysOut.push(() => touch.drag([x, y], [x, y + 150]), () => touch.drag([x, box.y + 120], [x, box.y + 260]));
    }
    for (const [i, leave] of waysOut.entries()) {
      if (i) { await actions(page).tap(); await settled(page); }
      await leave();
      await expect(sheet(page), `way ${i}`).toHaveCount(0);
      await expect(actions(page), `way ${i}`).toBeFocused();
    }
  });

  test("the alt text field stands above the on-screen keyboard, and saves", async ({ page, baseURL }) => {
    const { images, editor, documentId } = await open(page, baseURL!);
    await row(page, "Edit alt text").tap();
    const field = sheet(page, "Edit alt text").getByRole("textbox", { name: "Alt text" });
    await expect(field).toBeFocused();
    // Emulation has no keyboard, so shrink the visual viewport as one does. The window keeps its height.
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, { height: { configurable: true, value: 420 }, offsetTop: { configurable: true, value: 60 } });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect.poll(async () => { const box = (await sheet(page, "Edit alt text").boundingBox())!; return Math.round(box.y + box.height); }).toBe(480);
    const [top, save] = [(await sheet(page, "Edit alt text").boundingBox())!, (await sheet(page, "Edit alt text").getByRole("button", { name: "Save" }).boundingBox())!];
    expect(top.y).toBeGreaterThanOrEqual(60);
    expect(save.y + save.height).toBeLessThanOrEqual(480);
    const box = (await field.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(480);
    await field.fill("A better name");
    const [saved] = await Promise.all([
      page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith(`/api/documents/${documentId}`)),
      sheet(page, "Edit alt text").getByRole("button", { name: "Save" }).tap(),
    ]);
    expect(saved.postDataJSON().markdown).toContain("![A better name](");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(images.first()).toHaveAttribute("alt", "A better name");
    await expect(editor).toBeFocused();
  });

  test("the image stays in sight while it is sized, and Cancel leaves it as it was", async ({ page, baseURL }) => {
    const { images } = await open(page, baseURL!);
    await row(page, "Size and alignment").tap();
    const panel = sheet(page, "Size and alignment");
    const clear = async () => {
      const [picture, over] = [(await images.first().boundingBox())!, await settled(page, "Size and alignment")];
      return picture.y >= 0 && picture.y + picture.height <= over.y + 1;
    };
    await expect.poll(clear).toBe(true);
    const before = (await images.first().boundingBox())!.width;
    await panel.getByRole("button", { name: "50%" }).tap();
    await expect.poll(async () => Math.round((await images.first().boundingBox())!.width / before * 100)).toBe(50);
    await expect.poll(clear).toBe(true);
    await panel.getByRole("button", { name: "Cancel" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => Math.round((await images.first().boundingBox())!.width)).toBe(Math.round(before));
    await expect(images.first()).not.toHaveAttribute("data-kh-layout");
    await expect(actions(page)).toBeFocused();

    await actions(page).tap();
    await row(page, "Size and alignment").tap();
    await panel.getByRole("button", { name: "25%" }).tap();
    await panel.getByRole("button", { name: "Align right" }).tap();
    await panel.getByRole("button", { name: "Apply" }).tap();
    await expect(images.first()).toHaveAttribute("data-kh-layout", "width=25% align=right");
  });

  test("a row, a replacement and a removal from the sheet, each undone by itself", async ({ page, baseURL }) => {
    const { images, editor, urls } = await open(page, baseURL!);
    const pair = editor.locator("p[data-kh-image-row]");
    await row(page, "Put beside next image").tap();
    await expect(pair).toHaveAttribute("data-kh-image-row", "2");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // On a phone the two stand one above the other, and the actions say so.
    await images.first().tap();
    await actions(page).tap();
    await expect(sheet(page).getByRole("menuitem")).toHaveText(["Move down", "Take out of row", "Replace image", "Edit alt text", "Remove from document"]);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), row(page, "Replace image").tap()]);
    await chooser.setFiles({ name: "new.png", mimeType: "image/png", buffer: await png(300, 200) });
    await expect(images.first()).not.toHaveAttribute("src", urls[0]);
    await expect(images.last()).toHaveAttribute("src", urls[1]);
    await expect(pair).toHaveAttribute("data-kh-image-row", "2");

    await images.last().tap();
    await actions(page).tap();
    await row(page, "Remove from document").tap();
    await expect(images).toHaveCount(1);
    await expect(pair).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(pair).toHaveAttribute("data-kh-image-row", "2");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(images.first()).toHaveAttribute("src", urls[0]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(pair).toHaveCount(0);
    await expect(images).toHaveCount(2);
  });
});
