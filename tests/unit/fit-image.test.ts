import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { encodeWithin, fitInside, uprightTransform, type Encode } from "@/components/knowledge/image-upload/fit-image";

describe("the size of a picture that is made smaller", () => {
  it.each([
    [[4032, 3024], [2560, 1920]],
    [[3024, 4032], [1920, 2560]],
    [[12000, 9000], [2560, 1920]],
    [[2560, 100], [2560, 100]],
    [[800, 600], [800, 600]],
    [[30000, 3], [2560, 1]],
  ])("is in proportion and at most 2,560 on the longer side: %j", ([width, height], [w, h]) => {
    expect(fitInside({ width, height }, 2560)).toEqual({ width: w, height: h });
  });
});

describe("turning a picture upright", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("puts every pixel where sharp puts it for orientation %i", async orientation => {
    const width = 5, height = 3;
    const pixels = Buffer.from(Array.from({ length: width * height }, (_, index) => [index * 10, 255 - index * 10, 7]).flat());
    const { data, info } = await sharp(await sharp(pixels, { raw: { width, height, channels: 3 } }).png().withMetadata({ orientation }).toBuffer())
      .autoOrient().raw().toBuffer({ resolveWithObject: true });
    const [a, b, c, d, e, f] = uprightTransform(orientation, { width, height });
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const to = { x: Math.floor(a * (x + 0.5) + c * (y + 0.5) + e), y: Math.floor(b * (x + 0.5) + d * (y + 0.5) + f) };
      const at = (to.y * info.width + to.x) * 3;
      expect([...data.subarray(at, at + 3)]).toEqual([...pixels.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)]);
    }
    expect(info.width).toBe(orientation > 4 ? height : width);
  });
});

describe("encoding within a number of bytes", () => {
  const size = { width: 1000, height: 500 };
  /** A canvas that writes the given types, each a fixed number of bytes a pixel at full quality. */
  function canvas(weights: Record<string, number>) {
    return vi.fn<Encode>(async (type, quality, { width, height }) => {
      const written = type in weights ? type : "image/png";
      return new Blob([new Uint8Array(Math.ceil(width * height * weights[written] * (written === "image/png" ? 1 : quality ?? 1)))], { type: written });
    });
  }
  const asked = (encode: ReturnType<typeof canvas>) => encode.mock.calls.map(([type, quality, { width }]) => [type.slice(6), quality, width]);

  it("stops at the first quality that fits, and never grows or shrinks a picture that does", async () => {
    const encode = canvas({ "image/webp": 1, "image/png": 4 });
    const blob = await encodeWithin(430_000, size, () => true, encode);
    expect([blob.type, blob.size]).toEqual(["image/webp", 410_000]);
    expect(asked(encode)).toEqual([["webp", 0.92, 1000], ["webp", 0.82, 1000]]);
  });

  it("lowers the quality first and the size only then", async () => {
    const encode = canvas({ "image/webp": 1, "image/png": 4 });
    const blob = await encodeWithin(250_000, size, () => true, encode);
    expect(blob.size).toBeLessThanOrEqual(250_000);
    expect(asked(encode)).toEqual([["webp", 0.92, 1000], ["webp", 0.82, 1000], ["webp", 0.72, 1000], ["webp", 0.6, 1000], ["webp", 0.92, 800], ["webp", 0.82, 800], ["webp", 0.72, 800]]);
  });

  it("writes a JPEG of an opaque picture where the canvas writes no WebP", async () => {
    const encode = canvas({ "image/jpeg": 1, "image/png": 4 });
    const blob = await encodeWithin(500_000, size, () => true, encode);
    expect(blob.type).toBe("image/jpeg");
    expect(asked(encode)).toEqual([["webp", 0.92, 1000], ["jpeg", 0.92, 1000]]);
  });

  it("keeps the transparency of a picture there, and shrinks it until it fits", async () => {
    const encode = canvas({ "image/jpeg": 1, "image/png": 4 });
    const opaque = vi.fn(() => false);
    const blob = await encodeWithin(1_000_000, size, opaque, encode);
    expect([blob.type, blob.size <= 1_000_000]).toEqual(["image/png", true]);
    // A PNG has no quality to lower, and the first one is the answer to the WebP that was asked for.
    expect(asked(encode)).toEqual([["webp", 0.92, 1000], ["png", undefined, 800], ["png", undefined, 640]]);
    expect(opaque).toHaveBeenCalledTimes(1);
  });
});
