// Use real marks just like the loading snippet. The read-only preview is
// keyed by document and query. Restore the exact text nodes before rescanning
// or unmounting, leaving React's links and syntax tokens in place.
export function previewHighlights(body: HTMLElement, ranges: Range[]) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const replacements = new Map<Text, { span: HTMLElement; offset: number }>();
  const marks = ranges.map(range => {
    const parts: HTMLElement[] = [];
    walker.currentNode = range.startContainer;
    do {
      const node = walker.currentNode as Text;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      if (start < end) {
        const replacement = replacements.get(node) ?? { span: document.createElement("span"), offset: 0 };
        const mark = document.createElement("mark");
        mark.className = "kh-preview-match";
        mark.textContent = node.data.slice(start, end);
        replacement.span.append(node.data.slice(replacement.offset, start), mark);
        replacement.offset = end;
        replacements.set(node, replacement);
        parts.push(mark);
      }
      if (node === range.endContainer) break;
    } while (walker.nextNode());
    return parts;
  });
  // Live ranges move when the text is replaced. Keep the original coordinates
  // for navigation into the full note and point the scroll ranges at the marks.
  const sources = ranges.map(({ startContainer, startOffset }) => ({ startContainer, startOffset }));
  for (const [node, { span, offset }] of replacements) {
    span.append(node.data.slice(offset));
    node.replaceWith(span);
  }
  marks.forEach((parts, i) => {
    ranges[i].setStartBefore(parts[0]);
    ranges[i].setEndAfter(parts[parts.length - 1]);
  });
  let active: HTMLElement[] = [];
  return {
    ranges,
    sources,
    select(index: number) {
      for (const part of active) part.removeAttribute("data-current");
      active = marks[index] ?? [];
      for (const part of active) part.setAttribute("data-current", "");
    },
    clear() {
      for (const [node, { span }] of replacements) span.replaceWith(node);
    },
  };
}
