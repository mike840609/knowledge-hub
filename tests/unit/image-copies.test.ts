import sharp from "sharp";
import { expect, it } from "vitest";
import { imageCopies } from "@/server/image-copies";
import { readImageUpload } from "@/server/image-upload";
import { detailedImage } from "../fixtures/detailed-image";

const widths = async (original: Uint8Array) => (await imageCopies(original)).map(copy => copy.width);

it("keeps the widths below the original, each exactly as wide as it is named", async () => {
  const copies = await imageCopies(await detailedImage(2200, 301));
  expect(copies.map(copy => copy.width)).toEqual([320, 1080, 1680]);
  for (const copy of copies) {
    expect(await sharp(copy.bytes).metadata()).toMatchObject({ format: "webp", width: copy.width, height: copy.height });
    expect(copy.height / copy.width).toBeCloseTo(301 / 2200, 2);
  }
  expect(await widths(await detailedImage(1080, 120))).toEqual([320]);
  expect(await widths(await detailedImage(320, 120))).toEqual([]);
});

it("keeps no copy that is more than half the original", async () => {
  // 90% of the width, and 59% of the bytes.
  expect(await widths(await detailedImage(1200, 200))).toEqual([320]);
  // Already compressed hard: a copy just below its width would be larger, the thumbnail is not.
  expect(await widths(await sharp(await detailedImage(1100, 200)).webp({ quality: 1 }).toBuffer())).toEqual([320]);
});

it("keeps transparency, and the whole of a very tall image", async () => {
  const [copy] = await imageCopies(await detailedImage(700, 1750, { channels: 4 }));
  expect(copy).toMatchObject({ width: 320, height: 800 });
  expect((await sharp(copy.bytes).metadata()).hasAlpha).toBe(true);
});

it("makes the copies of an upload from what is stored", async () => {
  const upload = await readImageUpload(new Request("https://hub.test/images", {
    method: "POST", headers: { "content-type": "image/webp" }, body: new Uint8Array(await detailedImage(1500, 200)),
  }));
  expect(upload.copies).toEqual(await imageCopies(upload.bytes));
  expect(upload.copies.map(copy => copy.width)).toEqual([320, 1080]);
});
