import type { ImagePlace } from "@/lib/note-images";
import type { ImageFacts } from "./inspect-image";

/** Why an image was not added, in the words its card shows, and whether trying again can help. */
export class UploadFailure extends Error {
  /** `code`: the server's, when it gave one. `forAll`: every other picture would meet the same. */
  constructor(reason: string, readonly retry: boolean, readonly code?: string, readonly forAll = false) { super(reason); }
}
/** Of a picture that was stopped, and not refused itself. */
export const INTERRUPTED = "Editing was interrupted. Retry when you can edit again.";

/** `checking` has no card yet: a file nothing can be done with is named in one message instead. */
export type UploadState = "checking" | "waiting" | "preparing" | "uploading" | "processing" | "failed";
export type Upload = {
  readonly id: string;
  readonly name: string;
  readonly state: UploadState;
  /** Whole percent, while it is uploading. */
  readonly progress: number;
  /** A `blob:` address, which ends with the card. */
  readonly thumbnail?: string;
  readonly failure?: UploadFailure;
  /** Null once the text it stood in is gone. */
  readonly place: ImagePlace | null;
};

/** What the queue leaves to others, so that it knows neither the editor nor the network. */
export type UploadWork = {
  /** Null for a file nothing can be done with. */
  check: (file: File) => Promise<ImageFacts | null>;
  prepare: (file: File, facts: ImageFacts, signal: AbortSignal, onThumbnail: (thumbnail: Blob) => void) => Promise<Blob>;
  send: (image: Blob, signal: AbortSignal, onProgress: (sent: number) => void) => Promise<string>;
  /** Settles when an insertion would not break up what is being composed. */
  quiet: () => Promise<void>;
  refuse: (files: File[]) => void;
};

/** A picture keeps what it has reached, so that another try goes on from there. */
type Entry = { upload: Upload; file: File; controller: AbortController; facts?: ImageFacts; ready?: Blob; stored?: string };

const unexplained = () => new UploadFailure("Could not upload the image. Please try again.", true);
const placeGone = ({ replaces }: ImagePlace) => replaces
  ? new UploadFailure("The image to replace was changed or removed. Nothing was replaced.", false)
  : new UploadFailure("The insertion point changed. Place the cursor and retry.", true);
/** File names can contain Markdown, including links and wikilinks. */
const altOf = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").trim().slice(0, 100) || "Image";

let sequence = 0;

/**
 * The pictures on their way into one note. Prepared one at a time and sent one at a time, each succeeds or fails by
 * itself. Those that failed stay until the writer retries or removes them (image upload design).
 */
