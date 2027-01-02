import { parseMarkdown } from "@/shared/markdown/parse";
import type { Definition, Image, RootContent } from "mdast";
import { EXIT, visit } from "unist-util-visit";
import { isSharedOrEmbeddedImage, type ImageDropLine, type ImageDropPoint, type ImagePlace, type InsertImages, type NoteImage, type SourcePoint } from "@/lib/note-images";
import { analyze } from "./document-analysis";
import { fallbackImageContext, imageRange, nearestImageEdge, type imageContext } from "./source-image-context";
import { sourceImageRow, underImageRow } from "./source-image-row";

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
  const tree = source.includes("[") && (!previewBlocks || block) ? block ?? parseMarkdown(source) : null;
  const row = tree && sourceImageRow(tree, point);
  if (row) return bom + row.end;
  if (tree) visit(tree, (node, index, parent) => {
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

/** Where an image goes, in a field whose text is still being edited. Those at one place go in by `order`. */
type Mark = { order: number; position: number; edited: boolean; lost?: () => void };
type Follower = { text: string; marks: Set<Mark>; stop: AbortController };
const followers = new WeakMap<HTMLTextAreaElement, Follower>();
let order = 0;

function forget(field: HTMLTextAreaElement, mark: Mark) {
  const follower = followers.get(field);
  if (!follower?.marks.delete(mark) || follower.marks.size) return;
  follower.stop.abort();
  followers.delete(field);
}

function lose(field: HTMLTextAreaElement, mark: Mark) {
  forget(field, mark);
  // In a task of its own, after the edit. The holder changes the page, and a microtask can run between two listeners
  // of one event: React would put the old text back before its own listener has read the new one.
  setTimeout(() => mark.lost?.());
}

/** Where a position is after an edit, or null when what was around it is gone. */
function moved(position: number, previous: string, value: string, edit: { from: number; to: number } | null) {
  const delta = value.length - previous.length;
  // Some replacements have no beforeinput. Only follow a verifiably
  // unchanged, nonempty side. An empty suffix matches any replacement.
  if (!edit) {
    if (position > 0 && value.startsWith(previous.slice(0, position))) return position;
    if (position < previous.length && value.endsWith(previous.slice(position))) return position && position + delta;
    return null;
  }
  const { from, to } = edit;
  if ((from === 0 && to === previous.length && previous.length > 0) || (from < position && to > position)) return null;
  if (from < position && value.endsWith(previous.slice(position))) return position + delta;
  return value.startsWith(previous.slice(0, position)) ? position : null;
}

// Follow each edit, not just a diff at completion. Typing on both sides of
// the anchor can change both the original prefix and suffix during a request.
function followerOf(field: HTMLTextAreaElement): Follower {
  const known = followers.get(field);
  if (known?.text === field.value) return known;
  // The text was set from outside, and nothing says where its words went.
  if (known) for (const mark of [...known.marks]) lose(field, mark);
  const follower: Follower = { text: field.value, marks: new Set(), stop: new AbortController() };
  followers.set(field, follower);
  const { signal } = follower.stop;
  let selection: { from: number; to: number } | undefined;
  field.addEventListener("beforeinput", () => {
    selection = { from: field.selectionStart, to: field.selectionEnd };
  }, { signal });
  field.addEventListener("input", () => {
    const range = selection;
    selection = undefined;
    const previous = follower.text;
    const value = field.value;
    if (value === previous) return;
    follower.text = value;
    // The caret after a native edit is at the end of the inserted text.
    // Backspace/delete can remove text even when the old selection was empty.
    const end = field.selectionEnd - (value.length - previous.length);
    const edit = range || !previous.length
      ? { from: Math.min(range?.from ?? end, field.selectionStart, end), to: Math.max(range?.to ?? end, end) }
      : null;
    for (const mark of [...follower.marks]) {
      const next = moved(mark.position, previous, value, edit);
      if (next === null) lose(field, mark);
      else Object.assign(mark, { position: next, edited: true });
    }
  }, { signal });
  return follower;
}

/** Marks at the caret, under a pointer, or where a place was in this same text. Only the last leaves caret and focus alone. */
function claimMarks(field: HTMLTextAreaElement, count: number, at?: ImageDropPoint | SourcePoint): Mark[] | null {
  const carried = at && "markdown" in at ? at : undefined;
  // Cancelling the native drop also prevents the browser from moving the
  // caret. Hit-test before focus can scroll the textarea or the page.
  const hit = at && "left" in at ? sourceHit(field, at) : undefined;
  if (hit === null || (carried && carried.markdown !== field.value)) return null;
  const position = imagePosition(field.value, carried?.offset ?? hit?.offset ?? field.selectionEnd);
  if (position === null) return null;
  if (!carried) field.focus({ preventScroll: true });
  if (hit) field.setSelectionRange(position, position);
  const { marks } = followerOf(field);
  return Array.from({ length: count }, () => {
    const added: Mark = { order: ++order, position, edited: false };
    marks.add(added);
    return added;
  });
}

/** Where an image for this mark would go in now, or null when it cannot. */
function insertionPoint(field: HTMLTextAreaElement, mark: Mark): number | null {
  const follower = followers.get(field);
  if (!follower?.marks.has(mark) || !field.isConnected || field.hidden || field.disabled || field.value !== follower.text) return null;
  return mark.edited ? imagePosition(follower.text, mark.position) : mark.position;
}

function insertAt(field: HTMLTextAreaElement, mark: Mark, images: readonly NoteImage[], change: (markdown: string) => void) {
  const start = insertionPoint(field, mark);
  if (start === null) return false;
  const follower = followers.get(field)!;
  // Keep the batch in the same heading, list item or table cell as the caret.
  const row = underImageRow(follower.text, start);
  const markdown = (row?.before ?? "") + images.map(({ url, alt }) => "![" + alt + "](" + url + ")").join("");
  const atCaret = field.selectionStart >= (row?.start ?? start) && field.selectionEnd <= start;
  field.setRangeText(markdown, start, start, atCaret ? "end" : "preserve");
  follower.text = field.value;
  for (const other of follower.marks) {
    if (other.position > start || (other.position === start && other.order > mark.order)) other.position += markdown.length;
  }
  forget(field, mark);
  // setRangeText does not emit input. Prepare the next drag just as for typing.
  if (contexts.has(field)) contextFor(field);
  change(field.value);
  return true;
}

/** Keeps the intended place for images that are stored already, and inserts them together. */
export function prepareSourceInsertion(
  field: HTMLTextAreaElement,
  change: (markdown: string) => void,
  signal: AbortSignal,
  point?: ImageDropPoint,
): InsertImages | null {
  const place = claimMarks(field, 1, point)?.[0];
  if (!place) return null;
  signal.addEventListener("abort", () => forget(field, place), { once: true });
  return images => images.length > 0 && !signal.aborted && insertAt(field, place, images, change);
}

/**
 * Places for images on their way, as `claimImagePlaces` gives them in the rendered editor. A field can hold no card, so
 * these have no element for one.
 */
export function claimSourcePlaces(
  field: HTMLTextAreaElement,
  change: (markdown: string) => void,
  count: number,
  at?: ImageDropPoint | SourcePoint,
): ImagePlace[] | null {
  return claimMarks(field, count, at)?.map(claimed => {
    const place: ImagePlace = {
      insert: image => insertAt(field, claimed, [image], change),
      gone: () => insertionPoint(field, claimed) === null,
      release: () => forget(field, claimed),
      inSource: () => {
        const follower = followers.get(field);
        return follower?.marks.has(claimed) ? { markdown: follower.text, offset: claimed.position } : null;
      },
    };
    claimed.lost = () => place.onLost?.();
    return place;
  }) ?? null;
}
