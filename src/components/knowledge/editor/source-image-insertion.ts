import { parseMarkdown } from "@/shared/markdown/parse";
import type { Definition, Image, RootContent } from "mdast";
import { EXIT, visit } from "unist-util-visit";
import { isSharedOrEmbeddedImage, type ImageDropLine, type ImageDropPoint, type InsertImages } from "@/lib/note-images";
import { analyze } from "./document-analysis";
import { fallbackImageContext, imageRange, nearestImageEdge, type imageContext } from "./source-image-context";

/**
 * The rendered editor can remove pasted Markdown images and keep nearby words.
 * Only delegate when every sensitive URL is a real image destination. A second
 * address in the text, an example in code or an ordinary link must not ride along.
 */
export function onlyImageDestinations(markdown: string, offsets: readonly number[]): boolean {
  if (!markdown.includes("![") || !offsets.length) return false;
  const remaining = new Set(offsets);
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const source = markdown.slice(bom);
  const images = new Set<string>();
  const links = new Set<string>();
  const definitions = new Map<string, Definition>();
  const match = (node: Image | Definition) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (!node.url || start === undefined || end === undefined) return;
    const raw = source.slice(start, end);
    // An ambiguous or differently escaped destination is refused conservatively.
    const at = raw.indexOf(node.url);
    const offset = bom + start + at;
    if (at < 0 || !remaining.has(offset)) return;
    const before = raw.slice(0, at);
    if (!(node.type === "image" ? /\]\(\s*<?$/.test(before) : /\]:\s*<?$/.test(before))) return;
    // A short safe destination such as "/" can also be a prefix of a grant
    // in the alt text. Only the actual rejected node will be removed on paste.
    try {
      if (isSharedOrEmbeddedImage(new URL(node.url, window.location.origin))) remaining.delete(offset);
    } catch { /* Leave an invalid destination unclaimed. */ }
  };
  visit(parseMarkdown(source), node => {
    if (node.type === "image") match(node);
    if (node.type === "imageReference") images.add(node.identifier);
    if (node.type === "linkReference") links.add(node.identifier);
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
  });
  for (const [id, node] of definitions) if (images.has(id) && !links.has(id)) match(node);
  return remaining.size === 0;
}

/** Find an insertion point that produces an actual image, not a code or URL fragment. */
function imagePosition(markdown: string, offset: number, previewBlocks?: RootContent[]): number | null {
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const source = markdown.slice(bom);
  let point = Math.max(0, offset - bom);
  const block = previewBlocks?.find(({ position }) =>
    position?.start.offset !== undefined && position.end.offset !== undefined && position.start.offset <= point && point <= position.end.offset);
  if (source.includes("[") && (!previewBlocks || block)) visit(block ?? parseMarkdown(source), (node, index, parent) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || point <= start) return;
    // A drop on an existing picture snaps to the closer edge. A link's
    // label can hold a picture, but its destination and title cannot.
    if (node.type === "image" || node.type === "imageReference") {
      const next = index === undefined ? undefined : parent?.children[index + 1];
      const range = imageRange(start, end, next);
      if (point >= range.end) return;
      point = nearestImageEdge(range, point);
      return EXIT;
    }
    if (point >= end) return;
    if (node.type === "definition" || ((node.type === "link" || node.type === "linkReference")
      && point > (node.children.at(-1)?.position?.end.offset ?? start + 1))) {
      point = -1;
      return EXIT;
    }
  });
  if (point < 0) return null;
  // Use the reader's GFM grammar. In particular a bare link can absorb the
  // start of the image. Only an image at the exact probe span is valid.
  const probe = "![Image](/api/assets/probe)";
  // Keep surrounding blocks for gaps. A blank line can continue a list or
  // terminate an HTML block, which changes what happens when it is filled.
  const from = block ? source.slice(0, block.position?.start.offset).lastIndexOf("\n") + 1 : 0;
  const newline = block ? source.indexOf("\n", block.position?.end.offset) : -1;
  const trial = source.slice(from, point) + probe + source.slice(point, newline < 0 ? undefined : newline);
  let found = false;
  visit(parseMarkdown(trial), "image", node => {
    if (node.position?.start.offset !== point - from || node.position.end.offset !== point - from + probe.length) return;
    found = true;
    return EXIT;
  });
  return found ? bom + point : null;
}

function sourceHit(field: HTMLTextAreaElement, point: ImageDropPoint) {
  const hit = field.ownerDocument.caretPositionFromPoint?.(point.left, point.top);
  return hit?.offsetNode === field ? hit : null;
}

