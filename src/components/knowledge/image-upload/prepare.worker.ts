import { encodeWithin, fitInside, uprightTransform, type Size } from "./fit-image";
import type { ImageFacts } from "./inspect-image";
import type { PrepareAnswer, PrepareRequest } from "./prepare-image";
import { takeOrientation } from "./take-orientation";
import { MAX_IMAGE_BYTES } from "@/lib/note-images";

/** The server keeps no more than this on the longer side (`src/server/image-upload.ts`). */
const LONGER_SIDE = 2560;
const THUMBNAIL = 160;

/**
 * libheif-js, unmodified and in two files of its own beside the other static files: see THIRD_PARTY_NOTICES.md. Only
 * their addresses are in this script. WebAssembly may run here and not in the page, because a worker follows the
 * policy its own file was served with (image upload design, "HEIC").
 */
const LOADER = new URL("libheif-js/libheif-wasm/libheif.js", import.meta.url).href;
const DECODER = new URL("libheif-js/libheif-wasm/libheif.wasm", import.meta.url).href;
type HeifImage = {
  is_primary(): boolean;
  get_width(): number;
  get_height(): number;
  display(target: ImageData, done: (target: ImageData | null) => void): void;
};
type Libheif = { HeifDecoder: new () => { decode(file: Uint8Array): HeifImage[] } };
declare function importScripts(...urls: string[]): void;
declare const libheif: (options: { wasmBinary: ArrayBuffer }) => Libheif;

class DecoderMissing extends Error {}

async function loadDecoder(): Promise<Libheif> {
  try {
    const response = await fetch(DECODER);
    if (!response.ok) throw new Error(response.statusText);
    const wasmBinary = await response.arrayBuffer();
    importScripts(LOADER);
    return libheif({ wasmBinary });
  } catch {
    throw new DecoderMissing();
  }
}

const scaled = (size: Size): ImageBitmapOptions => ({ resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" });

async function decodeHeic(file: Blob, facts: ImageFacts, size: Size): Promise<ImageBitmap> {
  // The browser's own decoder is the quicker one where there is one. Its answer shows whether it turned the picture
  // only when turning it swaps the sides, so a half turn and a mirrored picture do not go there.
  if (facts.turned !== 2 && !facts.mirrored) {
    const own = await createImageBitmap(file).catch(() => null);
    if (own?.width === facts.width && own.height === facts.height) return own;
    own?.close();
  }
  const { HeifDecoder } = await loadDecoder();
  const image = new HeifDecoder().decode(new Uint8Array(await file.arrayBuffer())).find(image => image.is_primary());
  if (!image) throw new Error("No picture");
  // These are the file's own numbers, upright. Naming their colour space lets the canvas convert them.
  const pixels = new ImageData(image.get_width(), image.get_height(), { colorSpace: facts.displayP3 ? "display-p3" : "srgb" });
  await new Promise<void>((resolve, reject) => image.display(pixels, shown => shown ? resolve() : reject(new Error("No pixels"))));
  return createImageBitmap(pixels, scaled(size));
}

function draw(picture: ImageBitmap, { width, height }: Size, orientation: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  const stored = orientation > 4 ? { width: height, height: width } : { width, height };
  context.imageSmoothingQuality = "high";
  context.setTransform(...uprightTransform(orientation, stored));
  context.drawImage(picture, 0, 0, stored.width, stored.height);
  return canvas;
}

async function prepare({ file, facts, thumbnailOnly }: PrepareRequest, answer: (data: PrepareAnswer) => void) {
  const stored = fitInside(facts, thumbnailOnly ? THUMBNAIL : LONGER_SIDE);
  let orientation = 1;
  let picture: ImageBitmap;
  if (facts.type === "image/heic") picture = await decodeHeic(file, facts, stored);
  else {
    const taken = takeOrientation(new Uint8Array(await file.arrayBuffer()), facts.type);
    orientation = taken.orientation;
    picture = await createImageBitmap(taken.picture, scaled(stored));
  }
  const upright = orientation > 4 ? { width: stored.height, height: stored.width } : stored;
  answer({ thumbnail: await draw(picture, fitInside(upright, THUMBNAIL), orientation).convertToBlob({ type: "image/webp", quality: 0.8 }) });
  if (thumbnailOnly) return;

  let canvas: OffscreenCanvas;
  let drawn: Size | undefined;
  const isOpaque = () => {
    if (facts.type === "image/jpeg") return true;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 255) return false;
    return true;
  };
  answer({ image: await encodeWithin(MAX_IMAGE_BYTES, upright, isOpaque, (type, quality, size) => {
    if (drawn !== size) {
      canvas = draw(picture, size, orientation);
      drawn = size;
    }
    return canvas.convertToBlob({ type, quality });
  }) });
}

self.onmessage = ({ data }: MessageEvent<PrepareRequest>) => {
  const answer = (message: PrepareAnswer) => self.postMessage(message);
  prepare(data, answer).catch(error => answer({ failed: error instanceof DecoderMissing ? "decoder" : "picture" }));
};
