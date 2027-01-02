// Measure the real wrapping without moving the selection. WebKit can report a
// textarea hit relative to the first visible line instead of the whole value.
function withSourceLines<T>(field: HTMLTextAreaElement, read: (lineAt: (offset: number) => DOMRect) => T) {
  const doc = field.ownerDocument;
  const style = getComputedStyle(field);
  const box = field.getBoundingClientRect();
  const mirror = doc.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed", visibility: "hidden", pointerEvents: "none", boxSizing: "border-box",
    left: box.left + field.clientLeft - field.scrollLeft + "px", top: box.top + field.clientTop - field.scrollTop + "px",
    width: field.clientWidth + "px", padding: style.padding, font: style.font, lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing, tabSize: style.tabSize, whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap,
  });
  // A one-character range has a rectangle even on empty lines and at the end.
  const text = mirror.appendChild(doc.createTextNode(field.value + "\u200b"));
  const range = doc.createRange();
  doc.body.append(mirror);
  try {
    return read(offset => {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      return range.getBoundingClientRect();
    });
  } finally {
    mirror.remove();
  }
}

export function measureCaret(field: HTMLTextAreaElement, offset: number) {
  return withSourceLines(field, lineAt => lineAt(offset));
}

type Line = { top: number; bottom: number };
type Point = { left: number; top: number };
export type Viewport = { scrollTop: number; anchor?: { top: number; position?: number } };

function visibleBottom(bounds: DOMRect) {
  const visible = window.visualViewport;
  return Math.min(bounds.bottom, visible ? visible.offsetTop + visible.height : window.innerHeight);
}

// The caret can be many screens away after a scroll without a click. Keep it for editing,
// but use a separate text position in the middle of the visible page to hold the reader's place.
export function captureViewport(
  surface: HTMLElement,
  caret: number,
  lineAt: (position: number) => Line,
  positionAt: (point: Point) => number | undefined,
): Viewport {
  const pane = surface.closest<HTMLElement>(".kh-document-pane");
  if (!pane) return { scrollTop: 0 };
  const { scrollTop } = pane;
  const bounds = pane.getBoundingClientRect();
  const box = surface.getBoundingClientRect();
  const top = Math.max(bounds.top, pane.querySelector(".kh-document-toolbar, .kh-fade-below")?.getBoundingClientRect().bottom ?? 0);
  const bottom = visibleBottom(bounds);
  const line = lineAt(caret);
  if (line.top >= top && line.bottom <= bottom && line.bottom > line.top) {
    return { scrollTop, anchor: { top: line.top } };
  }
  if (!scrollTop || box.bottom <= top || box.top >= bottom) return { scrollTop };
  const y = Math.max(top, box.top, Math.min((bounds.top + bottom) / 2, box.bottom - 1));
  const position = positionAt({ left: box.left + box.width / 2, top: y });
  if (position === undefined) return { scrollTop };
  return { scrollTop, anchor: { top: lineAt(position).top, position } };
}

export function restoreViewport(surface: HTMLElement, viewport: Viewport, lineAt: (position?: number) => Line) {
  const pane = surface.closest<HTMLElement>(".kh-document-pane");
  if (!pane) return;
  const { anchor, scrollTop } = viewport;
  if (!anchor) {
    pane.scrollTop = scrollTop;
    return;
  }
  const line = lineAt(anchor.position);
  // Keep the beginning of a note in view unless a visible caret would be lost
  // (for example, when Markdown expands a large gap between paragraphs).
  if (!scrollTop && line.bottom <= visibleBottom(pane.getBoundingClientRect())) pane.scrollTop = 0;
  else pane.scrollTop += line.top - anchor.top;
}

export function sourceViewport(field: HTMLTextAreaElement, caret: number) {
  return withSourceLines(field, lineAt => captureViewport(field, caret, lineAt, ({ top }) => {
    // Locate the visible line in the same layout used for the caret, including soft wraps.
    let start = 0, end = field.value.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (lineAt(middle).bottom < top) start = middle + 1;
      else end = middle;
    }
    return start;
  }));
}
