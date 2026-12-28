import { CALLOUT_KINDS } from "@/shared/markdown/remark-callouts";

const NO_CUT = { start: false, end: false };

/**
 * A run of non-space ASCII at a cut edge is a word or Markdown token sliced in half ("ems", "k](http").
 * CJK text has no spaces, so the run stops at the first non-ASCII character and a character cut is kept.
 */
const PARTIAL_LEADING = /^[\x21-\x7E]+\s*/;
const PARTIAL_TRAILING = /\s*[\x21-\x7E]+$/;
/** What is left of a task box ("- [ ] ") once the word before the cut is gone. */
const PARTIAL_TASK_BOX = /^(?:\[[ xX])?\]\s+/;

/** A callout's marker: after its quote mark, or first in an excerpt whose cut took the mark. */
const CALLOUT = `\\[!(?:${CALLOUT_KINDS.join("|")})\\][ \\t]*(?:\\r?\\n|$)`;
const CALLOUT_MARKER = new RegExp(`^[ \\t]*(?:>[ \\t]*)+${CALLOUT}`, "gim");
const CUT_CALLOUT_MARKER = new RegExp(`^\\s*${CALLOUT}`, "i");
/**
 * The tags the reader builds itself (`remark-known-html.ts`, `remark-html-subset.ts`), which nobody reads as
 * text; any other `<…>` is text there and here. First group: code, where a tag is content. Second: a tag
 * that breaks the line, so it leaves a space; the rest stand inside a word (`H<sub>2</sub>O`).
 */
const READER_TAG = /(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2|(?![\s\S]))|`[^`\n]*`)|(<(?:br\s*\/?|details(?: open)?|\/details|\/?summary)>)|<(?:\/?(?:u|sub|sup|kbd|mark)|mark data-kh-format="[a-z -]*"|a href="[^"\n]*"|\/a)>/gim;
const DIAGRAM = /^[ \t]*(`{3,}|~{3,})mermaid\b[^\n]*\n([\s\S]*?)(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gim;

/** Turn a short Markdown excerpt into readable search-result copy, marking where it was cut from a longer body.
 * A diagram's source is dropped unless one of `terms` is in it: then it is why the page was found. */
export function plainSearchSnippet(markdown: string, clipped: { start: boolean; end: boolean } = NO_CUT, terms: readonly string[] = []): string {
  const body = clipped.start ? markdown.replace(PARTIAL_LEADING, "").replace(PARTIAL_TASK_BOX, "").replace(CUT_CALLOUT_MARKER, "") : markdown;
  let cutInDiagram = false;
  let text = body
    .replace(DIAGRAM, (block: string, _fence: string, source: string, at: number) => {
      if (terms.some(term => source.toLowerCase().includes(term.toLowerCase()))) return block;
      cutInDiagram = at + block.length === body.length;
      return " ";
    })
    .replace(CALLOUT_MARKER, "")
    .replace(READER_TAG, (_match, code?: string, _fence?: string, block?: string) => code ?? (block ? " " : ""))
    // A block link's target is an HTML comment beside its block; it is not part of the prose.
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^﻿?(?:[ \t]*\r?\n)*#\s+[^\r\n]*(?:\r?\n|$)/, "")
    // A fence's line is syntax, its language included; the code between two of them is content.
    .replace(/^[ \t]*(?:`{3,}|~{3,})[^`\r\n]*$/gm, " ")
    // A rule, or the row of dashes under a table's header.
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/!\[[^\]]*(?:\][^\s]*)?$/g, " ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]*)\]?$/g, "$2")
    .replace(/\[\[([^\]]*)\]?$/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*$/g, "$1")
    .replace(/\]\]/g, "")
    .replace(/(^|\n)\s{0,3}(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?)/g, "$1")
    .replace(/[*`~]/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Where the cut fell inside a dropped diagram, the words before it are whole.
  if (clipped.end && !cutInDiagram) text = text.replace(PARTIAL_TRAILING, "");
  if (!text) return "";
  return `${clipped.start ? "…" : ""}${text}${clipped.end ? "…" : ""}`;
}
