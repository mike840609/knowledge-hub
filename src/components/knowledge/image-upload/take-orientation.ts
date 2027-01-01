import type { ImageFacts } from "./inspect-image";

const text = (view: DataView, at: number, length: number) =>
  Array.from({ length }, (_, index) => String.fromCharCode(view.getUint8(at + index))).join("");

type Block = { from: number; to: number; exif: number };

/** The parts of a file that hold EXIF data: for a JPEG and a PNG with their own wrapping, so that they can be left out. */
function* blocks(view: DataView, type: ImageFacts["type"]): Generator<Block> {
  if (type === "image/jpeg") {
    for (let at = 2; view.getUint8(at) === 0xff;) {
      const marker = view.getUint8(at + 1);
      if (marker === 0xff) { at++; continue; }
      if (marker === 0xda) return; // The picture itself.
      const to = at + 2 + view.getUint16(at + 2);
      if (marker === 0xe1 && text(view, at + 4, 6) === "Exif\0\0") yield { from: at, to, exif: at + 10 };
      at = Math.max(to, at + 4);
    }
  } else if (type === "image/png") {
    for (let at = 8; ;) {
      const to = at + 12 + view.getUint32(at);
      const chunk = text(view, at + 4, 4);
      if (chunk === "IEND") return;
      if (chunk === "eXIf") yield { from: at, to, exif: at + 8 };
      at = to;
    }
  } else if (type === "image/webp") {
    for (let at = 12; ;) {
      const size = view.getUint32(at + 4, true);
      if (text(view, at, 4) === "EXIF") yield { from: at + 8, to: at + 8 + size, exif: at + (text(view, at + 8, 6) === "Exif\0\0" ? 14 : 8) };
      at += 8 + size + size % 2;
    }
  }
}

/** The `Orientation` entry of a TIFF directory, 1 to 8. */
function orientationAt(view: DataView, start: number): number {
  const little = view.getUint16(start) === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return 1;
  const directory = start + view.getUint32(start + 4, little);
  for (let entry = view.getUint16(directory, little) - 1; entry >= 0; entry--) {
    const at = directory + 2 + entry * 12;
    if (view.getUint16(at, little) !== 0x0112) continue;
    const value = view.getUint16(at + 8, little);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/**
 * Browsers disagree on whether decoding turns a picture upright: Chromium does it for a JPEG and a PNG and not for a
 * WebP. So the orientation is read and taken out here, and whoever decodes the rest turns it, exactly once. The bytes
 * are changed in place for a WebP, whose header counts its chunks' sizes.
 */
export function takeOrientation(bytes: Uint8Array<ArrayBuffer>, type: ImageFacts["type"]): { orientation: number; picture: Blob } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found: Block[] = [];
  let orientation = 1;
  // A read past the end is the view's RangeError: the file ends there, and what was found before it stands.
  const quietly = (read: () => void) => { try { read(); } catch (error) { if (!(error instanceof RangeError)) throw error; } };
  quietly(() => { for (const block of blocks(view, type)) found.push(block); });
  if (found.length) quietly(() => { orientation = orientationAt(view, found[0].exif); });
  if (type === "image/webp") {
    for (const { from, to } of found) bytes.fill(0, from, to);
    return { orientation, picture: new Blob([bytes], { type }) };
  }
  const kept = [0, ...found.flatMap(({ from, to }) => [from, to]), bytes.length];
  const parts = Array.from({ length: kept.length / 2 }, (_, index) => bytes.subarray(kept[index * 2], kept[index * 2 + 1]));
  return { orientation, picture: new Blob(parts, { type }) };
}
