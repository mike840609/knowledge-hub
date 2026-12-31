import { fromMarkdown } from "mdast-util-from-markdown";
import type { Definition, Image } from "mdast";
import { EXIT, visit } from "unist-util-visit";
import type { InsertImages } from "@/lib/note-images";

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
    const before = raw.slice(0, at);
    if (at >= 0 && (node.type === "image" ? /\]\(\s*<?$/.test(before) : /\]:\s*<?$/.test(before))) {
      remaining.delete(bom + start + at);
    }
  };
  visit(fromMarkdown(source), node => {
    if (node.type === "image") match(node);
    if (node.type === "imageReference") images.add(node.identifier);
    if (node.type === "linkReference") links.add(node.identifier);
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
  });
  for (const [id, node] of definitions) if (images.has(id) && !links.has(id)) match(node);
  return remaining.size === 0;
}

/** A drop on the ! or brackets of an existing image must not split its syntax. */
function imageBoundary(markdown: string, offset: number): number {
  if (!markdown.includes("![")) return offset;
  const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
  const point = offset - bom;
  // Only CommonMark image offsets are needed for this synchronous hit test.
  // Reuse the composer's title parser so the full reader stays lazy.
  visit(fromMarkdown(markdown.slice(bom)), node => {
    if (node.type !== "image" && node.type !== "imageReference") return;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || point <= start || point >= end) return;
    offset = bom + (point - start < end - point ? start : end);
    return EXIT;
  });
  return offset;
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
  const original = field.value;
  let previous = original;
  let position: number | null = imageBoundary(previous, hit?.offset ?? field.selectionEnd);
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
    const start = previous === original ? position : imageBoundary(previous, position);
    // Keep the batch in the same heading, list item or table cell as the caret.
    const markdown = images.map(({ url, alt }) => "![" + alt + "](" + url + ")").join("");
    const atCaret = field.selectionStart === start && field.selectionEnd === start;
    field.setRangeText(markdown, start, start, atCaret ? "end" : "preserve");
    change(field.value);
    return true;
  };
}
