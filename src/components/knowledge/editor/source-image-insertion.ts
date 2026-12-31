import { parseMarkdown } from "@/shared/markdown/parse";
import type { Definition, Image } from "mdast";
import { EXIT, visit } from "unist-util-visit";
import { isSharedOrEmbeddedImage, type InsertImages } from "@/lib/note-images";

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
function imagePosition(markdown: string, offset: number): number | null {
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const source = markdown.slice(bom);
  let point = Math.max(0, offset - bom);
  if (source.includes("[")) visit(parseMarkdown(source), node => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || point <= start || point >= end) return;
    // A drop on an existing picture snaps to the closer edge. A link's
    // label can hold a picture, but its destination and title cannot.
    if (node.type === "image" || node.type === "imageReference") {
      point = point - start < end - point ? start : end;
      return EXIT;
    }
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
  const trial = source.slice(0, point) + probe + source.slice(point);
  let found = false;
  visit(parseMarkdown(trial), "image", node => {
    if (node.position?.start.offset !== point || node.position.end.offset !== point + probe.length) return;
    found = true;
    return EXIT;
  });
  return found ? bom + point : null;
}

export function prepareSourceInsertion(
  field: HTMLTextAreaElement,
  change: (markdown: string) => void,
  signal: AbortSignal,
  point?: { left: number; top: number },
): InsertImages | null {
  // Cancelling the native drop also prevents the browser from moving the
  // caret. Hit-test before focus can scroll the textarea or the page.
  const hit = point && field.ownerDocument.caretPositionFromPoint?.(point.left, point.top);
  if (point && hit?.offsetNode !== field) return null;
  let previous = field.value;
  let edited = false;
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
    if (position === null || value === previous) return;
    edited = true;
    const delta = value.length - previous.length;
    // Some replacements have no beforeinput. Only follow a verifiably
    // unchanged, nonempty side. An empty suffix matches any replacement.
    if (!range && previous.length) {
      const left = position > 0 && value.startsWith(previous.slice(0, position));
      const right = position < previous.length && value.endsWith(previous.slice(position));
      if (!left && !right) position = null;
      else if (!left && position) position += delta;
      previous = value;
      return;
    }
    // The caret after a native edit is at the end of the inserted text.
    // Backspace/delete can remove text even when the old selection was empty.
    const end = field.selectionEnd - delta;
    const from = Math.min(range?.from ?? end, field.selectionStart, end);
    const to = Math.max(range?.to ?? end, end);
    if ((from === 0 && to === previous.length && previous.length > 0) || (from < position && to > position)) {
      position = null;
    } else if (from < position && value.endsWith(previous.slice(position))) {
      position += delta;
    } else if (!value.startsWith(previous.slice(0, position))) {
      position = null;
    }
    previous = value;
  }, { signal });

  return images => {
    if (!images.length || signal.aborted || !field.isConnected || field.hidden || field.disabled) return false;
    if (position === null || field.value !== previous) return false;
    const start = edited ? imagePosition(previous, position) : position;
    if (start === null) return false;
    // Keep the batch in the same heading, list item or table cell as the caret.
    const markdown = images.map(({ url, alt }) => "![" + alt + "](" + url + ")").join("");
    const atCaret = field.selectionStart === start && field.selectionEnd === start;
    field.setRangeText(markdown, start, start, atCaret ? "end" : "preserve");
    change(field.value);
    return true;
  };
}
