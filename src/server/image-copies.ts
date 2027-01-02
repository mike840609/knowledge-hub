import sharp from "sharp";
import { IMAGE_WIDTHS } from "@/lib/image-sizes";
import type { ImageCopy } from "@/modules/knowledge/ports/asset-storage";

/** Of the original's bytes. A larger copy takes its space for good and saves each reader less than half. */
const WORTH_KEEPING = 0.5;

/**
 * The smaller copies of a stored image. Made once, when it is uploaded, or by
 * `scripts/db/make-image-copies.ts`. No request ever resizes one.
 */
export async function imageCopies(original: Uint8Array): Promise<ImageCopy[]> {
  const { width: originalWidth = 0 } = await sharp(original).metadata();
  const copies: ImageCopy[] = [];
  // One at a time: three decoded images at once would be most of a small server's memory.
  for (const width of IMAGE_WIDTHS) {
    if (width >= originalWidth) break;
    const { data, info } = await sharp(original).resize({ width }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    if (data.byteLength <= original.byteLength * WORTH_KEEPING) copies.push({ width: info.width, height: info.height, bytes: data });
  }
  return copies;
}
