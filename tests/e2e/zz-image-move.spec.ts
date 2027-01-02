import { expect, test, type Page, type Locator } from "./fixtures/test";
import { openNote, png } from "./fixtures/image-actions";

async function drag(page: Page, image: Locator, x: number, y: number) {
  await image.hover();
  await page.mouse.down();
  // Native HTML drags on WebKit need a second move above the drop target.
  await page.mouse.move(x, y, { steps: 16 });
  await page.mouse.move(x + 1, y);
}

test("dragging a linked image past a second occurrence previews its final edge, moves once and never uploads", async ({ page, baseURL }) => {
  const { editor, images, url, documentId } = await openNote(page, baseURL!, {
    layout: "<!-- kh-image width=40% align=center caption=A view -->",
    content: (first, second) => "Before\n\n[" + first + "](/map)\n\nMiddle\n\n" + second + "\n\nAfter\n",
  });
  const uploads: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().includes("/images")) uploads.push(request.url());
  });
  const rect = (await images.last().boundingBox())!;
  await drag(page, images.first(), rect.x + rect.width / 2, rect.y + rect.height - 12);
  const line = page.locator(".kh-image-drop-line");
  await expect(line).toBeVisible({ timeout: 3000 });
  const box = (await line.boundingBox())!;
  expect(box.height).toBe(2);
  expect(Math.abs(box.y + 1 - (rect.y + rect.height))).toBeLessThan(2);
  await expect(images.first()).toHaveAttribute("alt", "One");
  const save = page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith("/api/documents/" + documentId));
  await page.mouse.up();
  await expect(line).toHaveCount(0);
  await expect(images.first()).toHaveAttribute("alt", "Two");
  const linked = `[![One](${url} "Caption")<!-- kh-image width=40% align=center caption=A view -->](/map)`;
  const { markdown } = (await save).request().postDataJSON();
  expect(markdown.trim()).toBe(`Before\n\nMiddle\n\n![Two](${url})\n\n${linked}\n\nAfter`);
  expect(uploads).toEqual([]);
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images.first()).toHaveAttribute("alt", "One");
  await expect(images).toHaveCount(2);

  // The moved DOM node was removed before dragend. A subsequent external
  // text drop must use its own contents, never the previous drag's image.
  await editor.locator("p").first().evaluate(p => {
    const box = p.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", "external words");
    p.dispatchEvent(new DragEvent("drop", {
      dataTransfer, bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 6,
    }));
  });
  await expect(editor.locator("p").first()).toContainText("external words");
  await expect(images).toHaveCount(2);
});

test("a drag reported on a link previews an image move only when it starts on the photo", async ({ page, baseURL }) => {
  const { images } = await openNote(page, baseURL!, {
    content: (first, second) => `Before\n\n[Map${first}](/map)\n\n${second}\n`,
  });
  const previews = await images.evaluateAll(([image, other]) => {
    const link = image.closest("a")!;
    const word = document.createRange();
    word.selectNodeContents(link.firstChild!);
    const to = other.getBoundingClientRect();
    return [word.getBoundingClientRect(), image.getBoundingClientRect()].map(from => {
      const init = { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true };
      // Firefox can send dragstart to the surrounding anchor.
      link.dispatchEvent(new DragEvent("dragstart", { ...init, clientX: from.left + 4, clientY: from.top + 6 }));
      other.dispatchEvent(new DragEvent("dragover", { ...init, clientX: to.left + 10, clientY: to.bottom - 6 }));
      const preview = !!document.querySelector(".kh-image-drop-line");
      link.dispatchEvent(new DragEvent("dragend", init));
      return preview;
    });
  });
  expect(previews).toEqual([false, true]);
});

test("an inline image moves at the indicated character gap and cannot land in code", async ({ page, baseURL }) => {
  const { editor, images } = await openNote(page, baseURL!, {
    data: await png(230),
    content: (first, second) => `Left Right\n\nBefore${first}After\n\n~~~\ncode\n~~~\n\n${second}\n`,
  });
  const gap = await editor.locator("p").first().evaluate(p => {
    const range = document.createRange();
    range.setStart(p.firstChild!, 5);
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    return { x: rect.x, y: rect.y + rect.height / 2 };
  });
  await drag(page, images.first(), gap.x - 1, gap.y);
  const line = page.locator(".kh-image-drop-line");
  await expect(line).toBeVisible({ timeout: 3000 });
  const box = (await line.boundingBox())!;
  expect(box.width).toBe(2);
  expect(Math.abs(box.x + 1 - gap.x)).toBeLessThan(2);
  await page.mouse.up();
  await expect(editor.locator("p").first().locator("img[alt=One]")).toHaveCount(1);
  await expect(editor.locator("p").nth(1)).toHaveText("BeforeAfter");
  const code = editor.locator("pre").first();
  const rect = (await code.boundingBox())!;
  await drag(page, images.first(), rect.x + 25, rect.y + rect.height / 2);
  await expect(line).toHaveCount(0);
  await page.mouse.up();
  await expect(code).toHaveText("code");
  await expect(editor.locator("p").first().locator("img[alt=One]")).toHaveCount(1);
  await expect(images).toHaveCount(2);
});
