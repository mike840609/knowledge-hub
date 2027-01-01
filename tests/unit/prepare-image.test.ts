import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkImage, prepareImage, type PrepareAnswer, type PrepareRequest } from "@/components/knowledge/image-upload/prepare-image";
import type { ImageFacts } from "@/components/knowledge/image-upload/inspect-image";
import { MAX_IMAGE_BYTES } from "@/lib/note-images";
import { heic, rebranded } from "../fixtures/heic";

class FakeWorker {
  static all: FakeWorker[] = [];
  /** What the next ones do with a request. Without it they stay silent, as a long conversion does. */
  static answer?: (worker: FakeWorker, request: PrepareRequest) => void;
  onmessage: ((event: { data: PrepareAnswer }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  request?: PrepareRequest;
  terminate = vi.fn();
  constructor() { FakeWorker.all.push(this); }
  postMessage(request: PrepareRequest) { this.request = request; FakeWorker.answer?.(this, request); }
  say(data: PrepareAnswer) { this.onmessage?.({ data }); }
}
const jpeg: ImageFacts = { type: "image/jpeg", width: 6000, height: 4000, animated: false };
const photo: ImageFacts = { type: "image/heic", width: 4032, height: 3024, animated: false, turned: 0 };
const file = (bytes: number | Buffer, name = "Photo.jpg", type = "image/jpeg") =>
  new File([typeof bytes === "number" ? new Uint8Array(bytes) : new Uint8Array(bytes)], name, { type });
const made = (type = "image/webp") => new Blob([new Uint8Array(10)], { type });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
/** Each is ended after its test: a worker left running would hold up the next one. */
const running: AbortController[] = [];
function live() {
  const controller = new AbortController();
  running.push(controller);
  return controller.signal;
}

beforeEach(() => {
  FakeWorker.all = [];
  FakeWorker.answer = undefined;
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("OffscreenCanvas", class {});
});
afterEach(() => {
  for (const controller of running.splice(0)) controller.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("which files are taken", () => {
  const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#127753" } });

  it("reads the format from the bytes, whatever the name and the type say", async () => {
    expect(await checkImage(file(await picture(8, 4).png().toBuffer(), "Photo.heic", "image/heic"))).toMatchObject({ type: "image/png" });
    // Windows gives a HEIC no type.
    expect(await checkImage(file(heic("turned"), "IMG_0001.HEIC", ""))).toMatchObject({ type: "image/heic", width: 64, height: 96 });
  });

  it("takes a picture over the server's limits, and refuses one that could exhaust the tab", async () => {
    const padded = Buffer.concat([await picture(8, 4).jpeg().toBuffer(), Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect(await checkImage(file(padded))).toMatchObject({ width: 8 });
    const huge = file(padded);
    Object.defineProperty(huge, "size", { value: 50 * 1024 * 1024 + 1 });
    expect(await checkImage(huge)).toBeNull();
    const wide = Buffer.from(await picture(8, 4).png().toBuffer());
    wide.writeUInt32BE(12_000, 16);
    wide.writeUInt32BE(10_000, 20);
    expect(await checkImage(file(wide))).toMatchObject({ width: 12_000, height: 10_000 });
    wide.writeUInt32BE(10_001, 20);
    expect(await checkImage(file(wide))).toBeNull();
  });

  it("refuses an animation, another format, an empty file and one that cannot be read", async () => {
    expect(await checkImage(file(rebranded(heic("upright"), "msf1")))).toBeNull();
    expect(await checkImage(file(await picture(8, 4).gif().toBuffer()))).toBeNull();
    expect(await checkImage(file(0))).toBeNull();
    const gone = file(10);
    gone.slice = () => ({ arrayBuffer: () => Promise.reject(new DOMException("", "NotReadableError")) }) as unknown as Blob;
    expect(await checkImage(gone)).toBeNull();
  });

  it("keeps to the server's limits and formats in a browser that cannot prepare a picture", async () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    const small = await picture(8, 4).jpeg().toBuffer();
    expect(await checkImage(file(small))).toMatchObject({ width: 8 });
    expect(await checkImage(file(Buffer.concat([small, Buffer.alloc(MAX_IMAGE_BYTES)])))).toBeNull();
    expect(await checkImage(file(heic("upright")))).toBeNull();
  });
});

describe("preparing a picture", () => {
  it("leaves one within the server's limits as it is, and only draws its thumbnail", async () => {
    const original = file(MAX_IMAGE_BYTES);
    const onThumbnail = vi.fn();
    expect(await prepareImage(original, jpeg, live(), onThumbnail)).toBe(original);
    await settle();
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0].request).toEqual({ file: original, facts: jpeg, thumbnailOnly: true });
    const thumbnail = made();
    FakeWorker.all[0].say({ thumbnail });
    expect(onThumbnail).toHaveBeenCalledWith(thumbnail);
    expect(FakeWorker.all[0].terminate).toHaveBeenCalledOnce();
  });

  it("sends the type that was recognised, not the one the browser gave", async () => {
    const original = file(Buffer.from("bytes"), "Photo.png", "image/png");
    const ready = await prepareImage(original, jpeg, live(), vi.fn());
    expect([ready.type, await ready.text()]).toEqual(["image/jpeg", "bytes"]);
  });

  it.each([
    ["over 4 MiB", MAX_IMAGE_BYTES + 1, jpeg],
    ["over 24 megapixels", 1000, { ...jpeg, width: 6001 }],
    ["a HEIC", 1000, photo],
  ])("encodes one that is %s, thumbnail first", async (_, bytes, facts) => {
    const original = file(bytes);
    const onThumbnail = vi.fn();
    const ready = prepareImage(original, facts, live(), onThumbnail);
    await settle();
    expect(FakeWorker.all[0].request).toEqual({ file: original, facts, thumbnailOnly: false });
    FakeWorker.all[0].say({ thumbnail: made() });
    expect(onThumbnail).toHaveBeenCalledOnce();
    expect(FakeWorker.all[0].terminate).not.toHaveBeenCalled();
    const image = made();
    FakeWorker.all[0].say({ image });
    expect(await ready).toBe(image);
    expect(FakeWorker.all[0].terminate).toHaveBeenCalledOnce();
  });

  it("runs one worker at a time, and goes on after a failure", async () => {
    const first = prepareImage(file(10), photo, live(), vi.fn());
    const second = prepareImage(file(10), photo, live(), vi.fn());
    await settle();
    expect(FakeWorker.all).toHaveLength(1);
    FakeWorker.all[0].say({ failed: "picture" });
    await expect(first).rejects.toMatchObject({ retry: false });
    await settle();
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[1].say({ image: made() });
    await expect(second).resolves.toBeInstanceOf(Blob);
  });

  it("ends the worker of a cancelled picture, and starts none for one cancelled while it waited", async () => {
    const converting = new AbortController();
    const waiting = new AbortController();
    const first = prepareImage(file(10), photo, converting.signal, vi.fn());
    const second = prepareImage(file(10), photo, waiting.signal, vi.fn());
    const third = prepareImage(file(10), photo, live(), vi.fn());
    const answers = Promise.allSettled([first, second]);
    await settle();
    waiting.abort();
    converting.abort();
    expect(FakeWorker.all[0].terminate).toHaveBeenCalledOnce();
    expect((await answers).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    await settle();
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[1].say({ image: made() });
    await third;
  });

  it("gives up after two minutes and lets the next picture go", async () => {
    vi.useFakeTimers();
    const slow = prepareImage(file(10), photo, live(), vi.fn());
    const failure = expect(slow).rejects.toMatchObject({ retry: false, message: expect.stringContaining("JPEG") });
    await vi.advanceTimersByTimeAsync(119_000);
    expect(FakeWorker.all[0].terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await failure;
    expect(FakeWorker.all[0].terminate).toHaveBeenCalledOnce();
  });

  it.each([
    ["the converter did not load", (worker: FakeWorker) => worker.say({ failed: "decoder" }), true],
    ["the worker did not load", (worker: FakeWorker) => worker.onerror?.({}), true],
    ["the picture is damaged", (worker: FakeWorker) => worker.say({ failed: "picture" }), false],
  ])("says whether trying again can help when %s", async (_, fail, retry) => {
    FakeWorker.answer = fail;
    await expect(prepareImage(file(10), photo, live(), vi.fn())).rejects.toMatchObject({ retry });
    expect(FakeWorker.all[0].terminate).toHaveBeenCalledOnce();
  });

  it("does without a thumbnail when drawing it fails, and in an old browser", async () => {
    FakeWorker.answer = worker => worker.say({ failed: "picture" });
    const original = file(10);
    expect(await prepareImage(original, jpeg, live(), vi.fn())).toBe(original);
    await settle();
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(await prepareImage(original, jpeg, live(), vi.fn())).toBe(original);
    await settle();
    expect(FakeWorker.all).toHaveLength(1);
  });
});
