import sharp from "sharp";
import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { CORNERS, P3, heic, rebranded } from "../fixtures/heic";

/**
 * What leaves the browser for an image that is too large, or from a phone (`2027-01-01-image-upload-design.md`). Only a
 * real browser decodes and encodes, and only the built app is served with the policy the HEIC decoder has to live with.
 */

// Decoding, encoding and the round trip, on a machine that may be busy.
const SLOW = { timeout: 30_000 };
type Chosen = { name: string; mimeType: string; buffer: Buffer };

/** A route cannot read a Blob that is sent, so the page keeps each one. */
async function openComposer(page: Page) {
  await page.addInitScript(() => {
    const kept: Blob[] = [];
    Object.assign(window, { sentImages: kept });
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (body instanceof Blob) kept.push(body);
      send.call(this, body);
    };
  });
  const workspaceId = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspaceId).newDocument}?compose&title=Pictures`);
  const surface = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(surface).toBeEditable({ timeout: 15_000 });
  await surface.click();
  const images = surface.locator('img[src^="/api/assets/"]');
  return {
    surface, images,
    async choose(files: Chosen[]) {
      await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
      const picker = page.waitForEvent("filechooser");
      await page.getByRole("menuitem", { name: "Insert image", exact: true }).click();
      await (await picker).setFiles(files);
    },
    async sent() {
      const blobs = await page.evaluate(() => Promise.all((window as unknown as { sentImages: Blob[] }).sentImages.map(blob => new Promise<{ type: string; url: string }>(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve({ type: blob.type, url: reader.result as string });
        reader.readAsDataURL(blob);
      }))));
      return blobs.map(({ type, url }) => ({ type, buffer: Buffer.from(url.slice(url.indexOf(",") + 1), "base64") }));
    },
  };
}

type Colour = readonly number[];
const clear = [0, 0, 0, 0];
/** Four colours, one in each corner. */
const quarters = (width: number, height: number, [topLeft, topRight, bottomLeft, bottomRight]: Colour[]) => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${[topLeft, topRight, bottomLeft, bottomRight].map(([r, g, b, a = 255], index) =>
    `<rect x="${index % 2 * width / 2}" y="${Math.floor(index / 2) * height / 2}" width="${width / 2}" height="${height / 2}" fill="rgb(${r},${g},${b})" fill-opacity="${a / 255}"/>`).join("")}</svg>`), { limitInputPixels: false });

/** The corners of a picture as they are stored, which says whether it was turned. */
async function corners(buffer: Buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4).subarray(0, 4)];
  return [at(0.2, 0.2), at(0.8, 0.2), at(0.2, 0.8), at(0.8, 0.8)];
}
function expectColours(found: number[][], wanted: Colour[], within = 14) {
  found.forEach((colour, corner) => {
    const [r, g, b, a = 255] = wanted[corner];
    expect(Math.abs(colour[3] - a), `corner ${corner}: ${colour}`).toBeLessThanOrEqual(within);
    if (a) [r, g, b].forEach((value, channel) => expect(Math.abs(colour[channel] - value), `corner ${corner}: ${colour}`).toBeLessThanOrEqual(within));
  });
}