// Browsers can return an empty caret rectangle on blank lines. A drop on an existing
// image can also snap to a different offset. Measure that offset without moving focus.
function measureCaret(field: HTMLTextAreaElement, offset: number) {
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
  mirror.textContent = field.value.slice(0, offset);
  const tail = mirror.appendChild(doc.createElement("span"));
  tail.textContent = field.value.slice(offset) || "\u200b";
  doc.body.append(mirror);
  try {
    return tail.getClientRects()[0];
  } finally {
    mirror.remove();
  }
}

const sampleLimit = 2048;
type Ranges = ReturnType<typeof imageContext>;
type Preview = { start: number; end: number; blocks: RootContent[]; offset: number; position: number | null };
type Context = { text: string; ranges?: Ranges; controller: AbortController; preview?: Preview };
const contexts = new WeakMap<HTMLTextAreaElement, Context>();

// A fence, raw HTML or a reference definition can affect a completely
// different line. Look up these spans once, off the UI thread where available.
function contextFor(field: HTMLTextAreaElement) {
  const text = field.value;
  const previous = contexts.get(field);
  if (previous?.text === text) return previous;
  previous?.controller.abort();
  const context: Context = { text, controller: new AbortController() };
  contexts.set(field, context);
  // Ordinary short lines in a long list or table need no document-wide work.
  const spansLines = /[`<\t]|~~~| {4}|\]:|!\[|\[[^[\]\n]*\n|\]\([^()\n]*\n|(?:^|\n)[^\n]{1024}/;
  if (text.length <= sampleLimit || !spansLines.test(text)) {
    context.ranges = [];
  } else if (typeof Worker === "undefined") {
    context.ranges = fallbackImageContext(text);
  } else {
    const { signal } = context.controller;
    void analyze("imageContext", text, signal).then(ranges => {
      if (!signal.aborted) context.ranges = ranges ?? fallbackImageContext(text);
    });
  }
  return context;
}

export function prepareSourcePreview(field: HTMLTextAreaElement) {
  let timer: number | undefined;
  function clear() {
    window.clearTimeout(timer);
    contexts.get(field)?.controller.abort();
    contexts.delete(field);
  }
  function edited() {
    clear();
    timer = window.setTimeout(() => contextFor(field), 200);
  }
  contextFor(field);
  field.addEventListener("input", edited);
  return () => {
    field.removeEventListener("input", edited);
    clear();
  };
}

// A long list or table is one Markdown block. Never parse all its rows for
// a pointer movement. Keep nearby lines for indentation and blank separators.
function previewWindow(text: string, offset: number, ranges: Ranges) {
  if (text.length <= sampleLimit) return { start: 0, end: text.length };
  const lower = Math.max(0, offset - sampleLimit / 2);
  const upper = Math.min(text.length, offset + sampleLimit / 2);
  let start = offset, end = offset;
  for (let i = 0; i < 4; i++) {
    const before = text.slice(lower, start).lastIndexOf("\n");
    const after = text.slice(end, upper).indexOf("\n");
    start = before < 0 ? lower : lower + before;
    end = after < 0 ? upper : end + after + 1;
  }
  // A closing fence without its opener looks like a new code block. Skip
  // the clipped construct, keeping text on its far side available.
  const clipped = ranges.find(range => range.start < start && start < range.end && range.end <= offset);
  if (clipped) start = clipped.end;
  // A sample cut mid-paragraph can begin on an indented continuation.
  // Actual indented code was already excluded by the full-document ranges.
  if (start > 0) start += text.slice(start, offset).match(/^\n?(?: {4}|\t)[ \t]*/)?.[0].length ?? 0;
  return { start, end };
}

// Dragover fires repeatedly at a stationary pointer. Reuse validation, but read fresh
// screen coordinates on every event and recheck the live value when the file drops.
export function sourceDropLine(field: HTMLTextAreaElement, point: ImageDropPoint): ImageDropLine | null {
  const hit = sourceHit(field, point);
  if (!hit || field.disabled || field.hidden) return null;
  const context = contextFor(field);
  const { text, ranges } = context;
  if (!ranges) return null;
  let preview = context.preview;
  if (!preview || preview.offset !== hit.offset) {
    const range = ranges.find(({ start, end }) => start < hit.offset && hit.offset < end);
    if (range && !range.image) return null;
    const offset = range ? nearestImageEdge(range, hit.offset) : hit.offset;
    const { start, end } = previewWindow(text, offset, ranges);
    const sample = text.slice(start, end);
    if (!preview || preview.start !== start || preview.end !== end) {
      preview = { start, end, blocks: parseMarkdown(sample.replace(/^\uFEFF/, "")).children, offset: -1, position: null };
      context.preview = preview;
    }
    const position = imagePosition(sample, offset - start, preview.blocks);
    preview.position = position === null ? null : start + position;
    preview.offset = hit.offset;
  }
  if (preview.position === null) return null;
  const native = preview.position === hit.offset && hit.getClientRect?.();
  const rect = native && native.height ? native : measureCaret(field, preview.position);
  if (!rect?.height) return null;
  return { left: rect.left - 1, top: rect.top, width: 2, height: rect.height };
}

export function prepareSourceInsertion(
  field: HTMLTextAreaElement,
  change: (markdown: string) => void,
  signal: AbortSignal,
  point?: ImageDropPoint,
): InsertImages | null {
  // Cancelling the native drop also prevents the browser from moving the
  // caret. Hit-test before focus can scroll the textarea or the page.
  const hit = point && sourceHit(field, point);
  if (point && !hit) return null;
  let previous = field.value;
  let edited = false;
  const inserted: string[] = [];
  let insertedLength = 0;
  let position = imagePosition(previous, hit?.offset ?? field.selectionEnd);
  if (position === null) return null;
  field.focus({ preventScroll: true });
  if (hit) field.setSelectionRange(position, position);

  // Follow each edit, not just a diff at completion. Typing on both sides of
  // the anchor can change both the original prefix and suffix during a request.
  let selection: { from: number; to: number } | undefined;
  field.addEventListener("beforeinput", () => {
    selection = { from: field.selectionStart, to: field.selectionEnd };
  }, { signal });
  field.addEventListener("input", () => {
    const range = selection;
    selection = undefined;
    const value = field.value;
    if (position === null) return;
    const delta = value.length - previous.length;
    // The caret after a native edit is at the end of the inserted text.
    // Backspace/delete can remove text even when the old selection was empty.
    const end = field.selectionEnd - delta;
    const from = Math.min(range?.from ?? end, field.selectionStart, end);
    const to = Math.max(range?.to ?? end, end);
    const occupiedEnd = position + insertedLength;
    // Deduplication can give two adjacent occurrences identical Markdown.
    // Never follow a lookalike left behind by editing our successful subset.
    if (inserted.length && from < occupiedEnd && to > position) {
      position = null;
      return;
    }
    if (value === previous) return;
    edited = true;
    // Some replacements have no beforeinput. Only follow a verifiably
    // unchanged, nonempty side. An empty suffix matches any replacement.
    if (!range && previous.length) {
      const left = occupiedEnd > 0 && value.startsWith(previous.slice(0, occupiedEnd));
      const right = position < previous.length && value.endsWith(previous.slice(position));
      // When both sides of our span survived a deletion, an identical
      // neighbor may have slid into it. Without a range we cannot prove which.
      const ambiguous = insertedLength && delta < 0 &&
        value.startsWith(previous.slice(0, position)) && value.endsWith(previous.slice(occupiedEnd));
      if (ambiguous || (!left && !right)) position = null;
      else if (!left && position) position += delta;
      previous = value;
      return;
    }
    if ((from === 0 && to === previous.length && previous.length > 0) || (from < position && to > position)) {
      position = null;
    } else if ((from < position || (inserted.length && from === position)) && value.endsWith(previous.slice(position))) {
      position += delta;
    } else if (!value.startsWith(previous.slice(0, position))) {
      position = null;
    }
    previous = value;
  }, { signal });

  // setRangeText does not emit input. An upload in another part of this
  // same field must also move the anchors of batches still awaiting retry.
  field.addEventListener("kh:image-inserted", event => {
    if (position === null || !(event instanceof CustomEvent) || previous !== event.detail?.before) return;
    const { start } = event.detail;
    const value = field.value;
    if (start > position && start < position + insertedLength) position = null;
    else if (start < position || (start === position && inserted.length)) position += value.length - previous.length;
    previous = value;
    edited = true;
  }, { signal });

  function insertionPoint(index = 0) {
    if (signal.aborted || !field.isConnected || field.hidden || field.disabled || position === null ||
      field.value !== previous || !previous.startsWith(inserted.join(""), position) || index < 0 || index > inserted.length) return null;
    const at = position + inserted.slice(0, index).join("").length;
    const start = edited ? imagePosition(previous, at) : at;
    return inserted.length && start !== at ? null : start;
  }

  const insert: InsertImages = (images, index = 0) => {
    const start = insertionPoint(index);
    if (start === null || !images.length) return false;
    if (!inserted.length) position = start;
    // Keep the batch in the same heading, list item or table cell as the caret.
    const snippets = images.map(({ url, alt }) => "![" + alt + "](" + url + ")");
    const atCaret = field.selectionStart === start && field.selectionEnd === start;
    const before = previous;
    const text = snippets.join("");
    field.setRangeText(text, start, start, atCaret ? "end" : "preserve");
    insertedLength += text.length;
    previous = field.value;
    inserted.splice(index, 0, ...snippets);
    field.dispatchEvent(new CustomEvent("kh:image-inserted", { detail: { start, before } }));
    if (contexts.has(field)) contextFor(field);
    change(field.value);
    return true;
  };
  insert.valid = index => insertionPoint(index) !== null;
  return insert;
}
