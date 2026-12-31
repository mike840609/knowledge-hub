import { useCallback, useRef } from "react";
import type { ImageDropLine } from "@/lib/note-images";

/** Use viewport coordinates like the block drag handle. Keep the line out of the
 * editable DOM and avoid rendering the document on every pointer movement. */
export function useImageDropLine() {
  const current = useRef<{ line: HTMLElement; listeners: AbortController; expiry?: number } | null>(null);
  const clear = useCallback(() => {
    if (!current.current) return;
    window.clearTimeout(current.current.expiry);
    current.current.listeners.abort();
    current.current.line.remove();
    current.current = null;
  }, []);

  function show(rect: ImageDropLine) {
    if (!current.current) {
      const line = document.createElement("div");
      line.className = "kh-block-drop-line kh-image-drop-line";
      line.setAttribute("aria-hidden", "true");
      document.body.append(line);
      const listeners = new AbortController();
      current.current = { line, listeners };
      const options = { capture: true, signal: listeners.signal };
      // A file drag can end outside the editor. Scrolling invalidates the screen
      // coordinates until the next dragover hit-tests the new content.
      for (const event of ["dragend", "drop", "scroll", "resize", "pointerdown"]) window.addEventListener(event, clear, options);
      window.addEventListener("blur", clear, { signal: listeners.signal });
      window.addEventListener("keydown", event => { if (event.key === "Escape") clear(); }, options);
    }
    // Some external drags end without dragleave or dragend. A held file keeps
    // sending dragover every few hundred milliseconds, even at rest.
    window.clearTimeout(current.current.expiry);
    current.current.expiry = window.setTimeout(clear, 2000);
    const { style } = current.current.line;
    style.left = rect.left + "px";
    style.top = rect.top + "px";
    style.width = rect.width + "px";
    style.height = rect.height + "px";
  }

  return { show, clear };
}
