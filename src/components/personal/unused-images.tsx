"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageTiles } from "@/components/knowledge/image-tiles";
import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { browserImageIds } from "@/lib/browser-image-ids";
import { formatSize, imageCount } from "@/lib/image-figures";

const MOST_AT_ONCE = 100;
type UnusedImage = { id: string; width: number; height: number; uploadedAt: string; bytes: number };
type Found = { images: UnusedImage[]; kept: number; more: boolean };
const sizeOf = (images: readonly { bytes: number }[]) => formatSize(images.reduce((sum, { bytes }) => sum + bytes, 0));

/**
 * Finding and deleting images nobody uses (image storage design §3). It looks for them only when asked, chooses none by
 * itself, and asks once more before it deletes. The server checks each image again while it deletes.
 */
export function UnusedImages({ workspaceId }: { workspaceId: string }) {
  const endpoint = `/api/workspaces/${workspaceId}/images/unused`;
  const router = useRouter();
  const toast = useToast();
  const summary = useRef<HTMLParagraphElement>(null);
  const search = useRef<HTMLButtonElement>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState<"find" | "delete" | null>(null);
  const [asked, setAsked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState("");
  /** The images the focus was among are gone. */
  const [goOn, setGoOn] = useState(false);
  const selected = found?.images.filter(({ id }) => chosen.includes(id)) ?? [];

  useEffect(() => {
    if (!goOn) return;
    setGoOn(false);
    (summary.current ?? search.current)?.focus();
  }, [goOn]);

  async function post(path: string, body: object) {
    const response = await fetch(endpoint + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) requestWorkspaceAccessCheck(response.status, data?.error?.code);
    return { response, data };
  }

  function reason(status: number, code: string) {
    return code === "IMAGE_CHECK_TIMEOUT" ? "The check took too long."
      : [401, 403, 404, 409].includes(status) ? "You cannot delete images here now."
      : "Something went wrong.";
  }

  async function find() {
    if (busy) return;
    setAsked(true);
    setBusy("find");
    setProblem("");
    setFound(null);
    setChosen([]);
    try {
      const { response, data } = await post("", { keep: browserImageIds() });
      if (response.ok) setFound(data as Found);
      else setProblem(`${reason(response.status, data.error.code)} Please try again later.`);
    } catch {
      setProblem("Could not look for unused images. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ids = selected.map(({ id }) => id);
    const deleted = new Set<string>();
    const done = new Set<string>();
    let bytes = 0;
    let failure = "";
    setBusy("delete");
    setProblem("");
    try {
      for (let at = 0; at < ids.length && !failure; at += MOST_AT_ONCE) {
        const assetIds = ids.slice(at, at + MOST_AT_ONCE);
        const { response, data } = await post("/delete", { assetIds, keep: browserImageIds() });
        if (!response.ok) failure = `${reason(response.status, data.error.code)} ${deleted.size ? "The others are still there." : "Nothing was deleted."}`;
        else {
          for (const id of assetIds) done.add(id);
          for (const id of (data as { deleted: string[] }).deleted) deleted.add(id);
          bytes += (data as { bytes: number }).bytes;
        }
      }
    } catch {
      // Without an answer the images may be gone or not, so they are not offered a second time.
      setProblem(`${deleted.size ? `Deleted ${imageCount(deleted.size)}. ` : ""}The connection failed, so it is not known whether ${deleted.size ? "the others" : "these images"} were deleted. Search again to see.`);
      setFound(null);
      setChosen([]);
      setBusy(null);
      setGoOn(true);
      router.refresh();
      return;
    }
    // What the server did not delete is in use again, so it leaves the list as well.
    setFound(current => current && { ...current, images: current.images.filter(({ id }) => !done.has(id)) });
    setChosen(current => current.filter(id => !done.has(id)));
    setBusy(null);
    if (failure) setProblem(`${deleted.size ? `Deleted ${imageCount(deleted.size)}. ` : ""}${failure}`);
    else {
      const stayed = done.size - deleted.size;
      toast({ message: `Deleted ${imageCount(deleted.size)}, ${formatSize(bytes)} freed.${stayed ? ` ${imageCount(stayed)} stayed: in use again, or already gone.` : ""}` });
      setGoOn(true);
    }
    if (done.size) router.refresh();
  }

  const all = !!found && selected.length === found.images.length;
  return (
    <>
      <div className="mt-4">
        <Button ref={search} type="button" variant="secondary" aria-disabled={!!busy} onClick={() => void find()}>
          {busy === "find" ? "Searching…" : asked ? "Search again" : "Find unused images"}
        </Button>
      </div>
      <p className="sr-only" aria-live="polite">{busy === "find" ? "Searching your documents, versions, drafts and comments" : busy === "delete" ? "Deleting images" : found ? `${imageCount(found.images.length)} found` : ""}</p>
      {problem && <p role="alert" className="mt-4 text-body-sm text-kh-danger">{problem}</p>}
      {busy === "find" && <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-40" />)}
      </div>}
      {found && <>
        {found.images.length > 0 ? <>
          <div className="mt-4 flex min-h-8 flex-wrap items-center justify-between gap-2">
            <p ref={summary} tabIndex={-1} className="kh-focus-ring rounded-md text-body text-kh-text">{imageCount(found.images.length)}, {sizeOf(found.images)}</p>
            <Button type="button" variant="ghost" disabled={!!busy} onClick={() => setChosen(all ? [] : found.images.map(({ id }) => id))}>{all ? "Select none" : "Select all"}</Button>
          </div>
          <div className="mt-2">
            <ImageTiles workspaceId={workspaceId} chosen={chosen} disabled={!!busy}
              images={found.images.map(image => ({ ...image, description: `${image.width} × ${image.height}` }))}
              details={({ bytes }) => <> · <span className="whitespace-nowrap">{formatSize(bytes)}</span></>}
              onToggle={id => setChosen(ids => ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id])} />
          </div>
        </> : <p className="mt-4 text-body text-kh-text">{found.more ? "None of these images is left." : "No unused images."}</p>}
        {found.kept > 0 && <p className="mt-3 text-body-sm text-kh-text-muted">Left out, because a document, version, draft or comment still mentions them: {imageCount(found.kept)}.</p>}
        {found.more && <p className="mt-3 text-body-sm text-kh-text-muted">{found.images.length > 0 ? "These are the ones unused the longest. Search again after deleting them to see the next." : "Search again to see the next."}</p>}
        {found.images.length > 0 && <div className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-kh-border bg-kh-bg py-3">
          <p className="text-body-sm text-kh-text-muted">{selected.length ? `${selected.length} chosen, ${sizeOf(selected)}` : "Choose the images to delete."}</p>
          <Button type="button" variant="danger" disabled={!selected.length || !!busy} onClick={() => setConfirming(true)}>
            {busy === "delete" ? "Deleting…" : selected.length ? `Delete ${imageCount(selected.length)}` : "Delete images"}
          </Button>
        </div>}
      </>}
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={`Delete ${imageCount(selected.length)}?`}
        description={`This frees ${sizeOf(selected)} and cannot be undone. Each image is checked once more first, and stays if something uses it again.`}
        confirmLabel={`Delete ${imageCount(selected.length)}`} onConfirm={() => void remove()} />
    </>
  );
}
