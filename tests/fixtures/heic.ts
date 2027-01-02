import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Five HEIC files of at most 1.5 kB, drawn for the tests and encoded with libheif 1.17.6 (`heif-enc -q 90`, x265).
 * No photograph is among them.
 *
 * - `upright`: 96 × 64, four colours (see `CORNERS`).
 * - `turned`: the same picture with an `irot` of one quarter turn anticlockwise added to its `ipco` and `ipma` boxes, as
 *   a phone writes a portrait, so it is shown 64 × 96.
 * - `second-primary`: a blue picture first and the four colours second, with `pitm` naming the second.
 * - `display-p3`: 64 × 64 of `P3`, marked as Display P3 (`--colour_primaries 12 --transfer_characteristic 13`).
 * - `tiles`: the four colours as an iPhone stores a photo. Hidden tiles, here four of 64 × 64, each encoded by itself, and
 *   a `grid` item that puts them together, cuts them to 120 × 88 and is the primary one. Its `irot` of three quarter turns
 *   anticlockwise, as of a phone held upright, shows it 88 × 120.
 */
export type HeicFixture = "upright" | "turned" | "second-primary" | "display-p3" | "tiles";

export const heicPath = (name: HeicFixture) => path.join(process.cwd(), "tests", "fixtures", "heic", `${name}.heic`);
export const heic = (name: HeicFixture) => readFileSync(heicPath(name));

/**
 * The colours of `upright`, by where they are seen. `turned` shows top right, bottom right, top left, bottom left in this
 * order, and `tiles` bottom left, top left, bottom right, top right.
 */
export const CORNERS = { topLeft: [200, 30, 30], topRight: [30, 160, 60], bottomLeft: [30, 60, 200], bottomRight: [230, 200, 40] } as const;
/** The numbers in `display-p3`, and the same colour in sRGB. */
export const P3 = { stored: [200, 100, 50], srgb: [215, 93, 31] } as const;

/** The same file under another `ftyp` major brand, which is what tells a sequence from a picture. */
export function rebranded(file: Buffer, brand: string): Buffer {
  const copy = Buffer.from(file);
  copy.write(brand, 8, "latin1");
  return copy;
}
