import { NOT_TEXT } from "@/components/knowledge/not-text";
import { highlightSnippet } from "@/modules/knowledge/domain/search-query";

/**
 * Centres the first match that is laid out (not in `display: none` text) by the match's own box, not its
 * paragraph's: a paragraph taller than the pane would put the term out of view. With none, the top.
 */
export function scrollToFirstShown(body: HTMLElement, ranges: readonly Range[]): void {
  const range = ranges.find((candidate) => typeof candidate.getClientRects === "function" && candidate.getClientRects().length > 0);
  if (!range) {
    body.scrollTop = 0;
    return;
  }
  const box = range.getBoundingClientRect();
  const pane = body.getBoundingClientRect();
  const scroller = range.startContainer.parentElement?.closest<HTMLElement>('.kh-markdown-table, [data-code-block] [role="region"]');
  if (scroller && scroller.scrollWidth > scroller.clientWidth) {
    const bounds = scroller.getBoundingClientRect();
    if (box.left < bounds.left || box.right > bounds.right) {
      scroller.scrollLeft += box.left - bounds.left - Math.max(0, (scroller.clientWidth - box.width) / 2);
    }
  }
  body.scrollTop += box.top - pane.top - (body.clientHeight - box.height) / 2;
}

/** Text a reader sees: not screen-reader-only or hidden text, nor the body of a closed `<details>`. */
function visible(node: Node): boolean {
  const parent = node.parentElement;
  if (!parent) return true;
  if (parent.closest(`${NOT_TEXT},[data-continued-table] thead`)) return false;
  return !(parent.closest("details:not([open])") && !parent.closest("summary"));
}

/** Every visible match of the terms in the rendered text, matched as the result snippets are (`highlightSnippet`). */
export function termRanges(root: Node, terms: readonly string[]): Range[] {
  if (terms.length === 0) return [];
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (visible(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    // `highlightSnippet` finds matches in the lower-cased text; where lower-casing changes the length (İ),
    // its offsets would mark the wrong characters, so such a text is left unmarked.
    if (text.toLowerCase().length !== text.length) continue;
    let offset = 0;
    for (const segment of highlightSnippet(text, terms)) {
      if (segment.match) {
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + segment.text.length);
        ranges.push(range);
      }
      offset += segment.text.length;
    }
  }
  return ranges;
}
