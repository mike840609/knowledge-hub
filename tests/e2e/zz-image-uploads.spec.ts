import sharp from "sharp";
import { expect, test, type Page } from "./fixtures/test";
import { imageMenu, openNote, png } from "./fixtures/image-actions";

const limit = 4 * 1024 * 1024;
const isUpload = (url: string) => /\/api\/workspaces\/[^/]+\/images$/.test(new URL(url).pathname);

async function picker(page: Page) {
  await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
  const opening = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Insert image", exact: true }).click();
  return opening;
}

test("large PNGs and rotated JPEGs fit one bounded request each and keep orientation and transparency", async ({ page, baseURL }) => {
  const { editor } = await openNote(page, baseURL!);
  await editor.locator("p").last().click();
  const transparent = await sharp({ create: { width: 3000, height: 680, channels: 4, background: "#12775380" } })
    .png({ compressionLevel: 0 }).toBuffer();
  const portrait = await sharp({ create: { width: 1200, height: 400, channels: 3, background: "#111e31" } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const uploads: Promise<string | null>[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && isUpload(request.url())) uploads.push(request.headerValue("content-length"));
  });
  expect(transparent.length).toBeGreaterThan(limit);
  await (await picker(page)).setFiles([
    { name: "Lake.png", mimeType: "image/png", buffer: transparent },
    { name: "Portrait.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([portrait, Buffer.alloc(limit)]) },
  ]);
  for (const [name, width, height, hasAlpha] of [["Lake", 2560, 580, true], ["Portrait", 400, 1200, false]] as const) {
    const image = editor.locator(`img[alt="${name}"]`);
    await expect(image).toHaveJSProperty("naturalWidth", width, { timeout: 10000 });
    const asset = await page.request.get((await image.getAttribute("src"))!);
    const metadata = await sharp(await asset.body()).metadata();
    expect(metadata).toMatchObject({ format: "webp", width, height, hasAlpha });
    expect(metadata.exif).toBeUndefined();
  }
  expect(uploads).toHaveLength(2);
  for (const length of await Promise.all(uploads)) {
    expect(Number(length)).toBeGreaterThan(0);
    expect(Number(length)).toBeLessThanOrEqual(limit);
  }
});

async function picture(name: string, width = 96) {
  return { name: name + ".png", mimeType: "image/png", buffer: await png(width) };
}

for (const source of [false, true]) {
  test(`failures in ${source ? "Markdown" : "the editor"} do not stop other files and retry in selection order`, async ({ page, baseURL }) => {
    const { editor } = await openNote(page, baseURL!);
    const field = page.getByRole("textbox", { name: "Markdown" });
    const last = editor.locator("p").last();
    if (source) {
      await page.getByRole("button", { name: /^Markdown( source)?$/ }).click();
      await field.fill("After");
      await field.press("End");
    } else {
      await last.click();
      await page.keyboard.press("End");
    }
    let requests = 0;
    await page.route(url => isUpload(url.href), async route => {
      requests++;
      if (requests === 2) await route.fulfill({ status: 503 });
      else if (requests === 4) await route.abort();
      else await route.continue();
    });
    const order = async () => source
      ? [...(await field.inputValue()).matchAll(/!\[([^\]]+)\]/g)].map(match => match[1])
      : last.locator("img[data-kh-src]").evaluateAll(images => images.map(img => img.getAttribute("alt")));
    const retry = (name: string) => page.getByRole("button", { name: "Retry " + name + ".png" });
    await (await picker(page)).setFiles(await Promise.all(["A", "B", "C", "D"].map(name => picture(name))));
    await expect.poll(order, { timeout: 5000 }).toEqual(["A", "C"]);
    await expect(retry("B")).toBeEnabled();
    await expect(retry("D")).toBeEnabled();
    if (source) await field.press("Control+Home");
    else {
      await last.click();
      await page.keyboard.press("Control+Home");
    }
    await page.keyboard.insertText("Earlier ");
    await retry("D").click();
    await expect.poll(order).toEqual(["A", "C", "D"]);
    await retry("B").click();
    await expect.poll(order).toEqual(["A", "B", "C", "D"]);
    await expect(retry("B")).toHaveCount(0);
    if (source) await expect(field).toHaveValue(/^Earlier After/);
    else await expect(editor).toContainText("Earlier Before");
    expect(requests).toBe(6);
  });
}

