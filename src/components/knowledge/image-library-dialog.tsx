"use client";

import { Dialog } from "@base-ui-components/react/dialog";
import { Images } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { Button } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { imageAssetId, type InsertImages } from "@/lib/note-images";
import { focusTile, ImageTiles, type OwnImageView } from "./image-tiles";

/** What the server copies at once (`ImageLibraryService.reuse`). */
const MOST_AT_ONCE = 50;

/** The person's earlier uploads, to choose from and insert in the order chosen. Mount it anew for each opening. */
export function ImageLibraryDialog({ open, onClose, workspaceId, target, insert, returnTo }: {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  /** The document or folder the images are for, as the upload route takes it. */
  target: string;
  insert: InsertImages;
  /** The text the images go into. The focus goes back to it with them. */
  returnTo: HTMLElement | null;
}) {
  const endpoint = `/api/workspaces/${workspaceId}/images`;
  const popup = useRef<HTMLDivElement>(null);
  const tiles = useRef<HTMLUListElement>(null);
  const requests = useRef<AbortController | null>(null);
  const inserted = useRef(false);
  const [images, setImages] = useState<OwnImageView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState<"list" | "insert" | null>("list");
  const [problem, setProblem] = useState("");
  /** The image to go on from, once it is drawn. */
  const [focusAt, setFocusAt] = useState<number>();

  const load = useCallback(async (after?: string, shown: readonly OwnImageView[] = []) => {
    const { signal } = requests.current!;
    setBusy("list");
    try {
      const response = await fetch(endpoint + (after ? `?after=${encodeURIComponent(after)}` : ""), { signal });
      const page = await response.json().catch(() => null) as { images: OwnImageView[]; next: string | null; error?: { code?: string } } | null;
      if (signal.aborted) return;
      if (!response.ok || !page) {
        requestWorkspaceAccessCheck(response.status, page?.error?.code);
        throw new Error("No list of images");
      }
      // An image uploaded since the last page moves the following ones along.
      const known = new Set(shown.map(({ id }) => id));
      setImages([...shown, ...page.images.filter(({ id }) => !known.has(id))]);
      setNext(page.next);
      setFocusAt(shown.length);
    } catch {
      if (!signal.aborted) setProblem(problem => problem || (after ? "Could not load more images. Please try again." : "Could not load your images."));
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    void load();
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (focusAt === undefined) return;
    // The dialog takes the focus itself in the frame after it opens, which a quick answer is ahead of.
    const frame = requestAnimationFrame(() => {
      setFocusAt(undefined);
      // Someone who has gone on to the footer stays there.
      const at = document.activeElement;
      if (at === popup.current || at === document.body || at?.matches("[data-load-more]")) focusTile(tiles.current, focusAt);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusAt]);

  function again() {
    setProblem("");
    setImages(null);
    setChosen([]);
    void load();
  }

  async function add() {
    const { signal } = requests.current!;
    setBusy("insert");
    setProblem("");
    try {
      const response = await fetch(`${endpoint}/reuse${target}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assetIds: chosen }), signal,
      });
      const data = await response.json().catch(() => null) as { urls?: string[]; error?: { code?: string } } | null;
      if (signal.aborted) return;
      if (!response.ok) {
        requestWorkspaceAccessCheck(response.status, data?.error?.code);
        // The server does not say what it was that it did not find.
        if (response.status === 404) {
          again();
          return setProblem("An image you chose, or this document, is no longer available. These are your images now.");
        }
        return setProblem([401, 403, 409].includes(response.status)
          ? "You cannot insert images here now. Check your access to this document."
          : "Could not insert the images. Please try again.");
      }
      const urls = data?.urls;
      if (urls?.length !== chosen.length || !urls.every(imageAssetId)) throw new Error("Invalid image addresses");
      const named = new Map(images?.map(({ id, description }) => [id, description]));
      inserted.current = insert(urls.map((url, index) => ({ url, alt: named.get(chosen[index])! })));
      onClose();
    } catch {
      if (!signal.aborted) setProblem("Could not insert the images. Please try again.");
    } finally {
      if (!signal.aborted) setBusy(current => current === "insert" ? null : current);
    }
  }

  function dismiss() {
    requests.current?.abort();
    insert([]);
    onClose();
  }

  const tooMany = chosen.length > MOST_AT_ONCE;
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) dismiss(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup ref={popup} initialFocus={popup} finalFocus={() => inserted.current ? returnTo ?? true : true}
          className={dialogPopupClasses("flex max-h-[92dvh] w-[min(56rem,96vw)] flex-col sm:max-h-[85dvh]")}>
          <Dialog.Title className="pr-6 text-title font-semibold text-kh-text">Image library</Dialog.Title>
          <Dialog.Description className="mt-1 text-body text-kh-text-muted">Images you uploaded earlier, newest first. They go in at the cursor, in the order you choose them.</Dialog.Description>
          <div className="-mx-2 mt-4 min-h-0 flex-1 overflow-y-auto px-2 py-1">
            {images?.length ? <ImageTiles workspaceId={workspaceId} images={images} chosen={chosen} list={tiles} disabled={busy === "insert"}
              onToggle={id => setChosen(ids => ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id])}
              mark={id => <><span className="sr-only">Number </span>{chosen.indexOf(id) + 1}</>} /> : null}
            {images?.length === 0 && <EmptyState icon={Images} title="No images yet" description="Images you insert in your notes are kept here, to use again." />}
            {!images && busy === "list" && <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
              {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-40" />)}
            </div>}
            {images && next && <div className="mt-4 flex justify-center">
              <Button type="button" variant="secondary" data-load-more="" aria-disabled={busy === "list"} onClick={() => {
                if (busy) return;
                setProblem("");
                void load(next, images);
              }}>{busy === "list" ? "Loading…" : "Load more"}</Button>
            </div>}
          </div>
          <p className="sr-only" aria-live="polite">{busy === "list" ? "Loading images" : images?.length ? `${images.length} images shown` : ""}</p>
          {problem && <p role="alert" className="mt-4 text-body-sm text-kh-danger">
            {problem} {!images && !busy && <Button type="button" variant="link" onClick={again}>Try again</Button>}
          </p>}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-body-sm text-kh-text-muted">{tooMany ? `Choose up to ${MOST_AT_ONCE} images at a time.` : chosen.length ? `${chosen.length} chosen` : ""}</p>
            <Dialog.Close render={<Button type="button" variant="ghost" />}>Cancel</Dialog.Close>
            <Button type="button" disabled={!chosen.length || tooMany || !!busy} onClick={() => void add()}>
              {busy === "insert" ? "Inserting…" : chosen.length > 1 ? `Insert ${chosen.length} images` : "Insert image"}
            </Button>
          </div>
          <DialogCloseButton />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
