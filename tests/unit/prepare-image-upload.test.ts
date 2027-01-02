import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareImageUpload } from "@/components/knowledge/prepare-image-upload";
import { MAX_IMAGE_BYTES } from "@/lib/note-images";

const sample = () => sharp({ create: { width: 16, height: 4, channels: 3, background: "#12562a" } });
const large = (header: Uint8Array, type: string) =>
  new File([Uint8Array.from(header), new Uint8Array(MAX_IMAGE_BYTES)], "Photo", { type });

function canvas(...sizes: number[]) {
  const drawImage = vi.fn();
  const bitmap = { width: 4000, height: 2000, close: vi.fn() };
  const decode = vi.fn(async () => bitmap);
  const surface = {
    width: 0, height: 0, getContext: () => ({ drawImage }),
    toBlob: vi.fn((callback: BlobCallback, type: string) => {
      const size = sizes.shift();
      callback(size ? new Blob([new Uint8Array(size)], { type }) : null);
    }),
  };
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("document", { createElement: () => surface });
  return { bitmap, decode, surface, drawImage };
}

afterEach(() => vi.unstubAllGlobals());

describe("browser image preparation", () => {
  it("leaves files at the byte limit to server validation and never decodes unsupported or empty files", async () => {
    const { decode } = canvas();
    const signal = new AbortController().signal;
    const file = new File([new Uint8Array(MAX_IMAGE_BYTES)], "photo.jpg", { type: "image/jpeg" });
    expect(await prepareImageUpload(file, signal)).toBe(file);
    for (const invalid of [new File([], "empty.png", { type: "image/png" }), new File(["a"], "a.gif", { type: "image/gif" })]) {
      expect(await prepareImageUpload(invalid, signal)).toBeNull();
    }
    expect(decode).not.toHaveBeenCalled();
  });

  it.each(["jpeg", "png", "webp", "lossless", "extended"] as const)("bounds a large %s, shrinks again if necessary, then releases the bitmap", async kind => {
    const { bitmap, surface, drawImage } = canvas(MAX_IMAGE_BYTES + 1, MAX_IMAGE_BYTES);
    const bytes = await (kind === "lossless" ? sample().webp({ lossless: true }) :
      kind === "extended" ? sample().ensureAlpha(0.5).webp() : sample().toFormat(kind)).toBuffer();
    const type = kind === "jpeg" || kind === "png" ? "image/" + kind : "image/webp";
    const body = await prepareImageUpload(large(bytes, type), new AbortController().signal);
    expect(body?.size).toBe(MAX_IMAGE_BYTES);
    expect(body?.type).toBe(kind === "jpeg" ? "image/jpeg" : "image/webp");
    expect(drawImage).toHaveBeenNthCalledWith(1, bitmap, 0, 0, 2560, 1280);
    expect(drawImage.mock.calls[1][3]).toBeLessThan(2560);
    expect(surface.width).toBe(0);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it("rejects corrupt, mismatched, animated and excessive dimensions before decoding", async () => {
    const { decode } = canvas();
    const png = await sample().png().toBuffer();
    const apng = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 0]), Buffer.from("acTL"), png.subarray(33)]);
    const animation = await sharp(Buffer.alloc(40 * 2 * 3).fill(255, 120), { raw: { width: 40, height: 2, channels: 3, pageHeight: 1 } })
      .webp({ loop: 0, delay: [100, 100] }).toBuffer();
    const huge = Buffer.from(png);
    huge.writeUInt32BE(5000, 16);
    huge.writeUInt32BE(5000, 20);
    for (const [bytes, type] of [
      [Buffer.from("<svg/>"), "image/png"], [png, "image/jpeg"], [apng, "image/png"], [animation, "image/webp"],
      [huge, "image/png"], [Buffer.from([255, 216, 255, 224, 0, 0]), "image/jpeg"],
    ] as const) {
      expect(await prepareImageUpload(large(bytes, type), new AbortController().signal)).toBeNull();
    }
    expect(decode).not.toHaveBeenCalled();
  });

  it("cancels during decode and releases the result without encoding", async () => {
    const { decode, bitmap, surface } = canvas(100);
    const controller = new AbortController();
    decode.mockImplementationOnce(async () => { controller.abort(); return bitmap; });
    await expect(prepareImageUpload(large(await sample().png().toBuffer(), "image/png"), controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(surface.toBlob).not.toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it("does not send an empty result if the browser fails to encode", async () => {
    const { bitmap } = canvas();
    expect(await prepareImageUpload(large(await sample().png().toBuffer(), "image/png"), new AbortController().signal)).toBeNull();
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
