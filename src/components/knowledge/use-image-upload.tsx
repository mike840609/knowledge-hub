"use client";

import { ImagePlus, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { IMAGE_FORMAT_HINT, IMAGE_TYPES, type ImageDropPoint, type ImageInsertion } from "@/lib/note-images";
import { uploadImageFiles, uploadUnavailable, type ImageFailure, type UploadFile } from "./image-upload-batch";
import { isImageUploadCandidate } from "./prepare-image-upload";
import { useImageDropLine } from "./use-image-drop-line";
import { unsafeImageUrls } from "./use-refused-files";
import { plainClick } from "./typing-ahead";
import type { MarkdownEditor } from "./editor/editor-core";

type ImageTools = typeof import("./editor/source-image-insertion");

type Options = {
  workspaceId: string;
  documentId?: string;
  parentId?: string;
  enabled: boolean;
  source: boolean;
  editor: RefObject<MarkdownEditor | null>;
  textarea: RefObject<HTMLTextAreaElement | null>;
  onSourceChange: (markdown: string) => void;
};

const movingImageType = "application/x-kh-note-image";
const copyImage = (event: DragEvent) => /Mac|iPhone|iPad/.test(navigator.platform) ? event.altKey : event.ctrlKey;

const changed = "The insertion point changed. Insert the image again.";
type Batch = ImageInsertion & {
  id: number;
  inserted: number[];
  failures: ImageFailure[];
};
type FailedUpload = { batch: Batch; failure: ImageFailure };

function hasUnsafeImageUrl(transfer: DataTransfer, tools: ImageTools | null, editor?: MarkdownEditor | null) {
  if (unsafeImageUrls(transfer.getData("text/uri-list")).length) return true;
  const text = transfer.getData("text/plain");
  const offsets = unsafeImageUrls(text);
  if (!offsets.length) return false;
  return !editor?.canPasteMarkdown?.(transfer) || !tools?.onlyImageDestinations(text, offsets);
}

export function useImageUpload({ workspaceId, documentId, parentId, enabled, source, editor, textarea, onSourceChange }: Options) {
  // A new notification callback is not a change of document or access.
  // Keep the latest one for navigation and cleanup without resetting a batch.
  const showToast = useToast();
  const notify = useRef(showToast);
  useEffect(() => { notify.current = showToast; }, [showToast]);
  const picker = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  // A failed batch outlives the request, never its editor or access scope.
  const batches = useRef(new Set<Batch>());
  const nextId = useRef(0);
  const [issues, setIssues] = useState<FailedUpload[]>([]);
  const newFile = useRef<HTMLInputElement>(null);
  const retrying = useRef<FailedUpload | null>(null);
  // Document actions wait for insertion before asking the editor for its Markdown.
  const uploadFlight = useRef<Promise<void> | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const uploading = !!status;
  const [tools, setTools] = useState<ImageTools | null>(null);
  const disabled = !enabled || uploading || (source && !tools);
  const { show: showDropLine, clear: clearDropLine } = useImageDropLine();
  const moving = useRef<ReturnType<MarkdownEditor["prepareImageMove"]>>(null);
  useEffect(() => () => {
    moving.current?.cancel();
    moving.current = null;
    clearDropLine();
  }, [clearDropLine, disabled, workspaceId, documentId, parentId, source]);
  useEffect(() => {
    if (source && tools && textarea.current) return tools.prepareSourcePreview(textarea.current);
  }, [source, tools, textarea, workspaceId, documentId, parentId]);
  // Load the same parser the reader uses without putting the Markdown stack
  // in the first composer bundle. Until it is ready, refuse ambiguous pastes.
  useEffect(() => {
    if (!enabled || tools) return;
    let current = true;
    void import("./editor/source-image-insertion").then(module => {
      if (current) setTools(module);
    }, () => {
      if (current) setError("Could not load image tools. Refresh the page to try again.");
    });
    return () => { current = false; };
  }, [enabled, tools]);

  const releaseBatches = useCallback(() => {
    retrying.current = null;
    for (const batch of batches.current) batch.lifetime.abort();
    batches.current.clear();
  }, []);

  const invalidateUpload = useCallback(() => {
    if (!active.current && !batches.current.size) return;
    active.current?.abort();
    active.current = null;
    releaseBatches();
    setIssues([]);
    setStatus("");
    setError("The document changed during upload. Choose where to insert the image and try again.");
  }, [releaseBatches]);

  useEffect(() => {
    setStatus("");
    setIssues(current => current.length ? [] : current);
    return () => {
      // Back and programmatic navigation can unmount the editor without a
      // click. The shell can still tell the writer the picture was not added.
      if (active.current && !active.current.signal.aborted) {
        active.current.abort();
        notify.current({ message: "The image upload was interrupted. Return to the note and insert the image again.", tone: "danger", survivesNavigation: true });
      }
      active.current = null;
      releaseBatches();
    };
  }, [workspaceId, documentId, parentId, source, enabled, releaseBatches]);

  // Next links change the page without a beforeunload event. Catch an ordinary
  // same-tab navigation before the link handler starts its transition.
  function guardNavigation(event: MouseEvent) {
    if (event.defaultPrevented || !plainClick(event)) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target.toLowerCase() !== "_self")) return;
    if (link.origin !== window.location.origin || (link.pathname === window.location.pathname && link.search === window.location.search)) return;
    event.preventDefault();
    event.stopPropagation();
    notify.current({ message: "Wait for the image upload to finish or cancel it before leaving this note." });
  }

  function updateIssues(batch: Batch) {
    if (!batch.failures.length) {
      batch.lifetime.abort();
      batches.current.delete(batch);
    }
    setIssues(Array.from(batches.current).flatMap(batch => batch.failures.map(failure => ({ batch, failure }))));
  }

  function upload(files: File[], point?: ImageDropPoint, replacement?: ImageInsertion) {
    if (replacement && (!enabled || active.current)) {
      replacement.lifetime.abort();
      return setError(changed);
    }
    if (!files.length) return;
    if (!enabled) return setError(uploadUnavailable);
    if (active.current) return setError("Wait for the current upload to finish, then try again.");
    if (source && !tools) return setError("Image tools are not ready. Please try again.");
    const lifetime = replacement?.lifetime ?? new AbortController();
    const insert = replacement?.insert ?? (source
      ? textarea.current && tools?.prepareSourceInsertion(textarea.current, onSourceChange, lifetime.signal, point)
      : editor.current?.prepareImageInsertion(point, lifetime.signal));
    if (!insert) {
      lifetime.abort();
      // Moving a PDF to another paragraph won't make it an image. With
      // a valid target, retain individual failures for Choose another.
      if (!files.some(isImageUploadCandidate)) return setError(IMAGE_FORMAT_HINT);
      return setError(point ? "Drop inside the text or place the cursor and choose Insert image." : "Place the cursor in a paragraph to insert an image.");
    }
    const batch: Batch = { id: nextId.current++, lifetime, insert, inserted: [], failures: [] };
    batches.current.add(batch);
    start(batch, files.map((file, index) => ({ file, index })));
  }

  function retry({ batch, failure }: FailedUpload, file = failure.file) {
    if (disabled || active.current || !batches.current.has(batch) || !batch.failures.includes(failure)) return;
    start(batch, [{ file, index: failure.index }]);
  }

  function start(batch: Batch, files: UploadFile[]) {
    // Check the same slot before sending a retry and at insertion. An edit
    // can move the old caret into code without deleting the caret itself.
    const offset = batch.inserted.filter(index => index < files[0].index).length;
    if (!batch.insert.valid(offset)) {
      batch.failures = [];
      updateIssues(batch);
      return setError(changed);
    }
    const controller = new AbortController();
    active.current = controller;
    window.addEventListener("click", guardNavigation, { capture: true, signal: controller.signal });
    window.addEventListener("beforeunload", event => { event.preventDefault(); event.returnValue = true; }, { signal: controller.signal });
    setError("");
    const target = documentId ? "?documentId=" + documentId : parentId ? "?parentId=" + parentId : "";
    const endpoint = "/api/workspaces/" + workspaceId + "/images" + target;
    const flight = uploadImageFiles(endpoint, files, controller.signal, setStatus).then(result => {
      if (active.current !== controller || controller.signal.aborted) return;
      if (!result) {
        releaseBatches();
        setError(uploadUnavailable);
        return;
      }
      // A retry has one original index. Insert it before the first success
      // that followed it, even if several failures are retried out of order.
      const { uploaded, failed } = result;
      if (uploaded.length && !batch.insert(uploaded.map(entry => entry.image), offset)) {
        batch.failures = [];
        setError(changed);
        return;
      }
      batch.inserted.splice(offset, 0, ...uploaded.map(entry => entry.index));
      batch.failures = batch.failures.filter(failure => failure.index !== files[0].index).concat(failed);
    }).finally(() => {
      controller.abort();
      if (active.current === controller) {
        active.current = null;
        setStatus("");
        updateIssues(batch);
      }
      if (uploadFlight.current === flight) uploadFlight.current = null;
    });
    uploadFlight.current = flight;
  }

  function previewDrop(event: DragEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    const transfer = event.dataTransfer;
    if (transfer.types.includes(movingImageType)) {
      event.preventDefault();
      const copy = copyImage(event);
      const line = moving.current?.line({ left: event.clientX, top: event.clientY }, copy);
      transfer.dropEffect = line ? (copy ? "copy" : "move") : "none";
      if (line) showDropLine(line);
      else clearDropLine();
      return;
    }
    if (!transfer.types.includes("Files")) return clearDropLine();
    event.preventDefault();
    // File contents and sometimes the MIME type are private until drop.
    const items = Array.from(transfer.items).filter(item => item.kind === "file");
    const unsupported = items.length > 0 && items.every(item => item.type && !IMAGE_TYPES.includes(item.type));
    const point = { left: event.clientX, top: event.clientY };
    const line = disabled || unsupported ? null : source
      ? textarea.current && tools?.sourceDropLine(textarea.current, point)
      : editor.current?.imageDropLine(point);
    // Keep receiving drops when idle, even without a marker. Only drop can
    // read the file and explain why its format or insertion point was refused.
    transfer.dropEffect = disabled ? "none" : "copy";
    if (line) showDropLine(line);
    else clearDropLine();
  }

  // Capture file transfers before the rendered editor can paste a data URL or the browser navigates.
  const events = {
    "data-image-upload": enabled ? "" : undefined,
    onPasteCapture(event: ClipboardEvent<HTMLElement>) {
      // A dialog in a React portal has its own inputs outside the editor.
      if (!event.currentTarget.contains(event.target as Node)) return;
      const { clipboardData } = event;
      // A spreadsheet also supplies a bitmap of the selected cells. Keep the
      // text paste in that case, and use the file for a screenshot or thumbnail.
      if (!hasUnsafeImageUrl(clipboardData, tools, source ? null : editor.current) && (!clipboardData.files.length || clipboardData.getData("text/plain").trim())) return;
      event.preventDefault();
      event.stopPropagation();
      if (!clipboardData.files.length) return onImageRejected();
      void upload(Array.from(clipboardData.files));
    },
    // ProseMirror writes the native clipboard data first. Mark only drags
    // originating at one image in this editor, preserving ordinary text drags.
    onDragStart(event: DragEvent<HTMLElement>) {
      let origin = event.target;
      // Firefox reports the anchor for a linked photo. Only claim the
      // image under the pointer, never a drag from text in the same link.
      if (origin instanceof HTMLAnchorElement) {
        const hit = origin.ownerDocument.elementFromPoint(event.clientX, event.clientY);
        if (hit instanceof HTMLImageElement && origin.contains(hit)) origin = hit;
      }
      moving.current = source ? null : editor.current?.prepareImageMove(origin) ?? null;
      if (!moving.current) return;
      // The old photo could be replaced before drop. Prevent ProseMirror
      // from re-inserting its native slice or deleting the new selection.
      if (disabled || active.current) {
        event.preventDefault();
        moving.current.cancel();
        moving.current = null;
        return;
      }
      event.dataTransfer.setData(movingImageType, "1");
    },
    onDragEnd() {
      moving.current?.cancel();
      moving.current = null;
      clearDropLine();
    },
    onDragEnterCapture: previewDrop,
    onDragOverCapture: previewDrop,
    onDragLeaveCapture(event: DragEvent<HTMLElement>) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      clearDropLine();
    },
    onDropCapture(event: DragEvent<HTMLElement>) {
      if (!event.currentTarget.contains(event.target as Node)) return;
      const { dataTransfer } = event;
      if (dataTransfer.types.includes(movingImageType)) {
        event.preventDefault();
        event.stopPropagation();
        const move = moving.current;
        moving.current = null;
        if (disabled || active.current) move?.cancel();
        else move?.drop({ left: event.clientX, top: event.clientY }, copyImage(event));
        return;
      }
      if (!dataTransfer.files.length && !hasUnsafeImageUrl(dataTransfer, tools)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!dataTransfer.files.length) return onImageRejected();
      void upload(Array.from(dataTransfer.files), { left: event.clientX, top: event.clientY });
    },
  };
  const choose = () => picker.current?.click();
  const button = (
    <Tooltip label="Insert image · PNG, JPEG or WebP up to 24 megapixels. Large files are compressed.">
      <Button type="button" variant="ghost" icon aria-label="Insert image" disabled={disabled} onClick={choose}>
        {uploading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </Tooltip>
  );
  const menuItem = (
    <MenuItem disabled={disabled} onClick={choose}>
      <ImagePlus className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">Insert image</span>
    </MenuItem>
  );
  const feedback = <>
    {/* Keep the picker mounted when the menu closes or focus mode changes. */}
    <input ref={picker} type="file" hidden multiple disabled={disabled} accept={IMAGE_TYPES.join(",")} onChange={event => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      void upload(files);
    }} />
    <p aria-live="polite" className={uploading ? "mb-3 text-body-sm text-kh-text-muted" : "sr-only"}>
      {status} {uploading && <Button type="button" variant="link" onClick={() => active.current?.abort()}>Cancel upload</Button>}
    </p>
    {issues.length > 0 && <div role="alert" className="mb-3 text-body-sm">
      <input ref={newFile} type="file" hidden accept={IMAGE_TYPES.join(",")} disabled={disabled}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          const issue = retrying.current;
          event.currentTarget.value = "";
          retrying.current = null;
          if (issue && file) retry(issue, file);
        }} />
      <ul aria-label="Image upload issues" className="space-y-2">
        {issues.map(({ batch, failure }) => {
          const name = failure.file.name || "Image " + (failure.index + 1);
          const action = failure.chooseAnother ? "Choose another" : "Retry";
          return <li key={batch.id + "-" + failure.index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 break-words text-kh-danger"><bdi className="font-medium">{name}</bdi> — {failure.message}</span>
            <Button type="button" variant="link" disabled={disabled} aria-label={action + " " + name} onClick={() => {
              if (!failure.chooseAnother) return retry({ batch, failure });
              retrying.current = { batch, failure };
              newFile.current?.click();
            }}>{action}</Button>
            <Button type="button" variant="link" disabled={disabled} aria-label={"Dismiss " + name} onClick={() => {
              if (retrying.current?.failure === failure) retrying.current = null;
              batch.failures = batch.failures.filter(item => item !== failure);
              updateIssues(batch);
            }}>Dismiss</Button>
          </li>;
        })}
      </ul>
    </div>}
    {error && <p role="alert" className="mb-3 text-body-sm text-kh-danger">
      {error} <Button type="button" variant="link" onClick={() => setError("")}>Dismiss</Button>
    </p>}
  </>;
  function onImageRejected() {
    setError("Skipped a shared or embedded image. Insert the image file to include it in this note.");
  }
  const replace = disabled || source ? undefined : (file: File, target: ImageInsertion) => upload([file], undefined, target);
  return { button, menuItem, feedback, events, uploading, uploadFlight, onImageRejected, invalidateUpload, replace, choose: disabled || source ? undefined : choose };
}
