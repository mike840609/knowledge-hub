import { Children, isValidElement, type ReactNode } from "react";
import type { Plugin } from "unified";
import { remarkCallouts } from "@/shared/markdown/remark-callouts";
import { remarkHtmlSubset } from "@/shared/markdown/remark-html-subset";
import { codeHighlightPlugins, rehypeCodeHighlight } from "./code-highlight";
import { diagramHintId, estimateDiagramHeight } from "./diagram-estimate";
import { CodeBlock } from "./code-block";
import { MarkdownBase } from "./markdown-base";
import type { ImageSizes } from "@/lib/image-sizes";
import type { SharedImages } from "@/lib/note-images";
import { MermaidBlock } from "./mermaid-block";
import type { RenderedLinks } from "./rendered-links";

type CodeProps = { children?: ReactNode; className?: string; "data-lines"?: number; "data-large-diagram"?: string };

/**
 * The language a `<pre>`'s fence names, as written (`language-x` on its `<code>`), and the lines
 * `rehypeCodeLines` counted. The reader does not guess a language.
 */
function codeOf(children: ReactNode): { language?: string; lines: number; text?: string; large?: boolean } {
  const code = Children.toArray(children).find((child) => isValidElement<CodeProps>(child));
  if (!isValidElement<CodeProps>(code)) return { lines: 0 };
  const language = (code.props.className ?? "").split(/\s+/).find((name) => name.startsWith("language-"))?.slice("language-".length);
  return { large: !!code.props["data-large-diagram"], text: typeof code.props.children === "string" ? code.props.children : undefined, language: language || undefined, lines: Number(code.props["data-lines"]) || 0 };
}

function ReadingPre({ children }: { children?: ReactNode }) {
  const { language, lines, text, large } = codeOf(children);
  const block = <CodeBlock language={language} lines={lines}>{children}</CodeBlock>;
  if (language !== "mermaid") return block;
  const hint = text && text.length <= 10001 ? { id: diagramHintId(text), height: estimateDiagramHeight(text) } : undefined;
  return <MermaidBlock hint={hint} large={large}>{block}</MermaidBlock>;
}

// Hovering through search results should never start Mermaid layout. Keep
// the source searchable and copyable, without a second vertical scroll area.
function PreviewPre({ children }: { children?: ReactNode }) {
  return <CodeBlock language={codeOf(children).language}>{children}</CodeBlock>;
}

const readerRemarkPlugins = [remarkCallouts, remarkHtmlSubset];

/**
 * Markdown as the reader and a shared page show it: the product's typesetting (`MarkdownBase`),
 * with fenced code coloured (`code-highlight.ts`), each block labelled with its language, a button to copy it, a long one collapsed (`code-block.tsx`), a `mermaid` block drawn as its diagram (`mermaid-block.tsx`), `> [!NOTE]` and
 * its kin drawn as callouts, and a small subset of HTML drawn as what it means.
 *
 * Not for the composer, which is a client component and must not carry the highlighter: it uses
 * `MarkdownBase`. `links` and `unresolvedAsText` are as there — a document link's shared page
 * passes no links, a folder page only those that land inside the folder.
 */
export function MarkdownRenderer({ markdown, links, afterTitle, unresolvedAsText, sharedImages, imageSizes, quickPreview = false, readerParser }: {
  markdown: string;
  links?: RenderedLinks;
  afterTitle?: ReactNode;
  unresolvedAsText?: boolean;
  sharedImages?: SharedImages;
  imageSizes?: ImageSizes;
  quickPreview?: boolean;
  readerParser?: Plugin;
}) {
  return <MarkdownBase
    markdown={markdown}
    links={links}
    unresolvedAsText={unresolvedAsText}
    sharedImages={sharedImages}
    imageSizes={imageSizes}
    remarkPlugins={readerParser ? [readerParser, ...readerRemarkPlugins] : readerRemarkPlugins}
    rehypePlugins={quickPreview ? [[rehypeCodeHighlight, { maxBlockChars: 1800, maxDocumentChars: 3600 }]] : codeHighlightPlugins}
    pre={quickPreview ? PreviewPre : ReadingPre}
    afterTitle={afterTitle}
  />;
}
