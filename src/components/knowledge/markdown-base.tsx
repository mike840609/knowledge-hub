import Link from "next/link";
import { useCallback, type AnchorHTMLAttributes, type ComponentProps, type ComponentType, type DetailedHTMLProps, type ReactNode } from "react";
import { ReaderParagraphs, type ParagraphRun } from "./reader-paragraphs";
import { MarkdownTable } from "./markdown-table";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Element, Root } from "hast";
import type { PluggableList } from "unified";
import { ExternalLink } from "lucide-react";
import { parseDocumentHref } from "@/modules/knowledge/domain/document-links";
import { linkLookupKey } from "@/modules/knowledge/domain/link-graph";
import { isDocumentWikiTarget } from "@/modules/knowledge/domain/link-resolution";
import { headingSlug } from "@/shared/markdown/heading-slug";
import { remarkHeadingIds } from "@/shared/markdown/remark-heading-ids";
import { remarkKnownHtml } from "@/shared/markdown/remark-known-html";
import { remarkReviewPaths } from "@/shared/markdown/remark-review-paths";
import { parseImageLayout, remarkImageLayout } from "@/shared/markdown/image-layout";
import { imageRowSize, remarkImageRow, ROW_PROPERTY } from "@/shared/markdown/image-row";
import { remarkBlockLinks } from "@/shared/markdown/remark-block-links";
import { markdownOpensWithHeading } from "@/lib/markdown-title";
import type { ImageSizes } from "@/lib/image-sizes";
import { imageAssetId, imageSource, type SharedImages } from "@/lib/note-images";
import { MarkdownQuote } from "./markdown-callout";
import { MarkdownDetails, MarkdownKbd, MarkdownMark, MarkdownSummary } from "./markdown-html";
import { ScrollablePre } from "./scrollable-pre";
import { DocumentPreviewLink } from "./document-preview-link";
import { ARTICLE } from "./article-images";
import { LinkedImageScope, MarkdownImage } from "./markdown-image";
import { MARKDOWN_PROSE } from "./markdown-prose";
import type { RenderedLinks } from "./rendered-links";
import { remarkKnowledgeLinks, WIKILINK_ANCHOR, WIKILINK_FRAGMENT, WIKILINK_TARGET } from "./remark-knowledge-links";
import { isWrittenAddress, WRITTEN_ADDRESS_CLASS } from "./written-address";

/** At module scope, so a client re-render keeps each table (its sideways scroll, its focus); and without react-markdown's
 * `node`, so the hast subtree is not serialised into the RSC payload. */
const ReaderTable = ({ children, id }: { children?: ReactNode; id?: string }) => <MarkdownTable id={id}>{children}</MarkdownTable>;

// React can stream a long list of siblings as one insertion script per block.
// Group the finished tree (including its inter-block whitespace) so the reader
// and editor don't compete with thousands of DOM insertions on a direct visit.
// The group is a keyed fragment. It adds no element to the page.
const GROUP = "kh-reader-group";
type Group = Element & { data?: { paragraphs?: ParagraphRun } };
function ReaderGroup({ children, node }: { children?: ReactNode; node?: Group }) {
  const paragraphs = node?.data?.paragraphs;
  return paragraphs ? <ReaderParagraphs {...paragraphs} /> : children;
}
const groupComponents = { [GROUP]: ReaderGroup };

// Inspect the final, transformed tree. Keep the ordinary elements for any
// link, block ID, rich text, HTML, non-sequential review path or odd separator.
function paragraphRun(nodes: Root["children"], start: number): ParagraphRun | undefined {
  let first = 0;
  const lines: string[] = [];
  for (let i = start; i < nodes.length && lines.length < 128; i += 2) {
    const p = nodes[i];
    const separator = nodes[i + 1];
    if (p.type !== "element" || p.tagName !== "p" || Object.keys(p.properties).length !== 1 ||
      p.children.length !== 1 || p.children[0].type !== "text" ||
      (separator && (separator.type !== "text" || separator.value !== "\n"))) break;
    const path = p.properties["data-review-path"];
    if (!lines.length) first = Number(path);
    if (!Number.isSafeInteger(first) || path !== String(first + lines.length)) break;
    lines.push(p.children[0].value);
  }
  if (lines.length < 16) return;
  return { first, lines, trailing: start + 2 * lines.length <= nodes.length };
}

