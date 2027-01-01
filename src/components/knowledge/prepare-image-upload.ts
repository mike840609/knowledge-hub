import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE, MAX_IMAGE_PIXELS } from "@/lib/note-images";

const fits = (width: number, height: number) => width > 0 && height > 0 && width * height <= MAX_IMAGE_PIXELS;

// Preflight before allocating a decoded bitmap. Refuse animations rather
// than silently flattening them. The browser decoder still has to succeed
// and the server validates the new binary independently.
function canDecode(header: DataView, type: string) {
  const byte = (at: number) => header.getUint8(at);
  const tag = (at: number) => String.fromCharCode(byte(at), byte(at + 1), byte(at + 2), byte(at + 3));
  if (type === "image/png") {
    if (tag(0) !== "\x89PNG" || tag(4) !== "\r\n\x1a\n" || tag(12) !== "IHDR" || header.getUint32(8) !== 13) return false;
    if (!fits(header.getUint32(16), header.getUint32(20))) return false;
    // An APNG animation control chunk must precede the first image data.
    for (let at = 33; at + 8 <= header.byteLength; at += header.getUint32(at) + 12) {
      const chunk = tag(at + 4);
      if (chunk === "acTL") return false;
      if (chunk === "IDAT") return true;
    }
  }
  if (type === "image/webp" && tag(0) === "RIFF" && tag(8) === "WEBP") {
    const chunk = tag(12);
    if (chunk === "VP8X") {
      const dimension = (at: number) => 1 + header.getUint16(at, true) + (byte(at + 2) << 16);
      return !(byte(20) & 2) && fits(dimension(24), dimension(27));
    }
    if (chunk === "VP8L" && byte(20) === 0x2f) {
      const size = header.getUint32(21, true);
      return fits(1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff));
    }
    if (chunk === "VP8 " && byte(23) === 0x9d && byte(24) === 1 && byte(25) === 0x2a) {
      return fits(header.getUint16(26, true) & 0x3fff, header.getUint16(28, true) & 0x3fff);
    }
  }
  if (type === "image/jpeg" && header.getUint16(0) === 0xffd8) {
    // Skip EXIF, color profiles and tables to the first start-of-frame marker.
    let at = 2;
    while (at + 4 <= header.byteLength && byte(at) === 0xff) {
      while (byte(at) === 0xff) at++;
      const marker = byte(at++);
      const size = header.getUint16(at);
      if (size < 2 || marker === 0xda || marker === 0xd9) return false;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return size >= 8 && fits(header.getUint16(at + 5), header.getUint16(at + 3));
      }
      at += size;
    }
  }
  return false;
}

export function isImageUploadCandidate(file: Blob) {
  return file.size > 0 && IMAGE_TYPES.includes(file.type);
}

export async function prepareImageUpload(file: File, signal: AbortSignal): Promise<Blob | null> {
  signal.throwIfAborted();
  if (!isImageUploadCandidate(file)) return null;
  if (file.size <= MAX_IMAGE_BYTES) return file;
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    // Only read a bounded prefix for headers, even for a very large source.
    const header = await file.slice(0, 1024 * 1024).arrayBuffer();
    signal.throwIfAborted();
    if (!canDecode(new DataView(header), file.type)) return null;
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    signal.throwIfAborted();
    if (!fits(bitmap.width, bitmap.height)) return null;
    canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    const longest = Math.max(bitmap.width, bitmap.height);
    // Safari may return PNG when WebP encoding is unavailable. Keep alpha
    // and reduce the edge until even an uncompressed RGBA canvas fits.
    for (let edge = Math.min(longest, MAX_IMAGE_EDGE); ; edge = Math.floor(edge * 0.8)) {
      canvas.width = Math.max(1, Math.round(bitmap.width * edge / longest));
      canvas.height = Math.max(1, Math.round(bitmap.height * edge / longest));
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas!.toBlob(resolve, type, 0.92));
      signal.throwIfAborted();
      if (!blob || !isImageUploadCandidate(blob)) return null;
      if (blob.size <= MAX_IMAGE_BYTES) return blob;
      if (edge <= 960) return null;
    }
  } catch {
    signal.throwIfAborted();
    return null;
  } finally {
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
  }
}
