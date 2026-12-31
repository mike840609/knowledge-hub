"use client";

import { useEffect, useRef } from "react";

const REFUSED = "This field doesn’t accept files. To add a picture, use Insert image in the note.";

/**
 * A picture dragged from a web page brings its address: a field takes that, as it takes text pasted beside a file. One
 * that would not is no such place: left to it, the browser opens the picture over the page.
 */
function takesWords(target: EventTarget | null, types: readonly string[]): boolean {
  const at = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  const plain = types.includes("text/plain") || types.includes("text/uri-list");
  if (at?.matches("input, textarea")) return plain && at.matches(":read-write");
  const editable = at?.closest("[contenteditable]");
  return !!editable && editable.getAttribute("contenteditable") !== "false" && (plain || types.includes("text/html"));
}

/**
 * Outside a note's image upload area, refuse files aloud (operation gaps design, part 3).
 * Without this a pasted picture does nothing, and a dropped file opens over or beside the page.
 */
export function useRefusedFiles(say: (message: string) => void): void {
  const latest = useRef(say);
  latest.current = say;
  useEffect(() => {
    const holdsFile = (event: DragEvent) => {
      const types = event.dataTransfer?.types ?? [];
      return types.includes("Files") && !takesWords(event.target, types);
    };
    const paste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      // The note handles its own files during React capture, including unsupported formats.
      if (event.target instanceof Element && event.target.closest("[data-image-upload]")) return;
      // A spreadsheet or a web page puts a picture beside the text it copies: the text is what is pasted.
      if (event.defaultPrevented || !data?.files.length || data.types.includes("text/html") || data.getData("text/plain")) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current(REFUSED);
    };
    // Bubbling, after anything on the page that does take files.
    const over = (event: DragEvent) => { if (!event.defaultPrevented && holdsFile(event)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      if (event.defaultPrevented || !holdsFile(event)) return;
      event.preventDefault();
      latest.current(REFUSED);
    };
    // Captured: the editor would otherwise take the event first and look for text in it.
    window.addEventListener("paste", paste, true);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("paste", paste, true);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
}
