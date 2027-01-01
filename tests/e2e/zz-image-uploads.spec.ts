import sharp from "sharp";
import { expect, test, type Page } from "./fixtures/test";
import { openNote } from "./fixtures/image-actions";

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
