import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { revisionDiff } from "@/lib/revision-diff";

type Line = { start: number; text: string };

// A ProseMirror position includes structural tokens. Keep each line's real start, including
// within lists and code blocks, and count inline atoms as one character, just as the editor does.
function lines(input: string | ProseNode) {
  const result: Line[] = [];
  function add(text: string, start: number) {
    for (const line of text.split("\n")) {
      result.push({ text: line, start });
      start += line.length + 1;
    }
  }
  if (typeof input === "string") add(input, 0);
  else input.descendants((node, pos) => {
    if (!node.isTextblock) return;
    add(node.textBetween(0, node.content.size, "", "\uFFFC"), pos + 1);
    return false;
  });
  return result;
}

/** Anchor the selection to unchanged lines. If an endpoint's line disappeared, use the
 * nearest surviving boundary. A merge never needs to select a structural token. */
export function mergeSelection(before: string | ProseNode, after: string | ProseNode, anchor: number, head: number) {
  const old = lines(before);
  const next = lines(after);
  if (!old.length || !next.length) return null;
  const text = (rows: Line[]) => rows.map(row => row.text).join("\n");
  const diff = revisionDiff(text(old), text(next));
  function map(position: number) {
    let index = old.length - 1;
    while (index >= 0 && old[index].start > position) index--;
    if (index < 0) return next[0].start;
    for (const line of diff) {
      if (line.kind !== "same" || line.before === null || line.after === null || line.before < index + 1) continue;
      const target = next[line.after - 1];
      if (line.before !== index + 1) return target.start;
      return target.start + Math.min(position - old[index].start, target.text.length);
    }
    const last = next[next.length - 1];
    return last.start + last.text.length;
  }
  return { anchor: map(anchor), head: map(head) };
}
