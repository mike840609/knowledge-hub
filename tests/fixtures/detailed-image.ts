import sharp from "sharp";

const TILE = Buffer.alloc(100_003, 0);
for (let i = 0; i < TILE.length; i++) TILE[i] = (i * 2654435761 >>> 13) & 255;

/** The same noise each time: detail a WebP cannot make small, so smaller copies of it are worth keeping, as a photograph's are. */
export async function detailedImage(width: number, height: number, { channels = 3, shift = 0 }: { channels?: 3 | 4; shift?: number } = {}) {
  const pixels = Buffer.alloc(width * height * channels);
  pixels.fill(Buffer.concat([TILE.subarray(shift), TILE.subarray(0, shift)]));
  return sharp(pixels, { raw: { width, height, channels } }).webp({ quality: 86 }).toBuffer();
}
