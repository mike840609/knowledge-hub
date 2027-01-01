import { Image as ImageIcon } from "lucide-react";
import { useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { SignInAgain } from "@/components/workspaces/governance-error";
import type { Upload, UploadQueue } from "./upload-queue";

const images = (count: number) => count === 1 ? "1 image" : count + " images";

function doing({ state, progress }: Upload) {
  if (state === "uploading") return `Uploading ${progress}%`;
  return state === "waiting" ? "Waiting" : state === "preparing" ? "Preparing…" : "Processing…";
}

/**
 * The cards of the pictures on their way into a note, and of those that failed. Each stands in the text where its picture
 * will go, and in a list above it where the text has no such place (image upload design, "The card").
 */
export function UploadCards({ queue, canRetry, onRetry, onLeave, children }: {
  queue: UploadQueue;
  /** Nothing can be tried again while the text takes no edits. */
  canRetry: boolean;
  onRetry: (id: string) => void;
  /** Gives the focus back to the text. */
  onLeave: () => void;
  /** What else there is to say about the pictures, above the list. */
  children?: ReactNode;
}) {
  const chosen = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  const uploads = chosen.filter(({ state }) => state !== "checking");
  const onTheirWay = uploads.filter(({ state }) => state !== "failed");
  const listed = uploads.filter(({ place }) => !place?.element);
  const said = useRef("");
  // Files are read one after another. Said once the last of a selection was, so that it is one sentence.
  if (uploads.length === chosen.length) {
    said.current = onTheirWay.length ? `Uploading ${images(queue.added() + onTheirWay.length)}.` : queue.added() ? `${images(queue.added())} added.` : "";
  }

  /** A button that has done its work goes. Only a keyboard had the focus on it. */
  const press = (action: () => void) => (event: MouseEvent<HTMLElement>) => {
    const focused = event.currentTarget === document.activeElement;
    action();
    if (focused) onLeave();
  };

  const card = (upload: Upload) => <>
    <UploadCard upload={upload} onLeave={onLeave}>
      {upload.failure?.retry && (
        <Button type="button" variant="secondary" disabled={!canRetry} aria-label={"Retry " + upload.name} onClick={press(() => onRetry(upload.id))}>Retry</Button>
      )}
      <Button type="button" variant="ghost" aria-label={upload.failure ? "Remove " + upload.name : onTheirWay.length > 1 ? "Cancel " + upload.name : "Cancel upload"}
        onClick={press(() => queue.cancel(upload.id))}>{upload.failure ? "Remove" : "Cancel"}</Button>
    </UploadCard>
    {/* Under the last one: nearest to the caret, which waits behind the cards, and the last to go. */}
    {onTheirWay.length > 1 && upload === onTheirWay.at(-1) && (
      <span className="mb-2 flex max-w-panel items-center justify-end gap-2 whitespace-normal text-body-sm font-normal text-kh-text-muted" onMouseDown={event => event.preventDefault()}>
        {images(onTheirWay.length)} on their way
        <Button type="button" variant="ghost" onClick={press(queue.cancelAll)}>Cancel uploads</Button>
      </span>
    )}
  </>;

  return <>
    <p aria-live="polite" className="sr-only">{said.current}</p>
    {(children || listed.length > 0) && <div className="kh-upload-list">
      {children}
      {listed.length > 0 && <ul aria-label="Image uploads">{listed.map(upload => <li key={upload.id}>{card(upload)}</li>)}</ul>}
    </div>}
    {uploads.map(upload => upload.place?.element && createPortal(card(upload), upload.place.element, upload.id))}
  </>;
}

function UploadCard({ upload, onLeave, children }: { upload: Upload; onLeave: () => void; children: ReactNode }) {
  const { failure, name, state, progress, thumbnail } = upload;
  const root = useRef<HTMLSpanElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  // A card in the list can be done while one of its buttons has the focus. The editor sees to those in the text.
  useLayoutEffect(() => {
    const element = root.current!;
    return () => { if (element.contains(document.activeElement)) leave.current(); };
  }, []);
  return (
    <span ref={root} role="group" aria-label={name}
      className="my-2 flex max-w-panel select-none flex-wrap items-center gap-x-3 gap-y-2 whitespace-normal rounded-md border border-kh-border bg-kh-bg-subtle p-2 text-body-sm font-normal text-kh-text"
      // The caret, and the keyboard of a phone, stay with the text.
      onMouseDown={event => event.preventDefault()}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onLeave();
      }}>
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-sm bg-kh-bg-hover bg-cover bg-center text-kh-text-muted"
        style={thumbnail ? { backgroundImage: `url("${thumbnail}")` } : undefined}>
        {!thumbnail && <ImageIcon className="size-5" />}
      </span>
      {/* A reason needs the room more than the buttons, which then go under it on a phone. */}
      <span className={"min-w-0 flex-1 " + (failure ? "basis-48" : "basis-24")}>
        <span className="block truncate" title={name}>{name}</span>
        {failure
          ? <span role="alert" className="block text-kh-danger"><span className="sr-only">{name}: </span>{failure.code === "AUTH_REQUIRED" ? <SignInAgain /> : failure.message}</span>
          : <>
            <span className="block text-caption tabular-nums text-kh-text-muted">{doing(upload)}</span>
            {/* Without a value it says that something is going on, and not how far it is. */}
            <progress aria-label={"Upload of " + name} max={100} value={state === "uploading" ? progress : state === "waiting" ? 0 : undefined} className="kh-upload-progress" />
          </>}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">{children}</span>
    </span>
  );
}
