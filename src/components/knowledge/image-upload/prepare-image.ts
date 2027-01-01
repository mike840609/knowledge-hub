import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, MAX_SOURCE_BYTES, MAX_SOURCE_PIXELS, canPrepareImages } from "@/lib/note-images";
import { recogniseImage, type ImageFacts } from "./inspect-image";
import { UploadFailure } from "./upload-queue";

export type PrepareRequest = { file: Blob; facts: ImageFacts; /** For a picture that goes up as it is. */ thumbnailOnly: boolean };
export type PrepareAnswer = { thumbnail: Blob } | { image: Blob } | { failed: "decoder" | "picture" };

const LONGEST = 120_000;

/** Whether the endpoint takes the file as it is. */
const fits = (file: Blob, { type, width, height }: ImageFacts) =>
  type !== "image/heic" && file.size <= MAX_IMAGE_BYTES && width * height <= MAX_IMAGE_PIXELS;

/** Null is a file no later step can help. One hint holds all the reasons, so none is given. */
export async function checkImage(file: File): Promise<ImageFacts | null> {
  if (!file.size || file.size > MAX_SOURCE_BYTES) return null;
  // A folder, or a file that has moved or is not on this device, fails to read.
  const facts = await recogniseImage(file).catch(() => null);
  if (!facts || facts.animated || facts.width * facts.height > MAX_SOURCE_PIXELS) return null;
  return fits(file, facts) || canPrepareImages() ? facts : null;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Runs the worker for one picture. A worker of its own each time, and one at a time: WebAssembly never gives memory
 * back, a decoder cannot be interrupted, and two large pictures at once could be too many for a phone.
 */
function run(request: PrepareRequest, signal: AbortSignal, onThumbnail: (thumbnail: Blob) => void): Promise<Blob | null> {
  const turn = last.then(() => new Promise<Blob | null>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./prepare.worker.ts", import.meta.url), { type: "module" });
    const end = (finish: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      finish();
    };
    const fail = (reason: string, retry: boolean) => end(() => reject(new UploadFailure(reason, retry)));
    const cancel = () => end(() => reject(signal.reason));
    const unloaded = () => fail("Could not load the image converter. Check your connection, then try again.", true);
    const timer = setTimeout(() => fail("This picture took too long to prepare. Save it as a smaller JPEG and insert that.", false), LONGEST);
    signal.addEventListener("abort", cancel);
    worker.onerror = worker.onmessageerror = unloaded;
    worker.onmessage = ({ data }: MessageEvent<PrepareAnswer>) => {
      if ("image" in data) return end(() => resolve(data.image));
      if ("thumbnail" in data) {
        onThumbnail(data.thumbnail);
        if (request.thumbnailOnly) end(() => resolve(null));
      } else if (data.failed === "decoder") unloaded();
      else fail("Could not read this picture. Save it as a JPEG and insert that.", false);
    };
    worker.postMessage(request);
  }));
  last = turn.catch(() => {});
  return turn;
}

/** The picture to send, within the endpoint's limits. Its thumbnail arrives first, or beside it for one sent as it is. */
export async function prepareImage(file: File, facts: ImageFacts, signal: AbortSignal, onThumbnail: (thumbnail: Blob) => void): Promise<Blob> {
  if (fits(file, facts)) {
    if (canPrepareImages()) run({ file, facts, thumbnailOnly: true }, signal, onThumbnail).catch(() => {});
    return file.type === facts.type ? file : file.slice(0, file.size, facts.type);
  }
  return (await run({ file, facts, thumbnailOnly: false }, signal, onThumbnail))!;
}
