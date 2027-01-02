import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { inspectImage, recogniseImage, showsTurning, type ImageFacts } from "@/components/knowledge/image-upload/inspect-image";
import { readImageUpload } from "@/server/image-upload";
import { heic, rebranded } from "../fixtures/heic";

const canvas = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: { r: 200, g: 100, b: 50, alpha: 0.5 } } });
const inspect = (bytes: Uint8Array) => inspectImage(new Uint8Array(bytes), true) as ImageFacts | null;

/** Two frames, as sharp writes them from one tall raw picture. */
const animatedWebp = () => sharp(Buffer.concat([Buffer.alloc(16 * 16 * 4, 255), Buffer.alloc(16 * 16 * 4, Buffer.from([10, 20, 30, 255]))]), {
  raw: { width: 16, height: 32, channels: 4, pageHeight: 16 },
}).webp({ loop: 0, delay: [100, 100] }).toBuffer();

/** An animation control chunk right after the header, where an animated PNG has it. */
async function animatedPng() {
  const png = await canvas(20, 10).png().toBuffer();
  const control = Buffer.alloc(20);
  control.writeUInt32BE(8, 0);
  control.write("acTL", 4, "latin1");
  return Buffer.concat([png.subarray(0, 33), control, png.subarray(33)]);
}

function box(type: string, ...parts: Uint8Array[]) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}
const ftyp = (major: string, ...compatible: string[]) => box("ftyp", Buffer.from(major), Buffer.alloc(4), Buffer.from(compatible.join("")));
const size = (width: number, height: number) => {
  const body = Buffer.alloc(12);
  body.writeUInt32BE(width, 4);
  body.writeUInt32BE(height, 8);
  return box("ispe", body);
};
/** A HEIC as an iPhone writes one: many tiles, a grid that is the picture, wide indices and an ICC profile named in UTF-16. */
function phonePhoto({ turn, width = 4032, height = 3024 }: { turn?: number; width?: number; height?: number } = {}) {
  const name = Buffer.from("Display P3", "utf16le").swap16();
  const properties = [size(512, 512), box("colr", Buffer.from("prof"), Buffer.alloc(40), name), size(width, height), ...(turn === undefined ? [] : [box("irot", Buffer.from([turn]))])];
  const association = Buffer.from([0, 0, 0, 1, 0, 0, 0, 2, /* tile 1 */ 0, 1, 1, 0x80, 1, /* grid 49 */ 0, 49, turn === undefined ? 2 : 3, 0, 2, 0x80, 3, ...(turn === undefined ? [] : [0x80, 4])]);
  return Buffer.concat([ftyp("heic", "mif1", "MiHE", "heic"), box("free", Buffer.alloc(5)), box("meta", Buffer.alloc(4),
    box("pitm", Buffer.from([0, 0, 0, 0, 0, 49])), box("iprp", box("ipco", ...properties), box("ipma", association)))]);
}

