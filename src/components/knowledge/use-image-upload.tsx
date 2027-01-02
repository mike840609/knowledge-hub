"use client";

import { Camera, ImagePlus, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type ClipboardEvent, type CompositionEvent, type DragEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { imageAccept, imageFormats, imageHint, isImageType, type ImageDropPoint, type ImagePlace, type ImageReplacement, type InsertImages, type NoteImage } from "@/lib/note-images";
import { UploadCards } from "./image-upload/upload-cards";
import { createUploadQueue, INTERRUPTED } from "./image-upload/upload-queue";
import { useImageDropLine } from "./use-image-drop-line";
import { unsafeImageUrls } from "./use-refused-files";
import { useTouch } from "./use-touch";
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

/** An Android keyboard composes the word at the caret for as long as it stays there, so only a pause this long counts. */
const COMPOSING_PAUSE = 3000;

function hasUnsafeImageUrl(transfer: DataTransfer, tools: ImageTools | null, editor?: MarkdownEditor | null) {
  if (unsafeImageUrls(transfer.getData("text/uri-list")).length) return true;
  const text = transfer.getData("text/plain");
  const offsets = unsafeImageUrls(text);
  if (!offsets.length) return false;
  return !editor?.canPasteMarkdown?.(transfer) || !tools?.onlyImageDestinations(text, offsets);
}

function namesOf(files: File[]) {
  const names = files.slice(0, 3).map(({ name }) => name || "Image").join(", ");
  return files.length > 3 ? `${names} and ${files.length - 3} more` : names;
}

/** The ways a picture gets into a note, and the cards of those on their way (image upload design). */
export function useImageUpload({ workspaceId, documentId, parentId, enabled, source, editor, textarea, onSourceChange }: Options) {
  const showToast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [tools, setTools] = useState<ImageTools | null>(null);
  const touch = useTouch();
  const target = documentId ? "?documentId=" + documentId : parentId ? "?parentId=" + parentId : "";
  // A picture can arrive long after the render that sent it.
  const latest = useRef({ endpoint: "", onSourceChange, tools });
  latest.current = { endpoint: "/api/workspaces/" + workspaceId + "/images" + target, onSourceChange, tools };
  const composingUntil = useRef(0);
  const [queue] = useState(() => createUploadQueue({
    check: async file => (await import("./image-upload/prepare-image")).checkImage(file),
    prepare: async (file, facts, signal, onThumbnail) => (await import("./image-upload/prepare-image")).prepareImage(file, facts, signal, onThumbnail),
    send: async (image, signal, onProgress) => (await import("./image-upload/send-image")).sendImage(latest.current.endpoint, image, signal, onProgress),
    async quiet() {
      for (let wait; (wait = composingUntil.current - Date.now()) > 0;) await new Promise(resolve => setTimeout(resolve, Math.min(wait, 100)));
    },
    refuse: files => setMessage(`Not added: ${namesOf(files)}. ${imageHint()}`),
  }));
  const uploading = useSyncExternalStore(queue.subscribe, queue.busy, () => false);
  const disabled = !enabled || (source && !tools);
  const { show: showDropLine, clear: clearDropLine } = useImageDropLine();
  useEffect(() => clearDropLine, [clearDropLine, disabled, workspaceId, documentId, parentId, source]);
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
      if (current) setMessage("Could not load image tools. Refresh the page to try again.");
    });
    return () => { current = false; };
  }, [enabled, tools]);

  const changeSource = useCallback((markdown: string) => latest.current.onSourceChange(markdown), []);

  /** A place for each picture, at the cursor or under the pointer, or the reason there is none. */
  function claim(count: number, point?: ImageDropPoint): ImagePlace[] | string {
    if (!enabled) return "Image upload is unavailable. Check your access to this document.";
    if (source && !tools) return "Image tools are not ready. Please try again.";
    const places = source
      ? textarea.current && tools!.claimSourcePlaces(textarea.current, changeSource, count, point)
      : editor.current?.claimImagePlaces(count, point);
    return places ?? (point ? "Drop inside the text, or place the cursor there and retry." : "Place the cursor in a paragraph, then retry.");
  }

  function add(files: File[], point?: ImageDropPoint) {
    if (!files.length) return;
    setMessage("");
    queue.add(files, claim(files.length, point));
  }

  // The page was locked, say, or access to it is being checked again.
  useEffect(() => {
    if (!enabled) queue.interrupt(INTERRUPTED);
  }, [enabled, queue]);

  // Only failed cards are there to carry: no view is switched while pictures are on their way. Both pages bring the
  // rendered editor up to date in an effect of their own, which has run by then.
  useEffect(() => {
    queueMicrotask(() => queue.carry(place => {
      const field = textarea.current;
      if (source) {
        const at = field && place.inSource?.(field.value);
        return at ? latest.current.tools?.claimSourcePlaces(field, changeSource, 1, at)?.[0] ?? null : null;
      }
      const at = place.inSource?.("");
      return at ? editor.current?.claimImagePlaces(1, at)?.[0] ?? null : null;
    }));
  }, [source, queue, textarea, editor, changeSource]);

  const invalidateUpload = useCallback(() => queue.loseAll("The document changed during upload. Place the cursor and retry."), [queue]);

  useEffect(() => () => {
    // Back and programmatic navigation can unmount the editor without a click. The shell can still tell the writer.
    const { failed, onTheirWay } = queue.clear();
    const left = onTheirWay ? "The image upload was interrupted. Return to the note and insert the image again."
      : failed === 1 ? "An image that failed to upload was not added to the note."
      : failed ? `${failed} images that failed to upload were not added to the note.` : "";
    if (left) showToast({ message: left, tone: "danger", survivesNavigation: true });
  }, [workspaceId, documentId, queue, showToast]);

  useEffect(() => {
    if (!uploading) return;
    const controller = new AbortController();
    // Next links change the page without a beforeunload event. Catch an ordinary
    // same-tab navigation before the link handler starts its transition.
    window.addEventListener("click", event => {
      if (event.defaultPrevented || !plainClick(event)) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target.toLowerCase() !== "_self")) return;
      if (link.origin !== window.location.origin || (link.pathname === window.location.pathname && link.search === window.location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      showToast({ message: "Wait for the image upload to finish or cancel it before leaving this note." });
    }, { capture: true, signal: controller.signal });
    window.addEventListener("beforeunload", event => { event.preventDefault(); event.returnValue = true; }, { signal: controller.signal });
    return () => controller.abort();
  }, [uploading, showToast]);

  function previewDrop(event: DragEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    const transfer = event.dataTransfer;
    if (!transfer.types.includes("Files")) return clearDropLine();
    event.preventDefault();
    // File contents and sometimes the MIME type are private until drop.
    const files = Array.from(transfer.items).filter(({ kind }) => kind === "file");
    const unsupported = files.length > 0 && files.every(({ type }) => type && !isImageType(type));
    const point = { left: event.clientX, top: event.clientY };
    const line = disabled || unsupported ? null : source
      ? textarea.current && tools?.sourceDropLine(textarea.current, point)
      : editor.current?.imageDropLine(point);
    // Keep receiving drops when idle, even without a marker. Only drop can
    // read the file and explain why its format or insertion point was refused.
    transfer.dropEffect = disabled ? "none" : "copy";
    if (line) showDropLine(line, event.currentTarget);
    else clearDropLine();
  }

  const composing = (pause: number) => (event: CompositionEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.target as Node)) composingUntil.current = Date.now() + pause;
  };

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
      add(Array.from(clipboardData.files));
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
      if (!dataTransfer.files.length && !hasUnsafeImageUrl(dataTransfer, tools)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!dataTransfer.files.length) return onImageRejected();
      add(Array.from(dataTransfer.files), { left: event.clientX, top: event.clientY });
    },
    onCompositionStartCapture: composing(COMPOSING_PAUSE),
    onCompositionUpdateCapture: composing(COMPOSING_PAUSE),
    // The editor takes what was composed into its document a moment after this.
    onCompositionEndCapture: composing(50),
  };

  const choose = useCallback(() => {
    if (!picker.current) return;
    // Known only in the browser, so the server's page does not hold it.
    picker.current.accept = imageAccept();
    picker.current.click();
  }, []);
  const photograph = () => camera.current?.click();
  function chosen(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    add(files);
  }
  const button = <>
    <Tooltip label={"Insert image · " + imageFormats()}>
      <Button type="button" variant="ghost" icon aria-label="Insert image" disabled={disabled} onClick={choose}>
        {uploading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </Tooltip>
    {touch && <Tooltip label="Take photo">
      <Button type="button" variant="ghost" icon aria-label="Take photo" disabled={disabled} onClick={photograph}>
        <Camera className="h-4 w-4" aria-hidden="true" />
      </Button>
    </Tooltip>}
  </>;
  const menuItem = <>
    <MenuItem disabled={disabled} onClick={choose}>
      <ImagePlus className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">Insert image</span>
    </MenuItem>
    {touch && <MenuItem disabled={disabled} onClick={photograph}>
      <Camera className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">Take photo</span>
    </MenuItem>}
  </>;
  const feedback = <>
    {/* Keep the pickers mounted when the menu closes or focus mode changes. */}
    <input ref={picker} type="file" hidden multiple disabled={disabled} onChange={chosen} />
    {touch && <input ref={camera} type="file" hidden disabled={disabled} accept="image/*" capture="environment" onChange={chosen} />}
    <UploadCards queue={queue} canRetry={!disabled} onRetry={id => queue.retry(id, () => claim(1))}
      onLeave={() => (source ? textarea : editor).current?.focus()}>
      {message && <p role="alert" className="mb-3 text-body-sm text-kh-danger">
        {message} <Button type="button" variant="link" onClick={() => setMessage("")}>Dismiss</Button>
      </p>}
    </UploadCards>
  </>;
  function onImageRejected() {
    setMessage("Skipped a shared or embedded image. Insert the image file to include it in this note.");
  }
  const replace = disabled || uploading || source ? undefined : (file: File, replacement: ImageReplacement) => {
    const position = replacement.position();
    if (position === null || !editor.current) return setMessage("The image to replace was changed or removed. Nothing was replaced.");
    setMessage("");
    const card = editor.current.placeImageCard(position + 1);
    queue.add([file], [Object.assign(card, {
      replaces: true, gone: () => replacement.position() === null, insert: (image: NoteImage) => replacement([image]),
    })]);
  };
  /**
   * The place for images that are already uploaded: the caret, which takes the focus here. Call it before a dialog
   * does. What it answers is called once, with the images or with none to let the place go.
   */
  function prepareInsertion(): InsertImages | null {
    const controller = new AbortController();
    const insert = source
      ? textarea.current && tools?.prepareSourceInsertion(textarea.current, changeSource, controller.signal)
      : editor.current?.prepareImageInsertion();
    if (!insert) {
      setMessage(source && !tools ? "Image tools are not ready. Please try again." : "Place the cursor in a paragraph to insert an image.");
      return null;
    }
    setMessage("");
    return images => {
      try {
        const inserted = insert(images);
        if (!inserted && images.length) setMessage("The insertion point changed. Insert the image again.");
        return inserted;
      } finally {
        controller.abort(); // Release the temporary textarea listeners.
      }
    };
  }
  return { button, menuItem, feedback, events, uploading, uploadFlight: queue.flight, onImageRejected, invalidateUpload, replace, choose, prepareInsertion };
}
