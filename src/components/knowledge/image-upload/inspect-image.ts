/**
 * What a picture is, read from its own bytes. Neither its name nor the type a browser gives it can be relied on:
 * Windows has no type for a HEIC, and an extension can be wrong. Only headers are read, so the size is known before
 * anything is decoded (image upload design, "Preparing a picture").
 */
export type ImageFacts = {
  type: "image/png" | "image/jpeg" | "image/webp" | "image/heic";
  /** As stored. A HEIC's are as seen: the turning is in its header, and its decoder applies it. */
  width: number;
  height: number;
  animated: boolean;
  /** HEIC only: the quarter turns anticlockwise and the mirroring in the header, and whether its numbers are Display P3. */
  turned?: number;
  mirrored?: boolean;
  displayP3?: boolean;
};

/** Whether the size of a decoded HEIC shows that its decoder turned it upright. Only a quarter turn swaps the sides, and a square has none to swap. */
export const showsTurning = ({ turned, mirrored, width, height }: ImageFacts) => !mirrored && (!turned || (turned !== 2 && width !== height));

const text = (view: DataView, at: number, length: number) =>
  Array.from({ length }, (_, index) => String.fromCharCode(view.getUint8(at + index))).join("");

function png(view: DataView): ImageFacts {
  const size = { width: view.getUint32(16), height: view.getUint32(20) };
  // An animation control chunk comes before the first image data. The server looks for it the same way.
  for (let at = 8; ; at += 12 + view.getUint32(at)) {
    const chunk = text(view, at + 4, 4);
    if (chunk === "acTL" || chunk === "IDAT") return { type: "image/png", ...size, animated: chunk === "acTL" };
  }
}

function jpeg(view: DataView): ImageFacts | null {
  for (let at = 2; ;) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) { at++; continue; } // Padding between segments.
    // The frame header. C4, C8 and CC are tables that share its range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { type: "image/jpeg", width: view.getUint16(at + 7), height: view.getUint16(at + 5), animated: false };
    }
    const length = view.getUint16(at + 2);
    if (marker === 0xda || marker === 0xd9 || length < 2) return null;
    at += 2 + length;
  }
}

function webp(view: DataView): ImageFacts | null {
  const type = "image/webp";
  const chunk = text(view, 12, 4);
  if (chunk === "VP8X") {
    const edge = (at: number) => 1 + view.getUint16(at, true) + (view.getUint8(at + 2) << 16);
    return { type, width: edge(24), height: edge(27), animated: (view.getUint8(20) & 2) !== 0 };
  }
  if (chunk === "VP8L") {
    const bits = view.getUint32(21, true);
    return { type, width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), animated: false };
  }
  return chunk === "VP8 " ? { type, width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, animated: false } : null;
}

type Box = { type: string; start: number; end: number };
function* boxes(view: DataView, start: number, end: number): Generator<Box> {
  for (let at = start; at < end;) {
    let size = view.getUint32(at);
    const type = text(view, at + 4, 4);
    const wide = size === 1;
    if (wide) size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
    else if (size === 0) size = end - at; // The last box of a file may leave its size open.
    if (size < (wide ? 16 : 8)) return;
    yield { type, start: at + (wide ? 16 : 8), end: at + size };
    at += size;
  }
}
const inside = (view: DataView, box: Box | undefined, type: string, skip = 0) =>
  box && [...boxes(view, box.start + skip, box.end)].find(child => child.type === type);

const STILL = ["heic", "heix", "heim", "heis"];
const SEQUENCE = ["msf1", "hevc", "hevx", "hevm", "hevs"];

/** A HEIC lists properties once and names them by number for each of its pictures. Ours is the one `pitm` calls primary. */
function heic(view: DataView): ImageFacts | null {
  const brands = text(view, 8, Math.min(view.getUint32(0) - 8, 1024)).match(/.{4}/gs) ?? [];
  const main = text(view, 8, 4);
  const facts = { type: "image/heic" as const, width: 0, height: 0, animated: false, turned: 0, mirrored: false, displayP3: false };
  if (SEQUENCE.includes(main)) return { ...facts, animated: true };
  if (main.startsWith("avi") || !brands.some(brand => STILL.includes(brand))) return null;
  let meta: Box | undefined;
  // Read on to the end of the bytes, which is not always the end of the file.
  for (const box of boxes(view, 0, Infinity)) if (box.type === "meta") { meta = box; break; }
  const primary = inside(view, meta, "pitm", 4);
  const properties = inside(view, meta, "iprp", 4);
  const uses = inside(view, properties, "ipma");
  const list = inside(view, properties, "ipco");
  if (!primary || !uses || !list) return null;
  const item = view.getUint8(primary.start) ? view.getUint32(primary.start + 4) : view.getUint16(primary.start + 4);
  const known = [...boxes(view, list.start, list.end)];
  const wideItem = view.getUint8(uses.start) > 0;
  const wideIndex = (view.getUint8(uses.start + 3) & 1) !== 0;
  let at = uses.start + 8;
  for (let entries = view.getUint32(uses.start + 4); entries > 0; entries--) {
    const id = wideItem ? view.getUint32(at) : view.getUint16(at);
    at += wideItem ? 4 : 2;
    const count = view.getUint8(at++);
    for (let index = 0; index < count; index++, at += wideIndex ? 2 : 1) {
      if (id !== item) continue;
      const property = known[(wideIndex ? view.getUint16(at) & 0x7fff : view.getUint8(at) & 0x7f) - 1];
      if (property?.type === "ispe") { facts.width = view.getUint32(property.start + 4); facts.height = view.getUint32(property.start + 8); }
      if (property?.type === "irot") facts.turned = view.getUint8(property.start) & 3;
      if (property?.type === "imir") facts.mirrored = true;
      if (property?.type === "colr") {
        // Either a code for the primaries (12 is P3) or a profile, whose name iPhones write in UTF-16.
        facts.displayP3 ||= text(view, property.start, 4) === "nclx" ? view.getUint16(property.start + 4) === 12
          : text(view, property.start, Math.min(property.end - property.start, 4096)).replaceAll("\0", "").includes("Display P3");
      }
    }
  }
  return facts.turned % 2 ? { ...facts, width: facts.height, height: facts.width } : facts;
}

function inspect(view: DataView): ImageFacts | null {
  if (view.getUint16(0) === 0xffd8) return jpeg(view);
  const opening = text(view, 0, 12);
  if (opening.startsWith("\x89PNG\r\n\x1a\n")) return png(view);
  if (opening.startsWith("RIFF") && opening.endsWith("WEBP")) return webp(view);
  return opening.slice(4, 8) === "ftyp" ? heic(view) : null;
}

/** `null` is a file we do not take. `"more"` is an answer that lies beyond these bytes of an incomplete file. */
export function inspectImage(bytes: Uint8Array, complete: boolean): ImageFacts | "more" | null {
  try {
    const facts = inspect(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return facts && (facts.animated || facts.width * facts.height > 0) ? facts : null;
  } catch (error) {
    // Every read above is bounds-checked by the view: a file that ends too early ends here.
    if (error instanceof RangeError) return complete ? null : "more";
    throw error;
  }
}

const OPENING = 256 * 1024;

export async function recogniseImage(file: Blob): Promise<ImageFacts | null> {
  const opening = new Uint8Array(await file.slice(0, OPENING).arrayBuffer());
  const facts = inspectImage(opening, file.size <= OPENING);
  return facts === "more" ? inspectImage(new Uint8Array(await file.arrayBuffer()), true) as ImageFacts | null : facts;
}
