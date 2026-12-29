import { cache } from "react";
import type { Root } from "mdast";
import type { Processor } from "unified";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { extractOutline } from "@/shared/markdown/outline";
import { parseMarkdown } from "@/shared/markdown/parse";

// Only this server render and only identical text. Each service still fetches
// the revision it authorized. A concurrent save or a shortened stand-in can
// therefore never pick up the wrong tree. Nothing is cached between requests.
const reading = cache((markdown: string) => {
  let tree: Root | undefined;
  return {
    read: () => tree ??= parseMarkdown(markdown),
    // With no earlier outline or links, let react-markdown parse as usual.
    copy: () => tree && structuredClone(tree),
  };
});

export function readerOutline(markdown: string) {
  return extractOutline(markdown, readerTree);
}

export function readerLinks(markdown: string) {
  return extractDocumentLinks(markdown, readerTree);
}

/** Reuse only the parse. All reader transforms, URL checks and components still run. */
export function remarkReaderParse(this: Processor) {
  const parse = this.parser!;
  this.parser = (text, file) => reading(text).copy() ?? parse(text, file);
}

/** For read-only projections. Transforms must work on a copy. */
export function readerTree(markdown: string) {
  return reading(markdown).read();
}
