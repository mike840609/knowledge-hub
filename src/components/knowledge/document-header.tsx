"use client";

import { FocusSettings } from "./focus-settings";
import type { useFocusMode } from "./use-focus-mode";
import Link from "next/link";
import { type Ref, type ReactNode } from "react";
import { FileCode2, Minimize2, MessageSquare, MoveHorizontal, PanelRight } from "lucide-react";
import { toggleFullWidth, useFullWidth } from "./use-full-width";
import { useIsWide } from "./use-is-wide";
import { ActionIcon } from "@/components/actions/action-icon";
import { ActionMenuItems } from "@/components/actions/action-menu";
import { FOCUS_MODE_SHORTCUT, type Action } from "@/components/actions/action-registry";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { MenuCheckboxItem, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { ArchivedLine } from "./archived-line";
import { DocumentMeta } from "./document-meta";
import { DocumentActionsMenu, MarkdownSourceMenuItem } from "./document-actions-menu";
import { DocumentBreadcrumb, type DocumentBreadcrumbSegment } from "./document-breadcrumb";
import { useReviewEntry } from "./review-entry";

/** The editor's two views, and which is on show. */
export type MarkdownSource = { shown: boolean; disabled: boolean; reason?: string; toggle: () => void };
export type EditorActions = { status: ReactNode; image: { button: ReactNode; menuItem: ReactNode } };

export function DocumentHeader({
  breadcrumb,
  title,
  status,
  sourceStatus = "ACTIVE",
  sourceHref,
  onRestore,
  updatedAt,
  initialNow,
  revisionBanner,
  onDetailsClick,
  linkSummary,
  onLinksClick,
  onShareClick,
  readOnly,
  syncHref,
  contentOwnsTitle,
  headerRef,
  pinned = false,
  titleControl,
  editorActions,
  markdownSource,
  focusMode,
  writingTools = false,
  editHint,
  wordCount,
  showFullWidth = true,
  readOnlyReason,
  actions,
  onRunAction,
  beforeTitle,
  metaAfterTitle = false,
}: {
  titleControl?: ReactNode;
  /** The meta line is drawn by `DocumentMetaSlot` under the article's own `#` title; the header leaves it out. */
  metaAfterTitle?: boolean;
  /** Above the title: the page's icon, when there is one to show. */
  beforeTitle?: ReactNode;
  /** The editor's save status and the two placements for Insert image. */
  editorActions?: EditorActions;
  markdownSource?: MarkdownSource;
  writingTools?: boolean;
  focusMode?: ReturnType<typeof useFocusMode>;
  /** A first-visit cue that the text itself is the editor; kept in the metadata row, not the article. */
  editHint?: ReactNode;
  /** Words on the page, shown beside when it was updated, always, ahead of the edit hint (the hint is not drawn below `sm`, where both would wrap, and its going moves nothing); omitted where it is not counted. */
  wordCount?: number;
  /** The Full width setting; a header drawn beside another document page (the side peek) leaves it to that page. */
  showFullWidth?: boolean;
  readOnlyReason?: ReactNode;
  /** The page's own actions, from the one registry. Already narrowed to what this surface shows. */
  actions?: readonly Action[];
  onRunAction?: (action: Action) => void;
  breadcrumb: DocumentBreadcrumbSegment[];
  title: string;
  status: "ACTIVE" | "ARCHIVED";
  /** The state of the source the document is in, and where that source is; for `ArchivedLine`. */
  sourceStatus?: "ACTIVE" | "ARCHIVED";
  sourceHref?: string;
  /** Puts an archived document back; absent where that is not offered. */
  onRestore?: () => Promise<void>;
  updatedAt: Date;
  initialNow?: number;
  revisionBanner: { viewingNo: number; backHref: string } | null;
  onDetailsClick?: () => void;
  /** "3 backlinks" and the like; `null` when the document has no links worth announcing. */
  linkSummary?: string | null;
  /** Opens the inspector on its Links tab. */
  onLinksClick?: () => void;
  /** Opens the share-link dialog; null where sharing is not offered (share-link spec §10.1). */
  onShareClick: (() => void) | null;
  readOnly: boolean;
  /** Where a read-only folder-synced document is updated from; null for any other source. */
  syncHref: string | null;
  contentOwnsTitle: boolean;
  /** The part of the header that scrolls away; the shell watches it to know when the document is scrolled. */
  headerRef?: Ref<HTMLElement>;
  /** The header has scrolled away under the pinned breadcrumb, whose lower edge then fades the content in. */
  pinned?: boolean;
}) {

  const fullWidth = useFullWidth() ?? false;
  const review = useReviewEntry();
  const commentsUnavailable = markdownSource?.shown ? "Comments are available in the rendered editor" : undefined;
  const comments = review?.entry;
  const commentAction = commentsUnavailable ?? (comments?.open ? "Hide comments" : "Show comments");
  const commentHint = commentsUnavailable ?? (comments?.open ? "Hide comments" : !comments?.count
    ? "Comments · No comments yet" : `Comments · ${comments.awaiting} open, ${comments.count} total`);
  const hasActions = !!actions?.length && !!onRunAction;
  // Insert image lives in the menu at every width. Below `sm` Markdown source and Details join it.
  // Omit unused rows so arrow keys never stop on them. Focus mode has no menu.
  const wide = useIsWide(640);
  const roomy = focusMode?.active ? "" : "max-sm:hidden";
  return (
    <>
      {/* The location › title line and its actions stay pinned to the top of the pane on a wide screen while
          the rest of the header scrolls away. It is 48px tall, centred on the same line as the rail's and the
          explorer's first rows, so the three columns share one top edge. It sits outside <header> so that sticky is bounded by the whole
          document rather than by the header's own height. */}
      <div data-focus-mode={focusMode?.active || undefined}
        data-focus-pinned={focusMode?.pinned || undefined}
        data-pinned={pinned || undefined} className="z-10 bg-kh-bg lg:sticky lg:top-0">
      <div data-comments-suspended={markdownSource?.shown && comments?.open || undefined}
        className="kh-reading-column kh-document-toolbar flex min-h-12 min-w-0 items-center justify-between gap-1 py-2 sm:gap-3">
        {focusMode?.active
          ? <Tooltip label="Exit focus mode" shortcut={FOCUS_MODE_SHORTCUT}>
              <button type="button" aria-label="Exit focus mode" aria-keyshortcuts={FOCUS_MODE_SHORTCUT}
                className={buttonClasses({ variant: "ghost", icon: true, className: "max-lg:size-11" })}
                onPointerDown={event => event.preventDefault()} onClick={focusMode.toggle}>
                <Minimize2 className="size-4" aria-hidden="true" />
              </button>
            </Tooltip>
          : <DocumentBreadcrumb segments={breadcrumb} />}
        <div className="flex shrink-0 items-center gap-1">
          {editorActions?.status}
          {focusMode?.active && editorActions?.image.button}
          {markdownSource ? (
            <Tooltip label={markdownSource.shown ? "Show the rendered editor" : "Show Markdown source"} shortcut="Meta+/ Control+/">
              <Button type="button" variant="ghost" icon aria-label="Markdown source" aria-keyshortcuts="Meta+/ Control+/" aria-pressed={markdownSource.shown} data-pressed={markdownSource.shown}
                disabled={markdownSource.disabled} title={markdownSource.reason}
                className={`data-[pressed=true]:bg-kh-bg-hover data-[pressed=true]:text-kh-text ${roomy}`} onClick={() => markdownSource.toggle()}>
                <FileCode2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Tooltip>
          ) : null}
          {focusMode?.active && <FocusSettings focus={focusMode} writingTools={writingTools} />}
          {!focusMode?.active && <>
          {onShareClick ? (
            <Tooltip label="Share link…">
              <button
                type="button"
                onClick={onShareClick}
                aria-label="Share link…"
                className={buttonClasses({ variant: "ghost", icon: true })}
              >
                <ActionIcon name="share" className="h-4 w-4" />
              </button>
            </Tooltip>
          ) : null}
          {/* What is done to the document comes first; then the two that open something on the right,
              together and nearest to it: the discussions, and Details. */}
          {review && comments ? (
            <Tooltip label={commentHint}>
              <button
                ref={review.buttonRef}
                type="button"
                disabled={!!commentsUnavailable}
                title={commentsUnavailable}
                aria-label={`${commentAction}, ${comments.count} comments, ${comments.awaiting} open${comments.unread ? `, ${comments.unread} unread` : ""}`}
                aria-expanded={!commentsUnavailable && comments.open}
                aria-controls="owner-document-discussions"
                onPointerDown={(event) => event.preventDefault()}
                onClick={comments.toggle}
                className={buttonClasses({ variant: "ghost", icon: comments.awaiting === 0 && comments.unread === 0 })}
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                {/* The number is what awaits an answer, which is what the list opens on; none, and it is the glyph alone. */}
                {comments.awaiting > 0 ? <span aria-hidden="true">{comments.awaiting}</span> : null}
                {comments.unread > 0 ? <Badge variant="warning" aria-label={`${comments.unread} unread share comments`}>{comments.unread} new</Badge> : null}
              </button>
            </Tooltip>
          ) : review && review.entry === undefined && onShareClick && !readOnly ? (
            // The personal editor publishes its comments button after mounting.
            <span aria-hidden="true" className="size-8" />
          ) : null}
          </>}
          {onDetailsClick ? (
          <Tooltip label="Details" shortcut="Meta+I Control+I">
            <button
              type="button"
              onClick={onDetailsClick}
              aria-label="Details"
              aria-keyshortcuts="Meta+I Control+I"
              className={buttonClasses({ variant: "ghost", icon: true, className: roomy })}
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          ) : null}
          {!focusMode?.active && (hasActions || showFullWidth || focusMode || editorActions) ? (
            <DocumentActionsMenu desktopOnly={!hasActions && !focusMode && !editorActions}>
              {/* How the page is shown comes first: it changes nothing in the document. Full width is
                  hidden on a phone, so its rule is too unless Focus mode is there to keep it company. */}
              {focusMode && <MenuCheckboxItem aria-keyshortcuts={FOCUS_MODE_SHORTCUT} checked={focusMode.active} onCheckedChange={focusMode.toggle} icon={<ActionIcon name="expand" />}>Focus mode</MenuCheckboxItem>}
              {showFullWidth ? <MenuCheckboxItem className="hidden sm:flex" checked={fullWidth} onCheckedChange={toggleFullWidth} icon={<MoveHorizontal className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />}>Full width</MenuCheckboxItem> : null}
              {editorActions?.image.menuItem}
              {!wide && markdownSource ? <MarkdownSourceMenuItem source={markdownSource} /> : null}
              {!wide && onDetailsClick ? (
                <MenuItem aria-keyshortcuts="Meta+I Control+I" onClick={onDetailsClick}>
                  <PanelRight className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">Details</span>
                </MenuItem>
              ) : null}
              {hasActions && (focusMode || showFullWidth) ? <MenuSeparator className={focusMode ? undefined : "hidden sm:block"} /> : null}
              {hasActions ? <ActionMenuItems actions={actions} onRun={onRunAction} /> : null}
            </DocumentActionsMenu>
          ) : null}
        </div>
      </div>
      </div>
      <header ref={headerRef} className="group/header">
        <div className="kh-reading-column pb-3">
          {status === "ARCHIVED" || sourceStatus === "ARCHIVED" ? <ArchivedLine sourceArchived={sourceStatus === "ARCHIVED"} sourceHref={sourceHref} onRestore={onRestore} /> : null}
          {beforeTitle}
          {titleControl ? (
            <>
              {/* The field is the visible title; a heading is what assistive tech navigates by,
                  and a document whose markdown has no `#` line has no other one. When the markdown
                  does open with `#`, that heading is the only h1: a field can still be drawn over
                  it (a frontmatter title wins the resolver), so this must not add a second. */}
              {title && !contentOwnsTitle ? <h1 className="sr-only">{title}</h1> : null}
              {titleControl}
            </>
          ) : contentOwnsTitle ? null : (
            <h1 className="mt-2 break-words text-page-title sm:text-document-title font-bold tracking-tight text-kh-text" title={title}>{title}</h1>
          )}
          {/* Under the title. A page whose own text opens with `# Title` has its title in the article, so the line goes
              right under that (DocumentMetaSlot) instead of above it. */}
          {metaAfterTitle ? null : <div className="mt-1.5"><DocumentMeta initialNow={initialNow} updatedAt={updatedAt} readOnly={readOnly} syncHref={syncHref} readOnlyReason={readOnlyReason} wordCount={wordCount} editHint={editHint} linkSummary={linkSummary} onLinksClick={onLinksClick} /></div>}
          {revisionBanner ? (
            <p className="mt-2 rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-2 text-body-sm text-kh-text">
              Viewing revision {revisionBanner.viewingNo} —{" "}
              <Link href={revisionBanner.backHref} className="font-medium text-kh-link underline underline-offset-2">
                Back to current
              </Link>
            </p>
          ) : null}
        </div>
      </header>
    </>
  );
}
