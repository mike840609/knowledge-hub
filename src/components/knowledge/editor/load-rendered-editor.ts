import { useEffect, type ComponentType } from "react";
import type { RenderedEditorProps } from "./rendered-editor";

// Its code failing to load (offline, or replaced by a deploy) is a failed editor, not a broken page.
function EditorUnavailable({ onFail }: RenderedEditorProps) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

/**
 * How long the editor chunk may take before the composer stops waiting. Webpack's own chunk
 * timeout is about two minutes, during which the Markdown textarea sits disabled; fifteen
 * seconds is a failed load by any measure that matters, and the source works as the fallback.
 */
const EDITOR_LOAD_TIMEOUT_MS = 15_000;

// Loaded on demand and never on the server: Milkdown and ProseMirror stay out of the first bundle.
// A fresh import per attempt — `onDemand` keeps what its loader gave, so retrying through the
// same loader would replay a transient failure until a full reload.
export function importRenderedEditor(): Promise<ComponentType<RenderedEditorProps>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut: Promise<ComponentType<RenderedEditorProps>> = new Promise((resolve) => {
    timer = setTimeout(() => resolve(EditorUnavailable), EDITOR_LOAD_TIMEOUT_MS);
  });
  const loaded = import("./rendered-editor").then(
    (module) => module.RenderedEditor,
    () => EditorUnavailable,
  );
  return Promise.race([loaded, timedOut]).finally(() => clearTimeout(timer));
}