test("a picture over either limit is made smaller first, upright and without its metadata, and one within both goes as it is", async ({ page }) => {
  test.slow();
  const { images, choose, sent } = await openComposer(page);
  const { topLeft, topRight, bottomLeft, bottomRight } = CORNERS;
  const all = [topLeft, topRight, bottomLeft, bottomRight];
  // Stored lying down, as a phone does, and to be shown turned a quarter clockwise.
  const grain = await sharp({ create: { width: 2800, height: 2000, channels: 3, background: "#000", noise: { type: "gaussian", mean: 128, sigma: 30 } } }).png().toBuffer();
  const photograph = await quarters(2800, 2000, all).composite([{ input: grain, blend: "soft-light" }]).flatten()
    .withExif({ IFD0: { Make: "Test camera" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } }).withMetadata({ orientation: 6 })
    .jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).toBuffer();
  expect(photograph.length).toBeGreaterThan(4 * 1024 * 1024);
  expect(photograph.includes("Test camera")).toBe(true);
  const drawing = await quarters(6200, 4000, [topLeft, clear, bottomLeft, bottomRight]).png().toBuffer();
  expect(drawing.length).toBeLessThan(4 * 1024 * 1024);
  const small = await quarters(96, 64, all).withMetadata({ orientation: 6 }).webp({ lossless: true }).toBuffer();
  const turnedLarge = await quarters(6200, 4000, all).withMetadata({ orientation: 3 }).webp({ quality: 90 }).toBuffer();

  await choose([
    { name: "Photograph.jpg", mimeType: "image/jpeg", buffer: photograph },
    { name: "Drawing.png", mimeType: "image/png", buffer: drawing },
    { name: "Small.webp", mimeType: "image/webp", buffer: small },
    { name: "Half turn.webp", mimeType: "image/webp", buffer: turnedLarge },
  ]);
  await expect(images).toHaveCount(4, { timeout: 90_000 });
  expect(await images.evaluateAll(found => found.map(image => image.getAttribute("alt")))).toEqual(["Photograph", "Drawing", "Small", "Half turn"]);
  const [first, second, third, fourth] = await sent();

  for (const { type, buffer } of [first, second, fourth]) {
    expect(type).toBe("image/webp");
    expect(buffer.length).toBeLessThanOrEqual(4 * 1024 * 1024);
    const { format, exif, xmp, orientation } = await sharp(buffer).metadata();
    expect({ format, exif, xmp, orientation }).toEqual({ format: "webp", exif: undefined, xmp: undefined, orientation: undefined });
    expect(buffer.includes("Test camera")).toBe(false);
  }
  const size = async (buffer: Buffer) => { const { width, height } = await sharp(buffer).metadata(); return [width, height]; };
  expect(await size(first.buffer)).toEqual([1829, 2560]);
  expectColours(await corners(first.buffer), [bottomLeft, topLeft, bottomRight, topRight], 26);
  expect(await size(second.buffer)).toEqual([2560, 1652]);
  expectColours(await corners(second.buffer), [topLeft, clear, bottomLeft, bottomRight]);
  expect(third).toEqual({ type: "image/webp", buffer: small });
  expect(await size(fourth.buffer)).toEqual([2560, 1652]);
  expectColours(await corners(fourth.buffer), [bottomRight, bottomLeft, topRight, topLeft]);
  // The server turned the one that went as it is, and nothing was turned twice.
  await expect(images.nth(2)).toHaveJSProperty("naturalHeight", 96);
  await expect(images.first()).toHaveJSProperty("naturalHeight", 2560);
});

test("a HEIC is converted on this page, whose policy refuses WebAssembly, and its decoder is fetched for nobody else", async ({ page }) => {
  test.slow();
  const decoder: string[] = [];
  page.on("request", request => { if (/libheif/.test(request.url())) decoder.push(new URL(request.url()).pathname); });
  const { images, choose, sent } = await openComposer(page);
  expect(await page.evaluate(() => WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => "compiled", error => String(error)))).toContain("Content Security Policy");
  // This browser reads none itself. Safari does, and then needs no decoder.
  const upright = heic("upright");
  expect(await page.evaluate(bytes => createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/heic" })).then(() => "read", () => "not read"), [...upright])).toBe("not read");
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#127753" } }).png().toBuffer();
  await choose([{ name: "Plain.png", mimeType: "image/png", buffer: png }]);
  await expect(images).toHaveCount(1, SLOW);
  expect(decoder).toEqual([]);

  await choose([
    // Windows gives a HEIC no type, and a phone may give it any name.
    { name: "IMG_0001.HEIC", mimeType: "", buffer: heic("turned") },
    { name: "IMG_0002.heic", mimeType: "image/heic", buffer: heic("second-primary") },
    { name: "IMG_0003.jpg", mimeType: "image/jpeg", buffer: heic("display-p3") },
    { name: "IMG_0004.HEIC", mimeType: "image/heic", buffer: heic("tiles") },
    { name: "Live.heic", mimeType: "image/heic", buffer: rebranded(upright, "hevc") },
  ]);
  await expect(page.getByRole("alert").filter({ hasText: "Not added: Live.heic." })).toBeVisible(SLOW);
  await expect(images).toHaveCount(5, { timeout: 60_000 });
  const [, turned, second, p3, tiles] = await sent();
  for (const { type, buffer } of [turned, second, p3, tiles]) expect([type, (await sharp(buffer).metadata()).format]).toEqual(["image/webp", "webp"]);
  const { topLeft, topRight, bottomLeft, bottomRight } = CORNERS;
  expectColours(await corners(turned.buffer), [topRight, bottomRight, topLeft, bottomLeft]);
  expectColours(await corners(second.buffer), [topLeft, topRight, bottomLeft, bottomRight]);
  expectColours(await corners(p3.buffer), [P3.srgb, P3.srgb, P3.srgb, P3.srgb], 6);
  await expect(images.nth(1)).toHaveJSProperty("naturalHeight", 96);
  expectColours(await corners(tiles.buffer), [bottomLeft, topLeft, bottomRight, topRight]);
  expect(await sharp(tiles.buffer).metadata()).toMatchObject({ width: 88, height: 120 });
  expect(new Set(decoder.map(path => path.replace(/\.[^./]+\./, ".").split("/").pop()))).toEqual(new Set(["libheif.js", "libheif.wasm"]));
});