describe("recognising a picture from its bytes", () => {
  it.each([
    ["PNG", "image/png", () => canvas(37, 21).png().toBuffer()],
    ["PNG with transparency", "image/png", () => canvas(37, 21, 4).png().toBuffer()],
    ["JPEG", "image/jpeg", () => canvas(37, 21).jpeg().toBuffer()],
    ["progressive JPEG", "image/jpeg", () => canvas(37, 21).jpeg({ progressive: true }).toBuffer()],
    ["JPEG with EXIF and a profile", "image/jpeg", () => canvas(37, 21).withMetadata({ orientation: 6 }).jpeg().toBuffer()],
    ["lossy WebP", "image/webp", () => canvas(37, 21).webp().toBuffer()],
    ["lossless WebP", "image/webp", () => canvas(37, 21).webp({ lossless: true }).toBuffer()],
    ["WebP with transparency", "image/webp", () => canvas(37, 21, 4).webp().toBuffer()],
    ["WebP with a profile", "image/webp", () => canvas(37, 21).withMetadata().webp().toBuffer()],
  ])("reads the format and the size of a %s as the server does", async (_, type, make) => {
    const bytes = await make();
    const metadata = await sharp(bytes).metadata();
    expect(inspect(bytes)).toMatchObject({ type, width: metadata.width, height: metadata.height, animated: false });
    expect([metadata.width, metadata.height, metadata.mediaType]).toEqual([37, 21, type]);
  });

  it("finds animation in the files the server refuses for it, and in no other", async () => {
    const files = [await animatedPng(), await animatedWebp(), await canvas(20, 10).png().toBuffer(), await canvas(20, 10).webp().toBuffer()];
    const found = files.map(file => inspect(file)?.animated);
    expect(found).toEqual([true, true, false, false]);
    const refused = await Promise.all(files.map((body, index) => readImageUpload(new Request("http://hub.test/", {
      method: "POST", body: new Uint8Array(body), headers: { "content-type": index % 2 ? "image/webp" : "image/png" },
    })).then(() => false, () => true)));
    expect(refused).toEqual(found);
  });

  it.each([
    ["upright", { width: 96, height: 64, turned: 0, displayP3: false }],
    ["turned", { width: 64, height: 96, turned: 1, displayP3: false }],
    ["second-primary", { width: 96, height: 64, turned: 0, displayP3: false }],
    ["display-p3", { width: 64, height: 64, turned: 0, displayP3: true }],
    ["tiles", { width: 88, height: 120, turned: 3, displayP3: false }],
  ] as const)("reads the %s HEIC as it will be seen", (name, facts) => {
    expect(inspect(heic(name))).toEqual({ type: "image/heic", animated: false, mirrored: false, ...facts });
  });

  it("reads the whole picture of a phone's photo, not one of its tiles", () => {
    expect(inspect(phonePhoto())).toEqual({ type: "image/heic", animated: false, width: 4032, height: 3024, turned: 0, mirrored: false, displayP3: true });
    expect(inspect(phonePhoto({ turn: 3 }))).toEqual({ type: "image/heic", animated: false, width: 3024, height: 4032, turned: 3, mirrored: false, displayP3: true });
  });

  it.each([
    ["nothing to turn", { turned: 0 }, true],
    ["a quarter turn, which swaps the sides", { turned: 1 }, true],
    ["a quarter turn of a square", { turned: 3, width: 3024 }, false],
    ["a half turn", { turned: 2 }, false],
    ["a mirrored picture", { mirrored: true }, false],
  ])("knows whether a decoder's answer shows that it turned the picture: %s", (_, facts, shows) => {
    expect(showsTurning({ type: "image/heic", width: 4032, height: 3024, animated: false, ...facts })).toBe(shows);
  });

  it.each(["msf1", "hevc", "hevx"])("calls a file of the brand %s a sequence", brand => {
    expect(inspect(rebranded(heic("upright"), brand))).toMatchObject({ type: "image/heic", animated: true });
  });

  it("knows a still HEIC by a brand it is compatible with", () => {
    expect(inspect(rebranded(heic("upright"), "mif1"))).toMatchObject({ type: "image/heic", animated: false, width: 96, height: 64 });
  });

  it("takes nothing else", async () => {
    const others = [
      await canvas(20, 10).gif().toBuffer(), await canvas(20, 10).avif().toBuffer(), await canvas(20, 10).tiff().toBuffer(),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from("not a png"), Buffer.alloc(1000), Buffer.alloc(0),
      Buffer.concat([ftyp("isom", "mp42"), Buffer.alloc(100)]), Buffer.concat([ftyp("mif1", "avif", "miaf"), Buffer.alloc(100)]),
    ];
    for (const bytes of others) expect(inspect(bytes)).toBeNull();
  });

  it("asks for more when the answer is not in the bytes it has, and never throws on a file cut short", async () => {
    const files = [await canvas(37, 21).png().toBuffer(), await canvas(37, 21).jpeg().toBuffer(), await canvas(37, 21).webp().toBuffer(), await animatedWebp(), heic("turned"), phonePhoto({ turn: 1 })];
    for (const file of files) {
      const whole = inspect(file);
      let answered = false;
      for (let length = 0; length <= file.length; length++) {
        const part = new Uint8Array(file.subarray(0, length));
        const facts = inspectImage(part, false);
        expect(inspectImage(part, true)).not.toBe("more");
        // Once the header is there the answer no longer changes.
        if (facts !== "more") answered = true;
        expect(facts, `${length} bytes`).toEqual(answered ? whole : "more");
      }
      expect(answered).toBe(true);
    }
  });

  it("ends on sizes that lead nowhere", () => {
    const loop = Buffer.concat([ftyp("heic", "heic"), Buffer.from([0, 0, 0, 0]), Buffer.from("free")]);
    expect(inspect(loop)).toBeNull();
    const backwards = Buffer.from(heic("upright"));
    backwards.writeUInt32BE(4, 28);
    expect(inspect(backwards)).toBeNull();
    expect(inspect(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xe0, 0, 0]))).toBeNull();
  });
});

describe("reading a file", () => {
  it("reads the opening only, unless the size is further in", async () => {
    const jpeg = await canvas(37, 21).jpeg().toBuffer();
    const small = new File([new Uint8Array(jpeg), new Uint8Array(1_000_000)], "small.jpg");
    const whole = { small: 0, late: 0 };
    small.arrayBuffer = async () => { whole.small++; return new ArrayBuffer(0); };
    expect(await recogniseImage(small)).toMatchObject({ type: "image/jpeg", width: 37, height: 21 });
    expect(whole.small).toBe(0);

    // Seven comments of 64 KiB before the picture's own header, as a depth map or a long edit history makes them.
    const comment = Buffer.alloc(65_537, 1);
    comment.set([0xff, 0xfe, 0xff, 0xff]);
    const late = new File([new Uint8Array(jpeg.subarray(0, 2)), ...Array(7).fill(new Uint8Array(comment)), new Uint8Array(jpeg.subarray(2))], "late.jpg");
    const read = late.arrayBuffer.bind(late);
    late.arrayBuffer = () => { whole.late++; return read(); };
    expect(await recogniseImage(late)).toMatchObject({ type: "image/jpeg", width: 37, height: 21 });
    expect(whole.late).toBe(1);
  });
});
