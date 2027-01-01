import { vi } from "vitest";
import { createUploadQueue, type UploadWork } from "@/components/knowledge/image-upload/upload-queue";
import type { ImageFacts } from "@/components/knowledge/image-upload/inspect-image";
import type { ImagePlace, NoteImage } from "@/lib/note-images";

export const facts: ImageFacts = { type: "image/jpeg", width: 10, height: 10, animated: false };
export const settle = () => new Promise(resolve => setTimeout(resolve, 0));
export const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
type Step<T> = { name: string; signal: AbortSignal; done: (value: T) => void; fail: (error: unknown) => void };

/** An upload queue for which everything it hands on waits until a test answers it. */
export function bench(checks: (name: string) => ImageFacts | null = () => facts) {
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
