import { beforeEach, describe, expect, it, vi } from "vitest";
import { UploadFailure, createUploadQueue, type UploadWork } from "@/components/knowledge/image-upload/upload-queue";
import type { ImageFacts } from "@/components/knowledge/image-upload/inspect-image";
import type { ImagePlace, NoteImage } from "@/lib/note-images";

const facts: ImageFacts = { type: "image/jpeg", width: 10, height: 10, animated: false };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
type Step<T> = { name: string; signal: AbortSignal; done: (value: T) => void; fail: (error: unknown) => void };

/** Everything the queue hands on waits here until a test answers it. */
function bench(checks: (name: string) => ImageFacts | null = () => facts) {
  const text: string[] = [];
  const preparing: (Step<Blob> & { thumbnail: (blob: Blob) => void })[] = [];
  const sending: (Step<string> & { progress: (sent: number) => void })[] = [];
  const refused: string[][] = [];
  let quiet = Promise.resolve();
  const step = <T,>(name: string, signal: AbortSignal, into: Step<T>[], more: object) => new Promise<T>((done, fail) => {
    signal.addEventListener("abort", () => fail(signal.reason));
    into.push({ name, signal, done, fail, ...more } as Step<T>);
  });
  const work: UploadWork = {
    check: vi.fn(async given => checks(given.name)),
    prepare: vi.fn((given, _, signal, thumbnail) => step<Blob>(given.name, signal, preparing, { thumbnail })),
    send: vi.fn(async (blob, signal, progress) => step<string>(await blob.text(), signal, sending, { progress })),
    quiet: () => quiet,
    refuse: files => refused.push(files.map(({ name }) => name)),
  };
  const queue = createUploadQueue(work);
  const place = (name: string, accepts = true): ImagePlace => ({
    insert: vi.fn((image: NoteImage) => { if (accepts) text.push(`${image.alt}=${image.url}`); return accepts; }),
    release: vi.fn(),
  });
  return {
    queue, work, text, preparing, sending, refused, place,
    hold: () => { let release!: () => void; quiet = new Promise(resolve => { release = resolve; }); return release; },
    add: (names: string[], places = names.map(name => place(name))) => {
      queue.add(names.map(file), places);
      return places;
    },
    retry: (name: string, claim: () => ImagePlace[] | string = () => "Place the cursor.") =>
      queue.retry(queue.getSnapshot().find(upload => upload.name === name)!.id, claim),
    /** As the writer sees it: name, state, and the reason of a failure. */
    cards: () => queue.getSnapshot().map(({ name, state, progress, failure }) => [name, state === "uploading" ? `${progress}%` : state, ...(failure ? [failure.message] : [])].join(" ")),
    id: (name: string) => queue.getSnapshot().find(upload => upload.name === name)!.id,
    prepared: async (name: string) => { preparing.find(step => step.name === name && !step.signal.aborted)!.done(new Blob([name])); await settle(); },
    sent: async (name: string) => { sending.filter(step => step.name === name).at(-1)!.done("/" + name); await settle(); },
  };
}
beforeEach(() => { vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: vi.fn(() => "blob:made"), revokeObjectURL: vi.fn() })); });

