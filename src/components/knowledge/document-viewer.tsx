import type { Plugin } from "unified";
import type { KnowledgeQueryService } from "@/modules/knowledge/application/knowledge-query-service";
import { MARKDOWN_ARTICLE } from "./markdown-article";
import { MarkdownRenderer } from "./markdown-renderer";
import { DocumentMetaSlot } from "./document-meta";
import type { RenderedLinks } from "./rendered-links";

type DocumentDetails = Awaited<ReturnType<KnowledgeQueryService["getDocument"]>>;

export function DocumentViewer({
  view,
  selectedRevision,
  links,
  metaAfterTitle = false,
  readerParser,
}: {
  view: DocumentDetails;
  selectedRevision?: DocumentDetails["currentRevision"];
  links?: RenderedLinks;
  /** The page's meta line goes right under the `#` title this document opens with (the document page; a peek draws its own header). */
  metaAfterTitle?: boolean;
  readerParser?: Plugin;
}) {
  const displayed = selectedRevision ?? view.currentRevision;
  return (
    <article tabIndex={-1} data-review-document className={MARKDOWN_ARTICLE}>
      <MarkdownRenderer readerParser={readerParser} markdown={displayed.markdown} imageSizes={displayed.imageSizes} links={links} afterTitle={metaAfterTitle ? <DocumentMetaSlot /> : undefined} />
    </article>
  );
}
