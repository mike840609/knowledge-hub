"use client";

import { useContext } from "react";
import { usePathname } from "next/navigation";
import { buttonClasses } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusMessage } from "@/components/ui/status-message";
import { documentIdInPath } from "@/lib/document-shortcuts";
import { DocumentPane } from "./document-pane";
import { InspectorContext } from "./inspector-context";

/**
 * One loading idiom: a skeleton shaped like the thing being fetched, plus a
 * screen-reader-only status line, because a skeleton is `aria-hidden` and on
 * its own says nothing. The three spellings this replaces — a skeleton here, a
 * `Loading documents…` paragraph there, a `Searching…` one elsewhere — meant
 * the same wait looked different depending on which region was slow.
 *
 * The document skeleton lives here rather than beside one of its callers
 * because it has several, the route's `loading.tsx` and `PageArrival` in the
 * page among them. Copied into two, they had drifted to different paddings, so
 * the page shifted as one handed over to the other.
 */
function LoadingStatus({ children }: { children: string }) {
  return <p role="status" className="sr-only">{children}</p>;
}

export function DocumentSkeleton() {
  const pathname = usePathname();
  // In a draft URL the first UUID after "drafts" identifies the source.
  const documentId = pathname && !pathname.includes("/knowledge/drafts/") && documentIdInPath(pathname);
  return (
    <>
      {/* Without scripts the streamed article stays hidden. Export checks access
          itself and serves the latest revision even on a historical address. */}
      <noscript>
        <section aria-label="Document content">
          <StatusMessage
            title="JavaScript is off"
            description="Enable JavaScript and reload to open this page."
            action={documentId && (
              <a download className={buttonClasses({ variant: "secondary", size: "lg" })} href={`/api/documents/${documentId}/export`}>
                Download latest Markdown
              </a>
            )}
          />
        </section>
      </noscript>
      <LoadingDocument />
    </>
  );
}

function LoadingDocument() {
  const inspector = useContext(InspectorContext);
  return (
    <DocumentPane
      loading
      inspectorOpen={inspector?.open}
      outline={
        <div aria-hidden="true" className="space-y-3 py-6 pr-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      }
      inspector={inspector?.open ? (
        <div aria-hidden="true" className="hidden h-full flex-col gap-3 border-l border-kh-border/70 bg-kh-bg-raised px-4 py-3 min-[1440px]:flex">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-3 h-8 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      ) : null}
    >
      <div className="kh-reading-column pb-6">
        <LoadingStatus>Loading document</LoadingStatus>
        <div aria-hidden="true">
          {/* Match the toolbar, page icon slot and single-line title in DocumentHeader. */}
          <div className="kh-skeleton-toolbar flex h-12 items-center"><Skeleton className="h-4 w-40" /></div>
          <div className="h-8" />
          <div className="mt-2 flex h-10 items-center sm:h-12"><Skeleton className="h-7 w-2/3" /></div>
          <div className="mt-1.5 flex gap-2 pb-3" data-document-meta>
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="space-y-2.5 pt-6">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      </div>
    </DocumentPane>
  );
}

const RESULT_ROW_WIDTHS = ["w-3/4", "w-2/3", "w-4/5", "w-1/2"];

/** Two-line rows, matching the shape of a quick-search hit. */
export function ResultListSkeleton() {
  return (
    <div className="space-y-2 px-3 py-2">
      <LoadingStatus>Searching</LoadingStatus>
      <div aria-hidden="true" className="space-y-3">
        {RESULT_ROW_WIDTHS.map((width, index) => (
          <div key={index} className="space-y-1.5">
            <Skeleton className={`h-4 ${width}`} />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

const NOTIFICATION_ROW_WIDTHS = ["w-3/4", "w-2/3", "w-4/5"];

/** A discussion notification: title, one line of context, then its metadata. */
export function NotificationListSkeleton() {
  return (
    <div className="space-y-3 py-3">
      <LoadingStatus>Loading comments</LoadingStatus>
      <div aria-hidden="true" className="space-y-4">
        {NOTIFICATION_ROW_WIDTHS.map((width, index) => (
          <div key={index} className="space-y-1.5">
            <Skeleton className={`h-4 ${width}`} />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** One link row: its label, then when it expires. The share dialog's list, while it loads. */
export function ShareLinksSkeleton() {
  return (
    <div className="space-y-1.5 py-2">
      <LoadingStatus>Loading links</LoadingStatus>
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-3 w-1/3" />
    </div>
  );
}

const TREE_ROWS = [
  { indent: "", width: "w-3/4" },
  { indent: "pl-4", width: "w-2/3" },
  { indent: "pl-4", width: "w-1/2" },
  { indent: "", width: "w-4/5" },
  { indent: "pl-4", width: "w-3/5" },
];

/** A source's tree while it loads: rows at the tree's own height, indented as a folder's children are. */
export function TreeSkeleton() {
  return (
    <div aria-busy="true" className="px-2 py-1">
      <LoadingStatus>Loading documents</LoadingStatus>
      <div aria-hidden="true">
        {TREE_ROWS.map((row, index) => (
          <div key={index} className={`flex h-8 items-center gap-2 ${row.indent}`}>
            <Skeleton className="h-4 w-4 shrink-0" />
            <Skeleton className={`h-3.5 ${row.width}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
