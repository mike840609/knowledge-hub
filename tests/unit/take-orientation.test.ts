import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { takeOrientation } from "@/components/knowledge/image-upload/take-orientation";

const canvas = () => sharp({ create: { width: 30, height: 20, channels: 3, background: { r: 200, g: 100, b: 50 } } });
/** With a camera's name and a place, as a phone writes them. */
const photo = (orientation?: number) => canvas().withExif({ IFD0: { Make: "Synthetic camera" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 3230/100" } }).withMetadata(orientation ? { orientation } : {});
const formats = [
  ["image/jpeg", (image: Sharp) => image.jpeg()],
  ["image/png", (image: Sharp) => image.png()],
  ["image/webp", (image: Sharp) => image.webp()],
] as const;
const read = async (blob: Blob) => Buffer.from(await blob.arrayBuffer());

describe.each(formats)("the orientation of a %s", (type, encode) => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("is read as sharp reads it, and taken out: %i", async orientation => {
    const bytes = await encode(photo(orientation)).toBuffer();
    expect((await sharp(bytes).metadata()).orientation).toBe(orientation);
    const taken = takeOrientation(new Uint8Array(bytes), type);
    expect(taken.orientation).toBe(orientation);
    const picture = await read(taken.picture);
    const metadata = await sharp(picture).metadata();
    expect([metadata.orientation, metadata.width, metadata.height]).toEqual([undefined, 30, 20]);
    // Still the same picture, and still one a strict decoder accepts.
    expect(await sharp(picture, { failOn: "warning" }).raw().toBuffer()).toEqual(await sharp(bytes).raw().toBuffer());
    expect(picture.includes("Synthetic camera")).toBe(false);
  });

  it("is 1 for a picture that does not say", async () => {
    for (const image of [canvas(), photo()]) {
      const bytes = await encode(image).toBuffer();
      const taken = takeOrientation(new Uint8Array(bytes), type);
      expect(taken.orientation).toBe(1);
      expect((await sharp(await read(taken.picture)).metadata()).width).toBe(30);
    }
  });

  it("survives a block that ends too early or says nonsense", async () => {
    const bytes = await encode(photo(6)).toBuffer();
    const block = bytes.indexOf(Buffer.from([0x49, 0x49, 0x2a, 0]));
    expect(block).toBeGreaterThan(0);
    for (const nonsense of [Buffer.alloc(4, 0xff), Buffer.from([0x49, 0x49, 0x2a, 0, 0xff, 0xff, 0xff, 0x7f]), Buffer.from([0x4d, 0x4d])]) {
      const broken = new Uint8Array(bytes);
      broken.set(nonsense, block);
      expect(takeOrientation(broken, type).orientation).toBe(1);
    }
    for (let length = 0; length < bytes.length; length += 7) expect(() => takeOrientation(new Uint8Array(bytes.subarray(0, length)), type)).not.toThrow();
  });
});

it("reads big-endian blocks, as some cameras write them, and takes out every block of a JPEG", async () => {
  const jpeg = await canvas().jpeg().toBuffer();
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 8, 0, 0, 0, 0, 0, 0]);
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 8 + tiff.length]), Buffer.from("Exif\0\0"), tiff]);
  const second = Buffer.from(segment);
  second[second.length - 8 + 1] = 3;
  const taken = takeOrientation(new Uint8Array(Buffer.concat([jpeg.subarray(0, 2), segment, second, jpeg.subarray(2)])), "image/jpeg");
  expect(taken.orientation).toBe(8);
  expect((await read(taken.picture)).equals(jpeg)).toBe(true);
});
