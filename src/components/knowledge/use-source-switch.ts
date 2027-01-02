import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { MarkdownEditor } from "./editor/editor-core";
import { measureCaret, restoreViewport, sourceViewport, type Viewport } from "./editor/source-viewport";

// Measuring the auto height briefly collapses a long note. Do not let that clamp the
// outer scroller to the top, including when an edit or a resize rewraps the field.
function fitSource(field: HTMLTextAreaElement) {
  const pane = field.closest<HTMLElement>(".kh-document-pane");
  const scrollTop = pane?.scrollTop;
  field.style.height = "auto";
  // scrollHeight includes padding but not the field's border.
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  if (pane && scrollTop) pane.scrollTop = scrollTop;
}

type LastSwitch = {
  markdown: string; source: boolean; caret: number; from: number; to: number;
  width: number; height: number; fromHeight: number; toHeight: number;
};

/** The button, menu and keyboard all capture the outgoing view before it is hidden.
 * Apply the position after fitting the textarea or replacing the rendered document. */
export function useSourceSwitch(
  ref: RefObject<HTMLTextAreaElement | null>, root: RefObject<HTMLElement | null>, source: boolean, markdown: string,
) {
  const pending = useRef<{ viewport: Viewport; caret?: number; contentHeight: number } | undefined>(undefined);
  const last = useRef<LastSwitch | undefined>(undefined);

  useLayoutEffect(() => {
    if (source && ref.current) fitSource(ref.current);
  }, [ref, source, markdown]);

  useEffect(() => {
    const field = ref.current;
    if (!source || !field) return;
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      fitSource(field);
    });
    observer.observe(field);
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fitSource(field); });
    return () => { live = false; observer.disconnect(); };
  }, [ref, source]);

  function capture(editor: MarkdownEditor | null) {
    const pane = root.current?.closest(".kh-document-pane");
    if (!pane) return;
    const contentHeight = pane.scrollHeight;
    const field = ref.current;
    if (source && field) {
      const caret = field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd;
      pending.current = { caret, viewport: sourceViewport(field, caret), contentHeight };
    } else if (editor) pending.current = { viewport: editor.captureViewport(), contentHeight };

    // Opening or closing the comments rail normally animates the reading column.
    // The destination must be measured at its final line width before the first paint.
    pane.setAttribute("data-source-switch", "");
    requestAnimationFrame(() => pane.removeAttribute("data-source-switch"));
  }

  function restore(caret: number, apply: (viewport: Viewport) => void) {
    const pane = root.current?.closest<HTMLElement>(".kh-document-pane");
    const saved = last.current;
    const current = pending.current;
    pending.current = undefined;
    last.current = undefined;
    if (!current || !pane) return;
    // Exact round trips matter at blank lines and at the end of a note, where the
    // rendered editor has more space below the last line. Check both heights since a
    // change of column width or Focus spacing can reflow just one of the two views.
    const from = current.viewport.scrollTop;
    const fromHeight = current.contentHeight;
    const toHeight = pane.scrollHeight;
    const unchanged = saved && saved.source !== source && saved.markdown === markdown &&
      saved.caret === caret && saved.to === from &&
      saved.width === pane.clientWidth && saved.height === pane.clientHeight &&
      saved.toHeight === fromHeight && saved.fromHeight === toHeight;
    apply(unchanged ? { scrollTop: saved.from } : current.viewport);
    last.current = {
      markdown, source, caret, from, to: pane.scrollTop, fromHeight, toHeight,
      width: pane.clientWidth, height: pane.clientHeight,
    };
  }

  function focusSource(editor: MarkdownEditor | null) {
    const field = ref.current;
    if (!field) return;
    const text = field.value;
    const caret = editor?.sourceOffset(text) ?? text.length;
    field.setSelectionRange(caret, caret);
    field.focus({ preventScroll: true });
    if (editor) restore(caret, viewport => {
      restoreViewport(field, viewport, pos => measureCaret(field, pos === undefined ? caret : editor.sourceOffset(text, pos)));
    });
  }

  function restoreEditor(editor: MarkdownEditor) {
    const caret = pending.current?.caret;
    if (caret !== undefined) restore(caret, viewport => editor.restoreSourceCaret(markdown, caret, viewport));
  }

  return { capture, focusSource, restoreEditor };
}