function rehypeReaderGroups() {
  return (root: Root) => {
    const nodes = root.children;
    if (nodes.length < 256 || !nodes.every(node => node.type !== "doctype")) return;
    const groups: Group[] = [];
    for (let start = 0; start < nodes.length;) {
      const paragraphs = paragraphRun(nodes, start);
      if (paragraphs) {
        groups.push({ type: "element", tagName: GROUP, properties: {}, children: [], data: { paragraphs } });
        start += paragraphs.lines.length * 2;
      } else {
        // Usually 16 blocks and the newlines between them.
        groups.push({ type: "element", tagName: GROUP, properties: {}, children: nodes.slice(start, start + 32) });
        start += 32;
      }
    }
    root.children = groups;
  };
}

function isExternalHref(href: string): boolean {
  return href.startsWith("http://") || href.startsWith("https://") || href.startsWith("//");
}

/**
 * A document may be written in a language other than the interface's. Mark the
 * rendered prose so a screen reader uses the document's pronunciation rules,
 * not English ones; a mostly-English document with a Chinese quotation keeps
 * the English default.
 */
function contentLanguage(markdown: string): string | undefined {
  let count = 0;
  const cjk = /[\u3400-\u9fff]/g;
  while (cjk.test(markdown)) if (++count === 20) return "zh";
  return undefined;
}

type AnchorProps = DetailedHTMLProps<AnchorHTMLAttributes<HTMLAnchorElement>, HTMLAnchorElement> & {
  [WIKILINK_TARGET]?: string;
  [WIKILINK_FRAGMENT]?: string;
  [WIKILINK_ANCHOR]?: string;
};

/**
 * A link in prose: the text's colour and weight, told apart by its underline (and an external one by its glyph), so a
 * link does not pull the eye out of a paragraph (reader typography spec, 2026-12-10, §6). The editor's `.kh-editor a`
 * rule in globals.css matches it.
 */
export const PROSE_LINK_CLASS =
  "rounded-md text-inherit underline decoration-kh-text-muted underline-offset-2 hover:decoration-kh-text kh-focus-ring";

const INTERNAL_LINK_CLASS = PROSE_LINK_CLASS;

/**
 * A link to a document that is not there. Dashed rather than absent, so the
 * reader can see that something was meant to be linked here; a tooltip says
 * what, and assistive technology gets the same in words.
 *
 * For someone who may write here it is also the way to make the document
 * (`createHref`, from `createLinksFor`): a real link to the new-document page,
 * so it can be reached by keyboard and opened in a new tab like any other.
 */
function UnresolvedLink({ children, what, createHref }: { children: React.ReactNode; what: string; createHref?: string }) {
  if (createHref) {
    return (
      <Link
        href={createHref}
        prefetch={false}
        data-unresolved-link
        data-create-link
        title={`${what}. Create it.`}
        className="cursor-pointer rounded-sm border-b border-dashed border-kh-text-muted text-kh-text-secondary hover:border-kh-link hover:text-kh-link kh-focus-ring"
      >
        {children}
        <span className="sr-only"> (no matching document; create it)</span>
      </Link>
    );
  }
  return (
    <span data-unresolved-link title={what} className="cursor-help border-b border-dashed border-kh-text-muted text-kh-text-secondary">
      {children}
      <span className="sr-only"> (no matching document)</span>
    </span>
  );
}

/** A link to another document, inside the workspace the reader is in. */
function DocumentLink({
  target,
  fragment,
  children,
}: {
  target: { basePath: string; title: string; ambiguousWith: number; documentId?: string };
  fragment: string | null;
  children: React.ReactNode;
}) {
  const hash = fragment === null || fragment === "" ? "" : `#${encodeURIComponent(fragment)}`;
  const shared = target.ambiguousWith > 0 ? `${target.ambiguousWith} other document${target.ambiguousWith === 1 ? "" : "s"} share this name` : undefined;
  if (target.documentId) return <DocumentPreviewLink documentId={target.documentId} href={`${target.basePath}${hash}`} title={target.title} note={shared} className={INTERNAL_LINK_CLASS}>{children}</DocumentPreviewLink>;
  return (
    // Not prefetched: the renderer does not know which document it is in, and a
    // link to the page it is on (`[[This page's own title]]`) prefetched from
    // itself is the hazard the tree avoids — see LocalGraph. A click still
    // fetches the page; only the speculative fetch is given up.
    <Link href={`${target.basePath}${hash}`} prefetch={false} title={shared ?? target.title} className={INTERNAL_LINK_CLASS}>
      {children}
    </Link>
  );
}