export function createUploadQueue(work: UploadWork) {
  let entries: Entry[] = [];
  let snapshot: readonly Upload[] = [];
  let preparing = false;
  let sending = false;
  let finished = () => {};
  let added = 0;
  const flight: { current: Promise<void> | null } = { current: null };
  const listeners = new Set<() => void>();

  const onItsWay = ({ upload }: Entry) => upload.state !== "failed";
  const find = (id: string) => entries.find(({ upload }) => upload.id === id);

  function changed() {
    snapshot = entries.map(({ upload }) => upload);
    if (entries.some(onItsWay)) {
      if (!flight.current) {
        added = 0;
        flight.current = new Promise(resolve => { finished = resolve; });
      }
    } else if (flight.current) {
      flight.current = null;
      finished();
    }
    for (const listener of [...listeners]) listener();
  }

  function update(entry: Entry, change: Partial<Upload>) {
    entry.upload = { ...entry.upload, ...change };
    if (entries.includes(entry)) changed();
  }

  function hold(entry: Entry, place: ImagePlace | null) {
    if (place) place.onLost = () => { if (entry.upload.place === place) lose(entry); };
    return place;
  }

  /** Ends whatever is still running for them, and gives back what they held. */
  function drop(gone: Entry[]) {
    if (!gone.length) return;
    entries = entries.filter(entry => !gone.includes(entry));
    for (const { controller, upload } of gone) {
      controller.abort();
      upload.place?.release();
      if (upload.thumbnail) URL.revokeObjectURL(upload.thumbnail);
    }
    changed();
  }

  function fail(entry: Entry, error: unknown) {
    update(entry, { state: "failed", failure: error instanceof UploadFailure ? error : unexplained() });
  }

  /** Ends a picture on its way to a place that is gone. One that had failed keeps its reason, while another try can help. */
  function lose(entry: Entry, failure?: UploadFailure) {
    const { place } = entry.upload;
    if (!place || !entries.includes(entry)) return;
    entry.upload = { ...entry.upload, place: null };
    if (!onItsWay(entry) && !place.replaces) return changed();
    entry.controller.abort();
    fail(entry, failure ?? placeGone(place));
  }

  /** Each can be tried again where it stands. */
  function stop(stopped: Entry[], reason: string) {
    for (const entry of stopped) {
      entry.controller.abort();
      fail(entry, new UploadFailure(reason, true));
    }
  }

  async function check(batch: Entry[], unplaced: string) {
    const refused: Entry[] = [];
    for (const entry of batch) {
      const { signal } = entry.controller;
      try {
        const facts = await work.check(entry.file);
        if (signal.aborted) continue;
        entry.facts = facts ?? undefined;
        if (!facts) refused.push(entry);
        else if (!entry.upload.place) fail(entry, new UploadFailure(unplaced, true));
        else update(entry, { state: "waiting" });
      } catch (error) {
        if (!signal.aborted) fail(entry, error);
      }
      go();
    }
    drop(refused);
    if (refused.length) work.refuse(refused.map(({ file }) => file));
  }

  async function prepareNext() {
    const entry = entries.find(({ upload, ready }) => upload.state === "waiting" && !ready);
    if (!entry || preparing) return;
    preparing = true;
    const { signal } = entry.controller;
    update(entry, { state: "preparing" });
    try {
      entry.ready = await work.prepare(entry.file, entry.facts!, signal, thumbnail => {
        if (entries.includes(entry) && !entry.upload.thumbnail) update(entry, { thumbnail: URL.createObjectURL(thumbnail) });
      });
      if (!signal.aborted) update(entry, { state: "waiting" });
    } catch (error) {
      if (!signal.aborted) fail(entry, error);
    }
    preparing = false;
    go();
  }

  async function sendNext(): Promise<void> {
    const entry = entries.find(({ upload, ready }) => upload.state === "waiting" && ready);
    if (!entry || sending) return;
    const { place } = entry.upload;
    if (place?.gone?.()) {
      place.release();
      lose(entry);
      return sendNext();
    }
    sending = true;
    const { signal } = entry.controller;
    update(entry, { state: "uploading", progress: 0 });
    try {
      entry.stored = await work.send(entry.ready!, signal, sent => {
        if (signal.aborted) return;
        const progress = Math.floor(sent * 100);
        if (sent >= 1) update(entry, { state: "processing" });
        else if (progress !== entry.upload.progress) update(entry, { progress });
      });
      if (!signal.aborted) void insert(entry);
    } catch (error) {
      if (!signal.aborted) {
        fail(entry, error);
        // Those that are stored already can still go in.
        if (error instanceof UploadFailure && error.forAll) stop(entries.filter(other => onItsWay(other) && !other.stored), INTERRUPTED);
      }
    }
    sending = false;
    go();
  }

  async function insert(entry: Entry) {
    const { signal } = entry.controller;
    update(entry, { state: "processing" });
    try {
      await work.quiet();
      if (signal.aborted) return;
      const place = entry.upload.place!;
      if (place.insert({ url: entry.stored!, alt: altOf(entry.file.name) })) {
        added++;
        drop([entry]);
      } else {
        place.release();
        lose(entry);
      }
    } catch (error) {
      if (!signal.aborted) fail(entry, error);
    }
  }

  function go() {
    void prepareNext();
    void sendNext();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    /** Whether any picture is on its way. Failed cards hold nothing back. */
    busy: () => flight.current !== null,
    /** Settles when no picture is on its way, and is null then. */
    flight,
    /** How many went into the text since the first of those on their way was chosen. */
    added: () => added,
    /** `places`: one for each file, or the reason there are none. */
    add(files: readonly File[], places: readonly ImagePlace[] | string) {
      const batch = files.map((file, index) => {
        const entry: Entry = { file, controller: new AbortController(), upload: { id: String(++sequence), name: file.name || "Image", state: "checking", progress: 0, place: null } };
        if (typeof places !== "string") entry.upload = { ...entry.upload, place: hold(entry, places[index]) };
        return entry;
      });
      entries = [...entries, ...batch];
      changed();
      void check(batch, typeof places === "string" ? places : "");
    },
    /** Goes on from what it had reached. `claim` is asked for a place if it has none any more. */
    retry(id: string, claim: () => readonly ImagePlace[] | string) {
      const entry = find(id);
      if (!entry || onItsWay(entry)) return;
      if (!entry.upload.place) {
        const places = claim();
        if (typeof places === "string") return fail(entry, new UploadFailure(places, true));
        entry.upload = { ...entry.upload, place: hold(entry, places[0]) };
      }
      entry.controller = new AbortController();
      update(entry, { state: entry.facts ? "waiting" : "checking", failure: undefined });
      if (!entry.facts) void check([entry], "");
      else if (entry.stored) void insert(entry);
      else go();
    },
    /** Ends one on its way, and takes away the card of one that failed. */
    cancel(id: string) {
      const entry = find(id);
      if (entry) drop([entry]);
    },
    cancelAll: () => drop(entries.filter(onItsWay)),
    /** Nothing goes on for now. What failed can be tried again where it stands. */
    interrupt: (reason: string) => stop(entries.filter(onItsWay), reason),
    /** The text was replaced as a whole. */
    loseAll(reason: string) {
      for (const entry of [...entries]) {
        const { place } = entry.upload;
        place?.release();
        lose(entry, place?.replaces ? undefined : new UploadFailure(reason, true));
      }
    },
    /** The same text is shown another way now. `to` finds a place in it again, which is no use to a picture that replaces another. */
    carry(to: (place: ImagePlace) => ImagePlace | null) {
      for (const entry of [...entries]) {
        const { place } = entry.upload;
        if (!place) continue;
        const next = place.replaces ? null : to(place);
        place.release();
        if (next) update(entry, { place: hold(entry, next) });
        else lose(entry, place.replaces ? new UploadFailure("Nothing was replaced. Select the image and choose Replace image again.", false) : undefined);
      }
    },
    clear() {
      const onTheirWay = entries.filter(onItsWay).length;
      const left = { failed: entries.length - onTheirWay, onTheirWay };
      drop(entries);
      return left;
    },
  };
}
export type UploadQueue = ReturnType<typeof createUploadQueue>;
