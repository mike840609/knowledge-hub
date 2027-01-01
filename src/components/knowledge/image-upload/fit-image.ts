export type Size = { width: number; height: number };

/** In proportion, never larger than it is, and never less than a pixel. */
export function fitInside({ width, height }: Size, edge: number): Size {
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** What `setTransform` takes to draw a picture of this size upright. Orientations 5 to 8 also swap its sides. */
export function uprightTransform(orientation: number, { width, height }: Size): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2: return [-1, 0, 0, 1, width, 0];
    case 3: return [-1, 0, 0, -1, width, height];
    case 4: return [1, 0, 0, -1, 0, height];
    case 5: return [0, 1, 1, 0, 0, 0];
    case 6: return [0, 1, -1, 0, height, 0];
    case 7: return [0, -1, -1, 0, height, width];
    case 8: return [0, -1, 1, 0, 0, width];
    default: return [1, 0, 0, 1, 0, 0];
  }
}

/** Writes the picture at this size. A canvas asked for a type it cannot write answers with a PNG. */
export type Encode = (type: string, quality: number | undefined, size: Size) => Promise<Blob>;

const QUALITIES = [0.92, 0.82, 0.72, 0.6];

/** The best picture of at most this many bytes: a lower quality first, then a smaller size. */
export async function encodeWithin(bytes: number, full: Size, isOpaque: () => boolean, encode: Encode): Promise<Blob> {
  let type = "image/webp";
  for (let scale = 1; ; scale *= 0.8) {
    const size = { width: Math.max(1, Math.round(full.width * scale)), height: Math.max(1, Math.round(full.height * scale)) };
    for (const quality of QUALITIES) {
      let blob = await encode(type, type === "image/png" ? undefined : quality, size);
      if (type === "image/webp" && blob.type !== type) {
        // JPEG has no transparency. Only a browser without WebP has to look for any.
        type = isOpaque() ? "image/jpeg" : "image/png";
        if (type === "image/jpeg") blob = await encode(type, quality, size);
      }
      if (blob.size <= bytes) return blob;
      if (type === "image/png") break;
    }
  }
}