/**
 * `unresolvedAsText`: a link that `links` does not resolve reads as its text, exactly as with no
 * `links` at all. A shared folder page is given only the links that land inside the folder, and
 * must not tell a link that leaves it from one that goes nowhere (folder share spec §5).
 */
export function MarkdownAnchor({ links, unresolvedAsText = false, ...props }: AnchorProps & { links?: RenderedLinks; unresolvedAsText?: boolean }) {
  const wikiTarget = props[WIKILINK_TARGET];
  const anchor = props[WIKILINK_ANCHOR];
  const { children } = props;

  // [[#Heading]]: a link within this page.
  if (anchor !== undefined) {
    return (
      <a href={`#${encodeURIComponent(anchor)}`} className={INTERNAL_LINK_CLASS}>
        {children}
      </a>
    );
  }

  // [[Target]] and friends. Without resolutions — a shared page, where the
  // reader has no access to the workspace — it is just its text.
  if (wikiTarget !== undefined) {
    if (!links) return <span>{children}</span>;
    const resolved = links[linkLookupKey("WIKI", wikiTarget)];
    if (!resolved || resolved.status === "UNRESOLVED") {
      if (unresolvedAsText) return <span>{children}</span>;
      return (
        <UnresolvedLink
          what={isDocumentWikiTarget(wikiTarget) ? "The linked page is not in this workspace" : `No document titled “${wikiTarget}” in this workspace`}
          createHref={resolved?.status === "UNRESOLVED" ? resolved.createHref : undefined}
        >
          {children}
        </UnresolvedLink>
      );
    }
    const fragment = props[WIKILINK_FRAGMENT];
    return (
      <DocumentLink target={resolved} fragment={fragment === undefined ? null : headingSlug(fragment)}>
        {children}
      </DocumentLink>
    );
  }

  // [text](../other.md): a relative link to a Markdown file is a link to a document.
  const document = props.href ? parseDocumentHref(props.href) : null;
  if (document) {
    if (!links) return <span>{children}</span>;
    const resolved = links[linkLookupKey("PATH", document.target)];
    if (!resolved || resolved.status === "UNRESOLVED") {
      if (unresolvedAsText) return <span>{children}</span>;
      return <UnresolvedLink what={`No document at “${document.target}” in this source`}>{children}</UnresolvedLink>;
    }
    return (
      <DocumentLink target={resolved} fragment={document.fragment}>
        {children}
      </DocumentLink>
    );
  }

  return <MarkdownLink {...props} />;
}

