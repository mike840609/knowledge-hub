import sharp from "sharp";
import { IMAGE_FORMAT_HINT, IMAGE_TYPES, MAX_IMAGE_BYTES } from "@/lib/note-images";
import { DomainError } from "@/shared/domain/errors";
import { imageCopies } from "./image-copies";

const invalidImage = () => new DomainError("INVALID_IMAGE", "Use a readable, still PNG, JPEG or WebP image up to 24 megapixels.");
const tooLarge = () => new DomainError("IMAGE_TOO_LARGE", IMAGE_FORMAT_HINT);

async function readBounded(request: Request): Promise<Buffer> {
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES) throw tooLarge();
  if (!request.body) throw invalidImage();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

// Refuse other formats (especially SVG) before invoking a decoder. The decoder
// checks the file as well, and only its freshly encoded output is ever served.
function imageType(input: Buffer) {
  if (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return "image/jpeg";
  if (input.toString("latin1", 0, 4) === "RIFF" && input.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (input.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n") {
    // libvips decodes APNG as a single frame. An animation control chunk
    // must precede the first image data chunk in an animated PNG.
    for (let offset = 8; offset + 12 <= input.length; offset += 12 + input.readUInt32BE(offset)) {
      const chunk = input.toString("latin1", offset + 4, offset + 8);
      if (chunk === "acTL") return;
      if (chunk === "IDAT") return "image/png";
    }
  }
}

export async function readImageUpload(request: Request) {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!type || !IMAGE_TYPES.includes(type)) throw invalidImage();
  const input = await readBounded(request);
  if (imageType(input) !== type) throw invalidImage();
  try {
    const image = sharp(input, { limitInputPixels: 24_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    if ((metadata.pages ?? 1) !== 1 || metadata.mediaType !== type) throw invalidImage();
    const { data, info } = await image.autoOrient()
      .resize(2560, 2560, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer({ resolveWithObject: true });
    if (data.byteLength > MAX_IMAGE_BYTES) throw tooLarge();
    return { bytes: data, width: info.width, height: info.height, copies: await imageCopies(data) };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw invalidImage();
  }
}
