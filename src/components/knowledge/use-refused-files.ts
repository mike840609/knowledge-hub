"use client";

import { useEffect, useRef } from "react";

const REFUSED = "Images and files can't be added to a page. Only text is kept here.";

/**
 * While a page is open for editing, a file pasted or dropped on it is refused aloud (operation gaps design, part 3). A
 * page keeps text only; without this a pasted picture did nothing, and a dropped file opened over or beside the page.
 */
export function useRefusedFiles(say: (message: string) => void): void {
  const latest = useRef(say);
  latest.current = say;
  useEffect(() => {
    const holdsFile = (event: DragEvent) => {
      const types = event.dataTransfer?.types ?? [];
      if (!types.includes("Files")) return false;
      // A picture dragged from a web page brings its address: a field takes that, as it takes text pasted beside a file.
      const words = types.some((type) => type.startsWith("text/"));
      return !words || !(event.target as Element).closest?.('textarea, input, [contenteditable]:not([contenteditable="false"])');
    };
    const paste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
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