function MarkdownLink(props: DetailedHTMLProps<AnchorHTMLAttributes<HTMLAnchorElement>, HTMLAnchorElement>) {
  const { href, children, ...rest } = props;
  // react-markdown hands every component its syntax node; spread on, it is a `node="[object Object]"` attribute.
  delete (rest as { node?: unknown }).node;
  if (href && isExternalHref(href)) {
    return (
      <a
        {...rest}
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className={isWrittenAddress(children) ? `${PROSE_LINK_CLASS} ${WRITTEN_ADDRESS_CLASS}` : PROSE_LINK_CLASS}
      >
        {children}
        <ExternalLink className="ml-0.5 inline h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <a
      {...rest}
      href={href}
      className={PROSE_LINK_CLASS}
    >
      {children}
    </a>
  );
}

/**
 * Markdown as this product typesets it, and nothing else: no colour in the code, no copy button.
 *
 * That is deliberate. The composer shows this while its editor loads, and it must look like the
 * editor it stands in for, whose code blocks are plain; and the composer is a client component,
 * so what this file imports goes to the browser. Lowlight and its grammars would be a large
 * addition to what the composer sends for nothing it shows, so they are not imported here. The
 * reader's renderer (`markdown-renderer.tsx`) is this plus both, through `rehypePlugins` and `pre`.
 * `tests/unit/composer-bundle.test.ts` holds the line.
 *
 * `links` says where each `[[wikilink]]` and relative `.md` link goes. Without
 * it — a shared page, or anywhere the reader is not in the workspace — those
 * read as plain text rather than as links into content the reader may not
 * have, and nothing is looked up. `unresolvedAsText` reads a link `links` does
 * not resolve the same way (see `MarkdownAnchor`).
 */
export function MarkdownBase({
  markdown,
  links,
  sharedImages,
  imageSizes,
  unresolvedAsText,
  fragmentLinksOnly = false,
  remarkPlugins = [],
  rehypePlugins,
  pre = ScrollablePre,
  afterTitle,
}: {
  markdown: string;
  links?: RenderedLinks;
  sharedImages?: SharedImages;
  /** The uploads this page can offer in a size that fits. Any other image loads as it is. */
  imageSizes?: ImageSizes;
  unresolvedAsText?: boolean;
  /** In a browser-only workspace, allow local fragments and resolved wikilinks, never fetched media or raw URLs. */
  fragmentLinksOnly?: boolean;
  /** Run after this file's own: what the reader shows and the editor does not (callouts). */
  remarkPlugins?: PluggableList;
  rehypePlugins?: PluggableList;
  /** How a code block is drawn; `ScrollablePre` unless the caller has more to put in it. */
  pre?: ComponentType<{ children?: ReactNode }>;
  /** Drawn right after the `#` heading the document opens with, when it opens with one; it is no block, so carries no review path. */
  afterTitle?: ReactNode;
}) {
  const titleLine = afterTitle && markdownOpensWithHeading(markdown) ? markdown.slice(0, markdown.search(/\S/)).split("\n").length : 0;
  // One component while the page shows this document. A new one with every render would take the open viewer and the
  // focus away from a picture whenever the page around it is drawn again, as a peek is when its title scrolls away.
  const picture = useCallback(({ src, alt, title, node }: ComponentProps<"img"> & ExtraProps) => (
    <MarkdownImage src={!fragmentLinksOnly && typeof src === "string" ? imageSource(src, sharedImages) : undefined}
      alt={alt} title={title} layout={parseImageLayout(node?.properties["data-kh-layout"])}
      size={typeof src === "string" ? imageSizes?.[imageAssetId(src) ?? ""] : undefined}
      row={imageRowSize(Number(node?.properties[ROW_PROPERTY]))} />
  ), [fragmentLinksOnly, sharedImages, imageSizes]);
  return (
    <div className={`${ARTICLE} ${MARKDOWN_PROSE}`} lang={contentLanguage(markdown)}>
      <ReactMarkdown
        // Record review paths after removing block metadata, as the server does in projectReviewBlocks.
        remarkPlugins={[remarkGfm, remarkBlockLinks, remarkImageLayout, remarkImageRow, remarkReviewPaths, remarkHeadingIds, remarkKnowledgeLinks, remarkKnownHtml, ...remarkPlugins]}
        rehypePlugins={[...(rehypePlugins ?? []), rehypeReaderGroups]}
        components={{
          ...groupComponents,
          a: (props: AnchorProps) => {
            // remarkKnowledgeLinks marks wiki targets with "#". Only the local resolver supplies their destination.
            if (fragmentLinksOnly && !props.href?.startsWith("#")) return <span>{props.children}</span>;
            return <LinkedImageScope><MarkdownAnchor {...props} links={links} unresolvedAsText={unresolvedAsText} /></LinkedImageScope>;
          },
          // Image URL policy (issue #20, see markdown-image-policy.ts):
          // default-deny remote images — only relative Knowledge Hub asset
          // URLs and same-origin absolute URLs render via MarkdownImage;
          // arbitrary http(s) (incl. protocol-relative //), data:, and other
          // schemes render a safe blocked placeholder and never reach <img>.
          // Links (MarkdownLink above) are unaffected by design: clicking a
          // link is explicit user action, <img> fetches automatically.
          img: picture,
          // GFM's task checkbox is disabled server-side and replaced by a real button when the
          // editor hydrates. Before that it is still an input a screen reader meets, so name it.
          input: ({ node, type = "text", checked, ...props }: ComponentProps<"input"> & ExtraProps) => {
            // Raw HTML is not part of the reader subset; the only input Markdown produces is GFM's to-do box.
            void node;
            return type === "checkbox"
              ? <input {...props} type="checkbox" checked={Boolean(checked)} disabled aria-label={checked ? "Completed task" : "Incomplete task"} />
              : null;
          },
          table: ReaderTable,
          blockquote: MarkdownQuote,
          details: MarkdownDetails,
          summary: MarkdownSummary,
          kbd: MarkdownKbd,
          mark: MarkdownMark,
          pre,
          ...(titleLine ? { h1: ({ node, ...props }: ComponentProps<"h1"> & ExtraProps) => <><h1 {...props} />{node?.position?.start.line === titleLine ? afterTitle : null}</> } : {}),
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
