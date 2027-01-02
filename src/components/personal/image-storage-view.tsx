import { FileText, Images } from "lucide-react";
import { DocumentListLink } from "@/components/actions/document-actions";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { documentViewPath, workspaceBase } from "@/lib/hub-paths";
import { formatSize, imageCount } from "@/lib/image-figures";
import type { DocumentImages, ImageTotals } from "@/modules/sources/ports/own-image-repository";
import { UnusedImages } from "./unused-images";
import styles from "./profile.module.css";

/** What the images a person uploaded take up, which documents show the most, and deleting those nobody uses. */
export function ImageStorageView({ workspaceId, usage }: { workspaceId: string; usage: ImageTotals & { documents: readonly DocumentImages[] } }) {
  const { images, bytes, copyBytes, unused, documents } = usage;
  return (
    <div className="kh-page pb-6">
      <PageHeader location="Insights" locationHref={`${workspaceBase(workspaceId)}/profile`} title="Image storage"
        description="Images you uploaded in My Space. Those of synced folders are not stored here." />
      {images === 0 ? <EmptyState icon={Images} title="No images yet" description="Images you insert in your notes are counted here." /> : <>
        <dl className={styles.readingMetrics}>
          <div><dt>Images</dt><dd>{images}</dd></div>
          <div><dt>Space used</dt><dd>{formatSize(bytes)}{copyBytes > 0 && <span>including {formatSize(copyBytes)} of smaller copies</span>}</dd></div>
          {unused.images > 0 && <div><dt>Could be freed</dt><dd>up to {formatSize(unused.bytes)}</dd></div>}
        </dl>
        <section aria-labelledby="largest-documents" className="mt-6 border-t border-kh-border pt-6">
          <h2 id="largest-documents" className={styles.sectiontitle}>Documents that use the most</h2>
          <p className={styles.caption}>{documents.length > 0 ? "Counted are the images in each document’s current version. An image in two documents counts in both." : "No document shows an image you uploaded in its current version."}</p>
          <ul className="-mx-3 mt-3 space-y-0.5">{documents.map(document => (
            <DocumentListLink key={document.documentId} documentId={document.documentId} sourceId={document.sourceId} title={document.title} archived={document.archived}
              className="kh-focus-ring flex min-h-8 items-center gap-3 rounded-md px-3"
              href={documentViewPath({ workspaceId, sourceId: document.sourceId, documentId: document.documentId, includeArchived: document.archived })}>
              <FileText size={14} aria-hidden="true" className="shrink-0 text-kh-text-muted" />
              <span className="min-w-0 flex-1 truncate text-body font-medium text-kh-text">{document.title}</span>
              <span className="shrink-0 text-caption tabular-nums text-kh-text-muted">{document.archived ? "Archived · " : ""}{imageCount(document.images)} · {formatSize(document.bytes)}</span>
            </DocumentListLink>
          ))}</ul>
        </section>
        <section aria-labelledby="unused-images" className="mt-6 border-t border-kh-border pt-6">
          <h2 id="unused-images" className={styles.sectiontitle}>Unused images</h2>
          {unused.images > 0 ? <>
            <p className={styles.caption}>Images that nobody has used for a month and that no document, earlier version, draft or comment mentions. You see them first and choose which to delete.</p>
            <UnusedImages workspaceId={workspaceId} />
          </> : <p className={styles.caption}>None of your images has gone unused for a month.</p>}
        </section>
      </>}
    </div>
  );
}