describe("one picture after another", () => {
  it("prepares one at a time and sends one at a time, and each goes in by itself", async () => {
    const { add, cards, prepared, preparing, sending, sent, text, queue } = bench();
    add(["a.jpg", "b.jpg", "c.jpg"]);
    expect(queue.getSnapshot().every(({ state }) => state === "checking")).toBe(true);
    await settle();
    expect(cards()).toEqual(["a.jpg preparing", "b.jpg waiting", "c.jpg waiting"]);
    await prepared("a.jpg");
    expect(cards()).toEqual(["a.jpg 0%", "b.jpg preparing", "c.jpg waiting"]);
    await prepared("b.jpg");
    await prepared("c.jpg");
    expect(cards()).toEqual(["a.jpg 0%", "b.jpg waiting", "c.jpg waiting"]);
    expect([preparing.length, sending.length]).toEqual([3, 1]);
    sending[0].progress(0.456);
    expect(cards()[0]).toBe("a.jpg 45%");
    sending[0].progress(1);
    expect(cards()[0]).toBe("a.jpg processing");
    await sent("a.jpg");
    expect(text).toEqual(["a=/a.jpg"]);
    expect(cards()).toEqual(["b.jpg 0%", "c.jpg waiting"]);
    await sent("b.jpg");
    await sent("c.jpg");
    expect(text).toEqual(["a=/a.jpg", "b=/b.jpg", "c=/c.jpg"]);
    expect(queue.getSnapshot()).toEqual([]);
  });

  it("tells its readers of a percentage once, and keeps the snapshot while nothing changes", async () => {
    const { add, prepared, queue, sending } = bench();
    add(["a.jpg"]);
    await settle();
    await prepared("a.jpg");
    const listener = vi.fn();
    const unsubscribe = queue.subscribe(listener);
    const before = queue.getSnapshot();
    sending[0].progress(0.001);
    expect([listener.mock.calls.length, queue.getSnapshot() === before]).toEqual([0, true]);
    sending[0].progress(0.501);
    sending[0].progress(0.504);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    sending[0].progress(0.9);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("takes more pictures while others are on their way", async () => {
    const { add, cards, prepared, sent, text } = bench();
    add(["a.jpg"]);
    await settle();
    await prepared("a.jpg");
    add(["b.jpg"]);
    await settle();
    expect(cards()).toEqual(["a.jpg 0%", "b.jpg preparing"]);
    await prepared("b.jpg");
    await sent("a.jpg");
    await sent("b.jpg");
    expect(text).toEqual(["a=/a.jpg", "b=/b.jpg"]);
  });

  it("names a picture after its file, without what Markdown would read as its own", async () => {
    const { add, prepared, sent, text } = bench();
    for (const name of ["unsafe](https://elsewhere.invalid).png", "圖片 1.jpg", ".png"]) {
      add([name]);
      await settle();
      await prepared(name);
      await sent(name);
    }
    expect(text.map(line => line.split("=")[0])).toEqual(["unsafe https elsewhere.invalid", "圖片 1", "Image"]);
  });

  it("waits with the insertion until nothing is being composed, and sends the next one meanwhile", async () => {
    const { add, cards, hold, prepared, sent, text } = bench();
    const release = hold();
    add(["a.jpg", "b.jpg"]);
    await settle();
    await prepared("a.jpg");
    await prepared("b.jpg");
    await sent("a.jpg");
    expect(text).toEqual([]);
    expect(cards()).toEqual(["a.jpg processing", "b.jpg 0%"]);
    release();
    await settle();
    expect(text).toEqual(["a=/a.jpg"]);
  });
});

describe("files nothing can be done with", () => {
  it("are named together and leave no card, while the others carry on", async () => {
    const { add, cards, refused } = bench(name => name.endsWith(".gif") ? null : facts);
    const places = add(["a.gif", "b.jpg", "c.gif"]);
    await settle();
    expect(refused).toEqual([["a.gif", "c.gif"]]);
    expect(cards()).toEqual(["b.jpg preparing"]);
    expect(places.map(({ release }) => vi.mocked(release).mock.calls.length)).toEqual([1, 0, 1]);
  });
});

describe("a failure", () => {
  async function failing(failure: unknown) {
    const all = bench();
    const places = all.add(["a.jpg", "b.jpg"]);
    await settle();
    await all.prepared("a.jpg");
    await all.prepared("b.jpg");
    all.sending[0].fail(failure);
    await settle();
    return { ...all, places };
  }

  it("stops nothing else and keeps its place and its card", async () => {
    const { cards, places, sent, text } = await failing(new UploadFailure("No connection.", true));
    expect(cards()).toEqual(["a.jpg failed No connection.", "b.jpg 0%"]);
    await sent("b.jpg");
    expect(text).toEqual(["b=/b.jpg"]);
    expect(places[0].release).not.toHaveBeenCalled();
  });

  it("is retried by itself, with the picture that was prepared and at its own place", async () => {
    const { cards, places, retry, sent, text, work } = await failing(new UploadFailure("No connection.", true));
    await sent("b.jpg");
    const claim = vi.fn(() => "Not asked.");
    retry("a.jpg", claim);
    expect(claim).not.toHaveBeenCalled();
    expect(cards()).toEqual(["a.jpg 0%"]);
    await settle();
    await sent("a.jpg");
    expect(places[0].insert).toHaveBeenCalledOnce();
    expect(text).toEqual(["b=/b.jpg", "a=/a.jpg"]);
    expect([vi.mocked(work.check).mock.calls.length, vi.mocked(work.prepare).mock.calls.length, vi.mocked(work.send).mock.calls.length]).toEqual([2, 2, 3]);
  });

  it("without an explanation can be tried again", async () => {
    const { queue } = await failing(new TypeError("Failed to fetch dynamically imported module"));
    expect(queue.getSnapshot()[0].failure).toMatchObject({ retry: true, message: "Could not upload the image. Please try again." });
  });

  it("before the file was recognised starts over when it is retried", async () => {
    const all = bench();
    vi.mocked(all.work.check).mockRejectedValueOnce(new Error("ChunkLoadError"));
    all.add(["a.jpg"]);
    await settle();
    expect(all.cards()).toEqual(["a.jpg failed Could not upload the image. Please try again."]);
    all.retry("a.jpg");
    await settle();
    expect(all.cards()).toEqual(["a.jpg preparing"]);
  });

  it("is not retried while it is on its way, and does nothing for a card that is gone", async () => {
    const { add, queue, retry, work } = bench();
    add(["a.jpg"]);
    await settle();
    retry("a.jpg");
    queue.retry("gone", () => "Not asked.");
    queue.cancel("gone");
    await settle();
    expect(work.prepare).toHaveBeenCalledOnce();
  });
});

describe("a place", () => {
  it("that was never there makes a card that can be tried again at another one", async () => {
    const { queue, cards, place, prepared, retry, sent, text, work } = bench();
    queue.add([file("a.jpg")], "Drop inside the text.");
    await settle();
    expect(cards()).toEqual(["a.jpg failed Drop inside the text."]);
    expect([queue.getSnapshot()[0].failure!.retry, queue.getSnapshot()[0].place]).toEqual([true, null]);
    retry("a.jpg");
    expect(cards()).toEqual(["a.jpg failed Place the cursor."]);
    expect(queue.flight.current).toBeNull();
    expect(work.prepare).not.toHaveBeenCalled();
    retry("a.jpg", () => [place("a.jpg")]);
    await settle();
    await prepared("a.jpg");
    await sent("a.jpg");
    expect(text).toEqual(["a=/a.jpg"]);
  });

  it("that is gone stops its request at once, and the next try needs another place", async () => {
    const { add, cards, place, prepared, queue, retry, sending, sent, text, work } = bench();
    const [first] = add(["a.jpg", "b.jpg"]);
    await settle();
    await prepared("a.jpg");
    first.onLost!();
    expect(sending[0].signal.aborted).toBe(true);
    expect(cards()).toEqual(["a.jpg failed The insertion point changed. Place the cursor and retry.", "b.jpg preparing"]);
    expect(queue.getSnapshot()[0].place).toBeNull();
    await prepared("b.jpg");
    await sent("b.jpg");
    retry("a.jpg", () => [place("a.jpg")]);
    await settle();
    await sent("a.jpg");
    expect(text).toEqual(["b=/b.jpg", "a=/a.jpg"]);
    expect(work.prepare).toHaveBeenCalledTimes(2);
  });

  it("that refuses the stored image needs no second upload", async () => {
    const { add, cards, place, prepared, retry, sent, text, work } = bench();
    add(["a.jpg"], [place("a.jpg", false)]);
    await settle();
    await prepared("a.jpg");
    await sent("a.jpg");
    expect(cards()).toEqual(["a.jpg failed The insertion point changed. Place the cursor and retry."]);
    retry("a.jpg", () => [place("a.jpg")]);
    await settle();
    expect(text).toEqual(["a=/a.jpg"]);
    expect(work.send).toHaveBeenCalledOnce();
  });

  it("of a card that had failed can go without changing what the card says", async () => {
    const { add, cards, prepared, queue, sending } = bench();
    const [place] = add(["a.jpg"]);
    await settle();
    await prepared("a.jpg");
    sending[0].fail(new UploadFailure("This page is locked.", false));
    await settle();
    place.onLost!();
    expect(cards()).toEqual(["a.jpg failed This page is locked."]);
    expect(queue.getSnapshot()[0].place).toBeNull();
  });

  it("that replaces an image is no use once that image is gone", async () => {
    const { add, place, prepared, queue, sent } = bench();
    add(["a.jpg"], [{ ...place("a.jpg", false), replaces: true }]);
    await settle();
    await prepared("a.jpg");
    await sent("a.jpg");
    expect(queue.getSnapshot()[0].failure).toMatchObject({ retry: false, message: expect.stringContaining("changed") });
  });

  it("that replaces an image offers no retry once that image is gone, whatever had failed before", async () => {
    const { add, place, prepared, queue, sending } = bench();
    const [only] = add(["a.jpg"], [{ ...place("a.jpg"), replaces: true }]);
    await settle();
    await prepared("a.jpg");
    sending[0].fail(new UploadFailure("No connection.", true));
    await settle();
    expect(queue.getSnapshot()[0].failure!.retry).toBe(true);
    only.onLost!();
    expect(queue.getSnapshot()[0].failure).toMatchObject({ retry: false, message: expect.stringContaining("changed") });
  });
});

describe("another view of the same text", () => {
  async function failed(...places: ImagePlace[]) {
    const all = bench();
    all.add(places.map((_, index) => index + ".jpg"), places);
    await settle();
    for (const index of places.keys()) await all.prepared(index + ".jpg");
    for (const index of places.keys()) {
      all.sending[index].fail(new UploadFailure("No connection.", true));
      await settle();
    }
    return all;
  }

  it("has the cards at their places there, and without one where it has none", async () => {
    const { place } = bench();
    const here = [place("0"), place("1")];
    const { cards, queue, retry, sent, text } = await failed(...here);
    const there = { ...here[0], insert: vi.fn(image => text.push("there " + image.url) > 0), release: vi.fn() };
    queue.carry(from => from === here[0] ? there : null);
    expect(here.map(({ release }) => vi.mocked(release).mock.calls.length)).toEqual([1, 1]);
    expect(queue.getSnapshot().map(upload => upload.place)).toEqual([there, null]);
    expect(cards()).toEqual(["0.jpg failed No connection.", "1.jpg failed No connection."]);
    // The old view tells nobody any more, and the new one does.
    here[0].onLost!();
    expect(queue.getSnapshot()[0].place).toBe(there);
    retry("0.jpg");
    await settle();
    await sent("0.jpg");
    expect(text).toEqual(["there /0.jpg"]);
  });

  it("has no image to replace, so a card for that can only be removed", async () => {
    const { place } = bench();
    const { cards, queue } = await failed({ ...place("0"), replaces: true });
    queue.carry(() => null);
    expect(cards()).toEqual(["0.jpg failed Nothing was replaced. Select the image and choose Replace image again."]);
    expect(queue.getSnapshot()[0].failure!.retry).toBe(false);
  });
});

describe("cancelling", () => {
  it("one ends it at each stage and lets the others carry on", async () => {
    const { add, cards, id, prepared, preparing, queue, sending, sent, text } = bench();
    const places = add(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
    await settle();
    await prepared("a.jpg");
    queue.cancel(id("b.jpg"));
    expect(preparing[1].signal.aborted).toBe(true);
    await settle();
    expect(cards()).toEqual(["a.jpg 0%", "c.jpg preparing", "d.jpg waiting"]);
    queue.cancel(id("a.jpg"));
    queue.cancel(id("d.jpg"));
    expect(sending[0].signal.aborted).toBe(true);
    await prepared("c.jpg");
    await sent("c.jpg");
    expect(text).toEqual(["c=/c.jpg"]);
    expect(places.map(({ release }) => vi.mocked(release).mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(queue.getSnapshot()).toEqual([]);
  });

  it("all ends those on their way, and leaves the failed cards", async () => {
    const { add, cards, prepared, queue, sending } = bench();
    add(["a.jpg", "b.jpg", "c.jpg"]);
    await settle();
    await prepared("a.jpg");
    sending[0].fail(new UploadFailure("No connection.", true));
    await settle();
    queue.cancelAll();
    await settle();
    expect(cards()).toEqual(["a.jpg failed No connection."]);
    expect(queue.flight.current).toBeNull();
  });

  it("one while its file is being recognised leaves nothing behind", async () => {
    const { add, id, queue, refused } = bench(() => null);
    const [place] = add(["a.gif"]);
    queue.cancel(id("a.gif"));
    await settle();
    expect(refused).toEqual([]);
    expect(place.release).toHaveBeenCalledOnce();
  });
});

describe("thumbnails", () => {
  it("are shown when they arrive and given back with the card", async () => {
    const { add, prepared, preparing, queue, sent } = bench();
    add(["a.jpg"]);
    await settle();
    preparing[0].thumbnail(new Blob());
    expect(queue.getSnapshot()[0].thumbnail).toBe("blob:made");
    await prepared("a.jpg");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await sent("a.jpg");
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:made");
    // One that arrives after its card has gone is not made into an address at all.
    preparing[0].thumbnail(new Blob());
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });
});

describe("what saving waits for", () => {
  it("is one promise until nothing is on its way, whatever failed meanwhile", async () => {
    const { add, prepared, queue, retry, sending, sent, text } = bench();
    expect(queue.flight.current).toBeNull();
    add(["a.jpg", "b.jpg"]);
    const flight = queue.flight.current!;
    const done = vi.fn(() => expect([queue.flight.current, text]).toEqual([null, ["b=/b.jpg"]]));
    void flight.then(done);
    await settle();
    await prepared("a.jpg");
    await prepared("b.jpg");
    sending[0].fail(new UploadFailure("No connection.", true));
    await settle();
    expect([queue.flight.current === flight, queue.busy(), done.mock.calls.length]).toEqual([true, true, 0]);
    await sent("b.jpg");
    expect(done).toHaveBeenCalledOnce();
    expect([queue.busy(), queue.added()]).toEqual([false, 1]);
    retry("a.jpg");
    expect(queue.flight.current).not.toBeNull();
    expect(queue.added()).toBe(0);
    queue.cancelAll();
    expect(queue.flight.current).toBeNull();
  });
});

describe("an interruption", () => {
  it("fails what is on its way, keeps the places, and can be tried again", async () => {
    const { add, cards, prepared, queue, sending } = bench();
    const places = add(["a.jpg", "b.jpg"]);
    await settle();
    await prepared("a.jpg");
    queue.interrupt("Editing was interrupted.");
    await settle();
    expect(cards()).toEqual(["a.jpg failed Editing was interrupted.", "b.jpg failed Editing was interrupted."]);
    expect(sending[0].signal.aborted).toBe(true);
    expect(queue.getSnapshot().map(({ place }) => place)).toEqual(places);
    expect(queue.flight.current).toBeNull();
  });

  it("by another version of the text takes every place away", async () => {
    const { add, cards, prepared, queue, sending } = bench();
    const places = add(["a.jpg", "b.jpg"]);
    await settle();
    await prepared("a.jpg");
    sending[0].fail(new UploadFailure("No connection.", true));
    await settle();
    queue.loseAll("The document changed during upload.");
    expect(cards()).toEqual(["a.jpg failed No connection.", "b.jpg failed The document changed during upload."]);
    expect(queue.getSnapshot().map(({ place }) => place)).toEqual([null, null]);
    expect(places.map(({ release }) => vi.mocked(release).mock.calls.length)).toEqual([1, 1]);
  });

  it("that ends the page clears everything and says what was not added", async () => {
    const { add, prepared, queue, sending } = bench();
    const places = add(["a.jpg", "b.jpg", "c.jpg"]);
    await settle();
    await prepared("a.jpg");
    sending[0].fail(new UploadFailure("No connection.", true));
    await settle();
    expect(queue.clear()).toEqual({ failed: 1, onTheirWay: 2 });
    expect(queue.getSnapshot()).toEqual([]);
    expect(places.every(({ release }) => vi.mocked(release).mock.calls.length === 1)).toBe(true);
    expect(queue.clear()).toEqual({ failed: 0, onTheirWay: 0 });
  });
});
