"use client";

import { documentPath, draftPath, workspacePath } from "@/lib/hub-paths";
import { DocumentRowLink } from "./document-row-link";
import { ArchiveEmptyNote } from "./archive-empty-note";
import { CreateDocumentLink, FirstUseGuidance, type HomeGuidance, type ResumeTarget } from "./first-use-guidance";
import { bufferTyping } from "./typing-ahead";
import { ReopenGuidanceMenuItem } from "./reopen-guidance-menu-item";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RECENT_SHOWN, homeLists, type ContinueDoc, type ContinueDraft, type DraftItem, type RecentItem } from "@/lib/home-continue";
import { AttentionList, UnreadDiscussions, type HomeNotice } from "./home-attention";
import type { FreshnessReminder } from "@/modules/personal/application/knowledge-freshness";

import Link from "next/link";
import { FileText, ListChecks, PenLine, Star, MoreHorizontal, Search } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { requestQuickSearch } from "@/components/search/search-nav-item";
import { navigateListRows } from "@/lib/list-row-navigation";
import { isSingleKeyShortcut, type KeyEventLike } from "@/lib/shortcut-keys";
import { useDocumentShortcuts, documentShortcutKey } from "./use-document-shortcuts";
import { toggleFavoriteDocument } from "@/lib/document-shortcuts";
import { Button, buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-header";
import { Timestamp } from "@/components/ui/timestamp";
import { Tooltip } from "@/components/ui/tooltip";
import { actionsFor, ROW_PEEK_SHORTCUT, type Action } from "@/components/actions/action-registry";
import { RowActionsTrigger, RowContextMenu, useActionRunner } from "@/components/actions/action-menu";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from "@/components/ui/menu";
import { useHydrated } from "@/components/shell/use-hydrated";
import { agentName } from "@/components/task-knowledge/agent-name";
import { handleRowPreviewKey, RowPreviewButton } from "./row-preview-button";

type Doc = ContinueDoc;
/** A task result an agent saved, as Home lists the latest ones. */
export type HomeTask = { taskResultId: string; title: string; agent: string; completedAt: string };

/** A labelled group of rows; the label is the rail's group-label style, not a heading-size title. */
/** A section's "Open …" link: caption-sized beside its caption title, one look for every section. */
const SECTION_LINK = "kh-focus-ring inline-flex min-h-6 items-center rounded-md text-caption text-kh-link";

function Section({ title, count, action, className = "", children }: { title: string; count?: number; action?: ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`min-w-0 ${className}`}>
      <div className="flex items-baseline justify-between gap-3 px-3 pb-2">
        <h2 className="text-caption font-medium text-kh-text-muted">
          {title}{count ? <span className="ml-1.5 text-kh-selected-text">{count}</span> : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A list's empty state is background, not content: caption size, so it never reads as a row. */
function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-1 text-caption text-kh-text-muted">{children}</p>;
}

/**
 * One row, and the whole row is the link — as `SourceListRow` and the search
 * results are. The favourite toggle sits beside the link rather than inside
 * it, so it is its own target and a click on it never navigates.
 */
function EventTime({ timestamp, eventLabel }: { timestamp?: string; eventLabel?: string }) {
  // A short time ("23h") with the event in its tooltip; untimed, the event is all there is to say.
  if (!timestamp) return eventLabel ? <span className="text-kh-text-muted">{eventLabel}</span> : null;
  return <>
    {eventLabel ? <span className="sr-only">{eventLabel} </span> : null}
    <Timestamp value={timestamp} variant="short" label={eventLabel} className="tabular-nums" />
  </>;
}

/** The page behind a row that is no document has no loading screen, and that is all a prefetch would bring. */
const PageRowLink = (props: ComponentProps<typeof Link>) => <Link {...props} prefetch={false} />;

/** The folder that holds a synced file: its path without the file (home path and tree star spec, 2026-12-10). */
const folderOf = (path: string | null | undefined) => path?.split("/").slice(0, -1).join("/");

function Row({ href, note, icon, title, timestamp, eventLabel, provenance, stackProvenance = false, trailing, actions = [], onRun = () => {} }: {
  href: string;
  note?: boolean;
  icon: React.ReactNode;
  title: string;
  timestamp?: string;
  /** Names the event beside the time ("Edited", "Opened"). */
  eventLabel?: string;
  provenance?:string;
  /** The narrow Favorites column stacks provenance under the title instead of squeezing both onto one line. */
  stackProvenance?: boolean;
  trailing?: React.ReactNode;
  actions?: readonly Action[];
  onRun?: (action: Action) => void;
}) {
  const Destination = note ? DocumentRowLink : PageRowLink;
  const preview = actions.find(action => action.id === "document.open-side-peek")?.effect;
  return (
    <RowContextMenu data-peek-row="" actions={actions} onRun={onRun} className="kh-interactive-row group flex min-h-8 items-center pr-1">
      <Destination
        data-list-row
        href={href}
        aria-keyshortcuts={preview?.kind === "side-peek" ? ROW_PEEK_SHORTCUT : undefined}
        onKeyDown={preview?.kind === "side-peek" ? event => handleRowPreviewKey(event, preview) : undefined}
        className="kh-focus-ring flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md pl-3 pr-1 pane-lg:gap-3 pane-lg:pr-3"
      >
        <span className="shrink-0 text-kh-text-muted">{icon}</span>
        {stackProvenance ? (
          <span className="min-w-0 flex-1 py-1">
            <span title={title} className="block min-w-0 truncate text-body font-medium text-kh-text">{title}</span>
            {provenance || timestamp || eventLabel ? <span className="mt-0.5 block truncate text-caption text-kh-text-muted">
              {provenance}{provenance && (timestamp || eventLabel) ? " · " : null}<EventTime timestamp={timestamp} eventLabel={eventLabel} />
            </span> : null}
          </span>
        ) : (
          <span className="min-w-0 flex-1 py-1 pane-sm:flex pane-sm:items-baseline pane-sm:gap-2">
            <span title={title} className="block min-w-0 truncate text-body font-medium text-kh-text">{title}</span>
            {provenance ? <span title={provenance} className="hidden min-w-0 truncate text-caption text-kh-text-muted pane-sm:block">{provenance}</span> : null}
            {provenance || timestamp || eventLabel ? <span className="block truncate text-caption text-kh-text-muted pane-sm:hidden">
              {provenance}{provenance && (timestamp || eventLabel) ? " · " : null}<EventTime timestamp={timestamp} eventLabel={eventLabel} />
            </span> : null}
          </span>
        )}
        {!stackProvenance && (timestamp || eventLabel) ? <span className="hidden shrink-0 text-caption text-kh-text-muted pane-sm:block"><EventTime timestamp={timestamp} eventLabel={eventLabel} /></span> : null}
      </Destination>
      {trailing}
      <RowPreviewButton withShortcut actions={actions} label={title} className="kh-row-action hidden lg:flex" />
      <RowActionsTrigger actions={actions} onRun={onRun} label={title} className="kh-row-action mr-1" />
    </RowContextMenu>
  );
}

/**
 * `C` opens a new note — on Home only. Home has no editor, so the key cannot be a character someone
 * meant to type; it is mounted with Home and gone on any other page, where the inline editor keeps
 * every letter (inline-editing spec, "Typing-first keyboard behavior"). Not in a field, menu or
 * dialog, not mid-composition, not with a modifier (`isSingleKeyShortcut`), and not on the search
 * bar, where a key means search.
 */
export function isNewNoteKey(event: KeyEventLike & { defaultPrevented: boolean }): boolean {
  if (event.defaultPrevented || event.key.toLowerCase() !== "c" || !isSingleKeyShortcut(event)) return false;
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  return !(typeof target?.closest === "function" && target.closest("[data-home-search]"));
}

export function PersonalHome({ workspaceId, documents, drafts, reminders = [], notices = [], tasks = [], guidance }: { guidance?: HomeGuidance; workspaceId: string; documents: Doc[]; drafts: ContinueDraft[]; reminders?: FreshnessReminder[]; tasks?: readonly HomeTask[] | null; notices?: HomeNotice[] }) {
  const [expanded, setExpanded] = useState(false);
  // Hide immediately after a successful save. On refresh the new preference version takes over.
  const [hiddenVersion, setHiddenVersion] = useState<number>();
  const dismissed = guidance && (guidance.initial.value.dismissed || hiddenVersion === guidance.initial.version);
  const reopen = () => setExpanded(true);
  const { access, confirmed } = useWorkspaceAuthorization();
  const canCreate = confirmed && access.actions.canWrite && access.workspace.lifecycleState !== "ARCHIVED";
  const router = useRouter();
  const newNoteHref = workspacePath(workspaceId, "/knowledge/new");
  const progress = guidance?.progress;
  const queuedSearch = useRef<string | null>(null);
  useEffect(() => {
    const recheck = queuedSearch.current === workspaceId;
    queuedSearch.current = null;
    if (dismissed || !progress || progress.search) return;
    // Read once per server snapshot. A second search may finish while a stale
    // snapshot is in flight, so remember one follow-up for this workspace.
    let refreshing = recheck;
    if (recheck) router.refresh();
    function refreshProgress(event: Event) {
      if ((event as CustomEvent<string>).detail !== workspaceId) return;
      if (refreshing) {
        queuedSearch.current = workspaceId;
        return;
      }
      refreshing = true;
      router.refresh();
    }
    window.addEventListener("kh:quick-search-complete", refreshProgress);
    return () => window.removeEventListener("kh:quick-search-complete", refreshProgress);
  }, [dismissed, progress, router, workspaceId]);
  useEffect(() => {
    if (!canCreate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isNewNoteKey(event)) return;
      event.preventDefault();
      bufferTyping();
      router.push(newNoteHref);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, newNoteHref, canCreate]);
  const { shortcuts, update } = useDocumentShortcuts(workspaceId);
  const hydrated = useHydrated();
  const runAction = useActionRunner({ workspaceId, onToggleFavorite: (sourceId, documentId) => update(state => toggleFavoriteDocument(state, documentShortcutKey(sourceId, documentId))) });
  const keyOf = (doc: Doc) => documentShortcutKey(doc.sourceId, doc.documentId);
  const lists = useMemo(() => homeLists({
    documents, drafts, recent: shortcuts.recent, openedAt: shortcuts.openedAt,
  }), [documents, drafts, shortcuts.recent, shortcuts.openedAt]);
  const active = useMemo(() => new Map(documents
    .filter(doc => doc.status === "ACTIVE" && doc.sourceStatus === "ACTIVE")
    .map(doc => [documentShortcutKey(doc.sourceId, doc.documentId), doc])), [documents]);
  const emptyNotes = useMemo(() => {
    const draftIds = new Set(drafts.map(draft => draft.key));
    return Array.from(active.values()).filter(doc => doc.emptyRevisionId && !draftIds.has("draft:" + doc.documentId));
  }, [active, drafts]);
  const activeDocumentCount = active.size;
  const [showAllRecent, setShowAllRecent] = useState(false);
  const hiddenRecent = lists.recent.length - RECENT_SHOWN;
  const favoriteKeys = useMemo(() => new Set(shortcuts.favorites), [shortcuts.favorites]);
  const favorites = shortcuts.favorites.map(key => active.get(key)).filter((doc): doc is Doc => !!doc);
  // ponytail: every favourite is listed; add the rail's "show all" cut-off if lists grow past a screen.
  const recentShown = showAllRecent ? lists.recent : lists.recent.slice(0, RECENT_SHOWN);
  // A source name every visible row shares tells the reader nothing; name it only when the rows differ,
  // and then only where it changes from the row above, as a repeated name says nothing either.
  const shown = [...lists.drafts.flatMap(item => item.doc ? [item.doc] : []), ...recentShown.map(item => item.doc), ...favorites];
  const manySources = new Set(shown.map(doc => doc.sourceId)).size > 1;
  const sourceChanges = (docs: readonly Doc[], i: number) => manySources && docs[i - 1]?.sourceId !== docs[i].sourceId;

  function documentRow(doc: Doc, { timestamp, eventLabel, showSource, stackProvenance = false }: { timestamp?: string; eventLabel?: string; showSource: boolean; stackProvenance?: boolean }) {
    const key = keyOf(doc);
    const favorite = favoriteKeys.has(key);
    const actions = actionsFor("row", { workspaceId, isPersonalOwner: access.isPersonalOwner, can: access.actions, confirmed,
      target: { ...doc, label: doc.title, favorite, revision: "CURRENT" },
    }).filter(action => action.id !== "document.move");
    const label = `${favorite ? "Remove favorite" : "Favorite"}: ${doc.title}`;
    return (
      <Row
        note
        key={key}
        href={documentPath(workspaceId, doc.sourceId, doc.documentId)}
        icon={doc.pageIcon ? <span className="text-body leading-none" aria-hidden="true">{doc.pageIcon}</span> : <FileText size={14} aria-hidden="true" />}
        title={doc.title}
        timestamp={timestamp} eventLabel={eventLabel}
        provenance={[showSource ? doc.sourceName : undefined, folderOf(doc.sourcePath)].filter(Boolean).join(" · ")}
        stackProvenance={stackProvenance}
        actions={actions}
        onRun={runAction}
        trailing={
          <Tooltip label={favorite ? "Remove from favorites" : "Add to favorites"}>
            <Button
              variant="ghost"
              icon
              size="sm"
              disabled={!hydrated}
              onClick={() => update((state) => toggleFavoriteDocument(state, key))}
              aria-label={label}
              className={favorite ? "text-kh-selected-text" : "kh-row-action"}
            >
              <Star size={14} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
            </Button>
          </Tooltip>
        }
      />
    );
  }

  function draftTarget(item: DraftItem): ResumeTarget | undefined {
    if (!item.doc) return canCreate ? { kind: "write", href: `${newNoteHref}?compose` } : undefined;
    const doc = item.doc;
    if (canCreate && doc.status === "ACTIVE" && doc.sourceStatus === "ACTIVE" && doc.ownership === "HUB_MANAGED") {
      return { kind: "write", href: documentPath(workspaceId, doc.sourceId, doc.documentId) };
    }
    return { kind: "recover", href: draftPath(workspaceId, doc.sourceId, doc.documentId) };
  }

  function draftProvenance(item: DraftItem): string | undefined {
    if (!item.doc) return undefined;
    if (item.doc.sourceStatus === "ARCHIVED") return "Draft · Source archived";
    if (item.doc.status === "ARCHIVED") return "Draft · Original document archived";
    return undefined;
  }

  function draftRow(item: DraftItem) {
    const target = draftTarget(item);
    const title = item.draft.title || "Untitled draft";
    if (!target) return <li key={item.id} className="px-3 py-1">
      <p className="truncate text-body font-medium text-kh-text">{title}</p>
      <p className="text-caption text-kh-text-muted">Editing access is required to resume this draft.</p>
    </li>;
    // Draft rows omit document actions. Matching slots align their times with Recent.
    const slot = buttonClasses({ variant: "ghost", icon: true, size: "sm", className: "invisible" });
    return <Row key={item.id} note={!!item.doc} href={target.href} icon={<PenLine size={14} aria-hidden="true" />} title={title} timestamp={item.at} provenance={draftProvenance(item)}
      trailing={<span aria-hidden="true" className="mr-1 flex shrink-0"><span className={`${slot} hidden lg:inline-flex`} /><span className={slot} /><span className={slot} /></span>} />;
  }

  // Prefer work the reader can edit. An archived draft can still be recovered.
  function firstStepTarget(): ResumeTarget | undefined {
    let recovery: ResumeTarget | undefined;
    for (const item of lists.drafts) {
      const target = draftTarget(item);
      if (target?.kind === "write") return target;
      recovery ??= target;
    }
    const empty = canCreate && emptyNotes.find(doc => doc.ownership === "HUB_MANAGED");
    return empty ? { kind: "write", href: documentPath(workspaceId, empty.sourceId, empty.documentId) } : recovery;
  }
  const firstStep = guidance && !dismissed && !guidance.imported && !guidance.firstDocumentHref;
  const resume = firstStep ? firstStepTarget() : undefined;
  const showChoices = firstStep && !resume;
  const recentDocs = recentShown.map(item => item.doc);
  const recentRow = (item: RecentItem, i: number) => documentRow(item.doc, { timestamp: item.at, eventLabel: item.label, showSource: sourceChanges(recentDocs, i) });

  return (
    <div className="kh-page kh-list-page space-y-6 pb-6">
      <PageHeader
        location="My Space"
        locationHref={workspacePath(workspaceId, "/home")}
        title="Home"
        actions={<>
          <MenuRoot>
            <MenuTrigger aria-label="Home actions" className={buttonClasses({ variant: "ghost", icon: true })}><MoreHorizontal size={16} aria-hidden="true" /></MenuTrigger>
            <MenuContent align="end" className="w-72">
              {/* Only what the primary nav does not already offer: Sources, Tasks, Insights and Knowledge live there. */}
              <MenuItem render={<Link href={workspacePath(workspaceId, "/agent-context")} />}>Copy for Agent</MenuItem>
              <ReopenGuidanceMenuItem workspaceId={workspaceId} onReopen={reopen} />
              <MenuItem render={<a href={`/api/workspaces/${workspaceId}/export`} />}>Export Markdown ZIP</MenuItem>
              <p className="px-3 py-2 text-caption text-kh-text-muted">Export includes saved and archived notes. Drafts, history and attachments are excluded.</p>
            </MenuContent>
          </MenuRoot>
        </>}
      />
      {/* Opens the same ⌘K palette as the rail, so there is still one place to search. */}
      {/* WCAG 2.5.3: the badge is visible text in the field, so the name carries it too. The space
          before the badge is real: axe joins visible text nodes without one, and the name has to
          appear inside that run. A whitespace-only text node is not a flex item, so the field's
          layout is unchanged. */}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-home-search onClick={requestQuickSearch} aria-label="Search articles and notes ⌘K" aria-keyshortcuts="Meta+K Control+K" className="kh-control kh-focus-ring flex min-h-8 max-w-full grow shrink-0 items-center gap-1.5 rounded-md border border-kh-border px-2 py-1 pane-sm:gap-3 pane-sm:px-3 text-body text-kh-text-muted hover:bg-kh-bg-subtle">
          <Search size={16} aria-hidden="true" />
          <span className="flex-1 text-left pane-sm:hidden">Search</span>
          <span className="hidden flex-1 truncate text-left pane-sm:block">Search articles and notes</span>{" "}
          <Kbd size="md" className="hidden shrink-0 pane-sm:inline-flex">⌘K</Kbd>
        </button>
        {canCreate && !showChoices && <CreateDocumentLink href={newNoteHref} />}
      </div>
      {guidance && !dismissed && (
        <FirstUseGuidance
          key={guidance.initial.version}
          workspaceId={workspaceId}
          {...guidance}
          resume={resume}
          expanded={expanded}
          onToggle={setExpanded}
          onDismiss={() => setHiddenVersion(guidance.initial.version)}
        />
      )}
      <AttentionList workspaceId={workspaceId} reminders={reminders} />
      {/* Wide screens set Discussions and Favorites beside the work lists, so the whole page fits without scrolling. */}
      <div className="-mx-3 grid grid-cols-1 gap-6 pane-lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {lists.drafts.length ? <Section title="Drafts" count={lists.drafts.length}>
            {/* Keep Recent within reach even with many drafts. Leave room for each link's focus ring. */}
            <ul onKeyDown={navigateListRows} className="-m-0.5 max-h-52 space-y-0.5 overflow-y-auto p-0.5">{lists.drafts.map(draftRow)}</ul>
          </Section> : null}
          {canCreate && emptyNotes.length > 0 && (
            <details className="px-3 text-body-sm">
              <summary className="kh-focus-ring cursor-pointer text-kh-text-secondary">Empty documents ({emptyNotes.length})</summary>
              <p className="py-2 text-caption text-kh-text-muted">Documents with no text. Open one to write in it, or archive it here.</p>
              <ul onKeyDown={navigateListRows} className="max-h-64 overflow-y-auto">
                {emptyNotes.map(doc => <li key={doc.documentId} className="flex items-center justify-between gap-2">
                  <DocumentRowLink data-list-row className="kh-focus-ring truncate py-2" href={documentPath(workspaceId, doc.sourceId, doc.documentId)}>
                    {doc.sourceName} · {doc.title} · <Timestamp value={doc.updatedAt} />
                  </DocumentRowLink>
                  <ArchiveEmptyNote workspaceId={workspaceId} sourceId={doc.sourceId} documentId={doc.documentId} revisionId={doc.emptyRevisionId!} title={doc.title} />
                </li>)}
              </ul>
            </details>
          )}
          <Section title="Recent">
            {lists.recent.length ? <ul onKeyDown={navigateListRows} className="space-y-0.5">{recentShown.map(recentRow)}</ul>
              : <EmptyLine>Documents you edit or open will appear here.{activeDocumentCount === 0 && dismissed ? <ReopenGuidanceMenuItem workspaceId={workspaceId} onReopen={reopen} surface="empty" /> : null}</EmptyLine>}
            {hiddenRecent > 0 ? <Button variant="ghost" size="sm" className="mx-3 mt-1 text-kh-text-muted" aria-expanded={showAllRecent} onClick={() => setShowAllRecent(!showAllRecent)}>
              {showAllRecent ? "Show fewer" : `Show ${hiddenRecent} more`}
            </Button> : null}
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-6 [reading-flow:flex-visual]">
          <Section title="Discussions" count={notices.length} action={<Link className={SECTION_LINK} href={workspacePath(workspaceId, "/inbox")} prefetch={false}>Open Inbox</Link>}>
            {notices.length ? <UnreadDiscussions notices={notices} /> : <EmptyLine>No new comments or replies.</EmptyLine>}
          </Section>
          <Section title="Favorites" className={favorites.length ? "order-first pane-lg:order-none" : undefined}>
            {favorites.length ? <ul onKeyDown={navigateListRows} className="space-y-0.5">{favorites.map((doc, i) => documentRow(doc, { showSource: sourceChanges(favorites, i), stackProvenance: true }))}</ul>
              : <EmptyLine>Star a document to keep it here.</EmptyLine>}
          </Section>
          <Section title="Tasks" action={<Link className={SECTION_LINK} href={workspacePath(workspaceId, "/tasks")} prefetch={false}>Open Tasks</Link>}>
            {tasks?.length ? <ul onKeyDown={navigateListRows} className="space-y-0.5">{tasks.map(task =>
              <Row key={task.taskResultId} href={`${workspacePath(workspaceId, "/tasks")}/${task.taskResultId}`} icon={<ListChecks size={14} aria-hidden="true" />} title={task.title} provenance={agentName(task.agent)} timestamp={task.completedAt} eventLabel="Completed" stackProvenance />)}</ul>
              : <EmptyLine>{tasks ? "Tasks your coding agent saves appear here." : "Recent tasks could not be loaded."}</EmptyLine>}
          </Section>
        </div>
      </div>
    </div>
  );
}
