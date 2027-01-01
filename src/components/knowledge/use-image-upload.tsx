"use client";

import { ImagePlus, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react";
import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { IMAGE_FORMAT_HINT, IMAGE_TYPES, MAX_IMAGE_BYTES, imageAssetId, type ImageDropPoint, type InsertImages, type NoteImage } from "@/lib/note-images";
import { prepareImageUpload } from "./prepare-image-upload";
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

const retry = "Could not upload the image. Please try again.";

function hasUnsafeImageUrl(transfer: DataTransfer, tools: ImageTools | null, editor?: MarkdownEditor | null) {
  if (unsafeImageUrls(transfer.getData("text/uri-list")).length) return true;
  const text = transfer.getData("text/plain");
  const offsets = unsafeImageUrls(text);
  if (!offsets.length) return false;
  return !editor?.canPasteMarkdown?.(transfer) || !tools?.onlyImageDestinations(text, offsets);
}

export function useImageUpload({ workspaceId, documentId, parentId, enabled, source, editor, textarea, onSourceChange }: Options) {
  const showToast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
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

  const invalidateUpload = useCallback(() => {
    if (!active.current) return;
    active.current.abort();
    active.current = null;
    setStatus("");
    setError("The document changed during upload. Choose where to insert the image and try again.");
  }, []);

  useEffect(() => {
    setStatus("");
    return () => {
      // Back and programmatic navigation can unmount the editor without a
      // click. The shell can still tell the writer the picture was not added.
      if (active.current && !active.current.signal.aborted) {
        active.current.abort();
        showToast({ message: "The image upload was interrupted. Return to the note and insert the image again.", tone: "danger", survivesNavigation: true });
      }
      active.current = null;
    };
  }, [workspaceId, documentId, parentId, source, enabled, showToast]);

  // Next links change the page without a beforeunload event. Catch an ordinary
  // same-tab navigation before the link handler starts its transition.
  function guardNavigation(event: MouseEvent) {
    if (event.defaultPrevented || !plainClick(event)) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target.toLowerCase() !== "_self")) return;
    if (link.origin !== window.location.origin || (link.pathname === window.location.pathname && link.search === window.location.search)) return;
    event.preventDefault();
    event.stopPropagation();
    showToast({ message: "Wait for the image upload to finish or cancel it before leaving this note." });
  }

  function upload(files: File[], point?: ImageDropPoint, replacement?: InsertImages) {
    if (!files.length) return;
    if (!enabled) return setError("Image upload is unavailable. Check your access to this document.");
    if (active.current) return setError("Wait for the current upload to finish, then try again.");
    if (source && !tools) return setError("Image tools are not ready. Please try again.");
    if (files.some(file => !IMAGE_TYPES.includes(file.type) || !file.size)) {
      return setError(IMAGE_FORMAT_HINT);
    }
    const controller = new AbortController();
    const insert = replacement ?? (source
      ? textarea.current && tools?.prepareSourceInsertion(textarea.current, onSourceChange, controller.signal, point)
      : editor.current?.prepareImageInsertion(point));
    if (!insert) return setError(point ? "Drop inside the text or place the cursor and choose Insert image." : "Place the cursor in a paragraph to insert an image.");
    active.current = controller;
    window.addEventListener("click", guardNavigation, { capture: true, signal: controller.signal });
    window.addEventListener("beforeunload", event => { event.preventDefault(); event.returnValue = true; }, { signal: controller.signal });
    setError("");
    const flight = send(files, controller, insert).finally(() => {
      if (uploadFlight.current === flight) uploadFlight.current = null;
    });
    uploadFlight.current = flight;
  }

  async function send(files: File[], controller: AbortController, insert: InsertImages) {
    const target = documentId ? "?documentId=" + documentId : parentId ? "?parentId=" + parentId : "";
    const endpoint = "/api/workspaces/" + workspaceId + "/images" + target;
    const uploaded: NoteImage[] = [];
    try {
      // One bounded request per file. Insert successful uploads together, in the original order.
      for (const file of files) {
        if (file.size > MAX_IMAGE_BYTES) setStatus("Compressing image…");
        const body = await prepareImageUpload(file, controller.signal);
        if (controller.signal.aborted) break;
        if (!body) {
          setError("Could not compress this image. " + IMAGE_FORMAT_HINT);
          break;
        }
        setStatus(files.length === 1 ? "Uploading image…" : "Uploading image " + (uploaded.length + 1) + " of " + files.length + "…");
        const response = await fetch(endpoint, { method: "POST", body, signal: controller.signal });
        if (controller.signal.aborted) break;
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          if (controller.signal.aborted) break;
          requestWorkspaceAccessCheck(response.status, data?.error?.code);
          setError(response.status === 413 || response.status === 415 ? "Could not read this image. " + IMAGE_FORMAT_HINT
            : [401, 403, 404, 409].includes(response.status) ? "Image upload is unavailable. Check your access to this document."
            : retry);
          break;
        }
        const { url } = await response.json();
        if (controller.signal.aborted) break;
        if (typeof url !== "string" || !imageAssetId(url)) throw new Error("Invalid image URL");
        // Filenames can contain Markdown, including links and wikilinks.
        const alt = file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").trim().slice(0, 100) || "Image";
        uploaded.push({ url, alt });
      }
    } catch {
      if (!controller.signal.aborted) setError(retry);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setStatus("");
        // Cancel applies to the entire selection, even if its first file has arrived.
        const batch = controller.signal.aborted ? [] : uploaded;
        try {
          if (!insert(batch) && batch.length) setError("The insertion point changed. Insert the image again.");
        } finally {
          controller.abort(); // Release the temporary textarea listeners on success and failure.
        }
      }
    }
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
    const unsupported = Array.from(transfer.items).some(item => item.kind === "file" && item.type && !IMAGE_TYPES.includes(item.type));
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
      moving.current = !source && !disabled ? editor.current?.prepareImageMove(event.target) ?? null : null;
      if (moving.current) event.dataTransfer.setData(movingImageType, "1");
    },
    onDragEnd() {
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
        if (!disabled) move?.drop({ left: event.clientX, top: event.clientY }, copyImage(event));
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
    {error && <p role="alert" className="mb-3 text-body-sm text-kh-danger">
      {error} <Button type="button" variant="link" onClick={() => setError("")}>Dismiss</Button>
    </p>}
  </>;
  function onImageRejected() {
    setError("Skipped a shared or embedded image. Insert the image file to include it in this note.");
  }
  const replace = disabled || source ? undefined : (file: File, insert: InsertImages) => upload([file], undefined, insert);
  return { button, menuItem, feedback, events, uploading, uploadFlight, onImageRejected, invalidateUpload, replace };
}
