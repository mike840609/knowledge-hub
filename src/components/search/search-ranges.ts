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

// Formatting and syntax colouring split a visible word into several text nodes.
// Keep block boundaries, line breaks and omitted content as hard stops.
const INLINE = "a,b,bdi,bdo,code,del,em,i,kbd,mark,s,small,span,strong,sub,sup,u";
const OMIT = `${NOT_TEXT},[hidden],[data-continued-table] thead`;

export function termRanges(root: Node, terms: readonly string[]): Range[] {
  if (terms.length === 0) return [];
  const ranges: Range[] = [];
  const nodes: Text[] = [];
  let text = "";

  function flush() {
    if (!text) return;
    // Map increasing match offsets back to their DOM endpoints in one pass.
    let index = 0;
    let base = 0;
    let offset = 0;
    for (const segment of highlightSnippet(text, terms)) {
      const end = offset + segment.text.length;
      if (segment.match) {
        while (base + nodes[index].length <= offset) base += nodes[index++].length;
        const range = document.createRange();
        range.setStart(nodes[index], offset - base);
        while (base + nodes[index].length < end) base += nodes[index++].length;
        range.setEnd(nodes[index], end - base);
        ranges.push(range);
      }
      offset = end;
    }
    nodes.length = 0;
    text = "";
  }

  function visit(parent: Node) {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node instanceof Text) {
        // Lower-casing İ changes string length and would invalidate the offsets.
        if (node.data.toLowerCase().length !== node.length) flush();
        else if (node.length) {
          nodes.push(node);
          text += node.data;
        }
      } else if (node instanceof Element) {
        if (node.matches(OMIT)) {
          flush();
          continue;
        }
        const inline = node.matches(INLINE);
        if (!inline) flush();
        if (node.matches("details:not([open])")) {
          const summary = node.querySelector(":scope > summary");
          if (summary && !summary.matches(OMIT)) visit(summary);
        } else visit(node);
        if (!inline) flush();
      }
    }
  }

  visit(root);
  flush();
  return ranges;
}