test("a bad file can be replaced individually without sending its successful neighbors twice", async ({ page, baseURL }) => {
  const { editor } = await openNote(page, baseURL!);
  const last = editor.locator("p").last();
  await last.click();
  await page.keyboard.press("End");
  let requests = 0;
  page.on("request", request => { if (isUpload(request.url())) requests++; });
  await (await picker(page)).setFiles([
    await picture("First"), { name: "Bad.gif", mimeType: "image/gif", buffer: Buffer.from("GIF") }, await picture("Last"),
  ]);
  const alert = page.getByRole("alert").filter({ hasText: "Bad.gif" });
  await expect(alert).toContainText("PNG", { timeout: 4000 });
  const uploaded = last.locator("img[data-kh-src]");
  await expect(uploaded).toHaveCount(2);
  const opening = page.waitForEvent("filechooser");
  await alert.getByRole("button", { name: /Choose another/ }).click();
  await (await opening).setFiles(await picture("Fixed"));
  await expect(uploaded).toHaveCount(3);
  await expect(uploaded.nth(1)).toHaveAttribute("alt", "Fixed");
  await expect(alert).toHaveCount(0);
  expect(requests).toBe(3);
});

test("retrying a replacement keeps the original occurrence and caption after earlier edits", async ({ page, baseURL }) => {
  const { editor, images, url } = await openNote(page, baseURL!, {
    layout: "<!-- kh-image width=50% align=center caption=Original -->",
  });
  await page.route(u => isUpload(u.href), route => route.fulfill({ status: 500 }), { times: 1 });
  const menu = await imageMenu(images.first());
  const picker = page.waitForEvent("filechooser");
  await menu.getByRole("menuitem", { name: "Replace image" }).click();
  await (await picker).setFiles(await picture("Revised", 320));
  const failure = page.getByRole("alert").filter({ hasText: "Revised.png" });
  await expect(failure).toBeVisible({ timeout: 4000 });
  await editor.locator("p").first().click();
  await page.keyboard.insertText("Earlier ");
  await failure.getByRole("button", { name: /Retry/ }).click();
  await expect(images.first()).toHaveJSProperty("naturalWidth", 320);
  await expect(images.first()).toHaveAttribute("data-kh-caption", "Original");
  await expect(images.last()).toHaveAttribute("src", url);
  await expect(images).toHaveCount(2);
});

test("retry refuses a Markdown position now in a fence before sending the file", async ({ page, baseURL }) => {
  await openNote(page, baseURL!);
  await page.getByRole("button", { name: /^Markdown( source)?$/ }).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("Before After");
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 7));
  let requests = 0;
  await page.route(u => isUpload(u.href), route => {
    requests++;
    return route.fulfill({ status: 503 });
  });
  await (await picker(page)).setFiles(await picture("Missing"));
  const retry = page.getByRole("button", { name: "Retry Missing.png" });
  await expect(retry).toBeEnabled();
  await field.press("Control+Home");
  await page.keyboard.insertText("~~~\n");
  await retry.click();
  await expect(page.getByRole("alert").filter({ hasText: "insertion point" })).toBeVisible();
  expect(requests).toBe(1);
  await expect(field).toHaveValue("~~~\nBefore After");
});

test("a deleted replacement target refuses a retry without uploading or changing the remaining photo", async ({ page, baseURL }) => {
  const { images, url } = await openNote(page, baseURL!);
  let requests = 0;
  await page.route(u => isUpload(u.href), route => {
    requests++;
    return route.fulfill({ status: 503 });
  });
  const menu = await imageMenu(images.first());
  const choose = page.waitForEvent("filechooser");
  await menu.getByRole("menuitem", { name: "Replace image" }).click();
  await (await choose).setFiles(await picture("Revised"));
  const retry = page.getByRole("button", { name: "Retry Revised.png" });
  await expect(retry).toBeEnabled();
  await images.first().click();
  await page.keyboard.press("Delete");
  await expect(images).toHaveCount(1);
  await retry.click();
  await expect(page.getByRole("alert").filter({ hasText: "insertion point" })).toBeVisible();
  await expect(images.first()).toHaveAttribute("alt", "Two");
  await expect(images.first()).toHaveAttribute("src", url);
  expect(requests).toBe(1);
});

test("retrying after the successful subset was deleted never inserts into an unrelated paragraph", async ({ page, baseURL }) => {
  const { editor, images } = await openNote(page, baseURL!);
  await page.route(u => isUpload(u.href), route => route.fulfill({ status: 500 }), { times: 1 });
  await editor.locator("p").last().click();
  await (await picker(page)).setFiles([await picture("Missing"), await picture("Good")]);
  const retry = page.getByRole("alert").filter({ hasText: "Missing.png" }).getByRole("button", { name: /Retry/ });
  await expect(retry).toBeVisible({ timeout: 4000 });
  await editor.locator('img[alt="Good"]').click();
  await page.keyboard.press("Delete");
  await expect(images).toHaveCount(2);
  await editor.locator("p").first().click();
  await retry.click();
  await expect(page.getByRole("alert").filter({ hasText: "insertion point" })).toBeVisible();
  await expect(images).toHaveCount(2);
});
