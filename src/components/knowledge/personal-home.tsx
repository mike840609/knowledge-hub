"use client";

import { GuidanceVisibilityContext } from "./guidance-visibility";
import { bufferTyping, plainClick } from "./typing-ahead";
import { ReopenGuidanceMenuItem } from "./reopen-guidance-menu-item";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RECENT_LIMIT, RECENT_SHOWN, homeLists, type ContinueDoc, type ContinueDraft, type DraftItem, type RecentItem } from "@/lib/home-continue";
import { NeedsYouQueue, type HomeNotice } from "./home-attention";
import { agentName } from "@/components/task-knowledge/agent-name";
import { verificationLabel } from "@/components/task-knowledge/task-verification";
import type { FreshnessReminder } from "@/modules/personal/application/knowledge-freshness";

import Link from "next/link";
import { FileText, ListChecks, PenLine, Star, MoreHorizontal, Search, Plus } from "lucide-react";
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
import { actionsFor, type Action } from "@/components/actions/action-registry";
import { RowActionsTrigger, RowContextMenu, useActionRunner } from "@/components/actions/action-menu";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from "@/components/ui/menu";
import { useHydrated } from "@/components/shell/use-hydrated";
import { RowPreviewButton } from "./row-preview-button";

type Doc = ContinueDoc;

/** One settled agent result as Home previews it; the server page maps TaskListItem down to this. */
export type TaskPreviewItem = { taskResultId: string; title: string; agent: string; verificationStatus: string; completedAt: string };

/** A section's "Open …" link: caption-sized beside its caption title, one look for every section. */
const SECTION_LINK = "kh-focus-ring inline-flex min-h-8 items-center rounded-md text-caption text-kh-link";

/** Drafts visible before the inline expand, like Recent's first screenful. */
const DRAFTS_SHOWN = 5;

/** Favourites visible in the rail before the inline expand. */
const FAVORITES_SHOWN = 5;

/** A labelled group of rows; the label is the rail's group-label style, not a heading-size title. The section takes its accessible name from the heading, once. */
function Section({ id, title, count, action, children }: { id: string; title: string; count?: number; action?: ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 px-3 pb-2">
        <h2 id={id} className="text-caption font-medium text-kh-text-muted">
          {title}{count ? <span className="ml-1.5 text-kh-selected-text"> {count}</span> : null}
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
  // The event is visible text, not tooltip-only: a sighted keyboard reader cannot reach the title,
  // and "23h" alone does not say whether the reader or a sync touched the document.
  if (!timestamp) return eventLabel ? <span className="text-kh-text-muted">{eventLabel}</span> : null;
  return <>
    {eventLabel ? <span>{eventLabel} </span> : null}
    <Timestamp value={timestamp} variant="short" label={eventLabel} className="tabular-nums" />
  </>;
}

/** The folder that holds a synced file: its path without the file (home path and tree star spec, 2026-12-10). */
const folderOf = (path: string | null | undefined) => path?.split("/").slice(0, -1).join("/");

function Row({ href, icon, title, timestamp, eventLabel, provenance, stackProvenance = false, trailing, actions = [], onRun = () => {} }: {
  href: string;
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
  return (
    <RowContextMenu actions={actions} onRun={onRun} className="kh-interactive-row group flex min-h-8 items-center pr-1">
      <Link
        data-list-row
        href={href}
        className="kh-focus-ring flex min-h-8 min-w-0 flex-1 items-center gap-3 rounded-md px-3"
      >
        <span className="shrink-0 text-kh-text-muted">{icon}</span>
        {stackProvenance ? (
          <span className="min-w-0 flex-1 py-1">
            <span className="block min-w-0 truncate text-body font-medium text-kh-text">{title}</span>
            {provenance || timestamp || eventLabel ? <span className="mt-0.5 block truncate text-caption text-kh-text-muted">
              {provenance}{provenance && (timestamp || eventLabel) ? " · " : null}<EventTime timestamp={timestamp} eventLabel={eventLabel} />
            </span> : null}
          </span>
        ) : (
          <span className="min-w-0 flex-1 py-1 sm:flex sm:items-baseline sm:gap-2">
            <span className="block min-w-0 truncate text-body font-medium text-kh-text">{title}</span>
            {provenance ? <span className="hidden min-w-0 truncate text-caption text-kh-text-muted sm:block">{provenance}</span> : null}
            {provenance || timestamp || eventLabel ? <span className="block truncate text-caption text-kh-text-muted sm:hidden">
              {provenance}{provenance && (timestamp || eventLabel) ? " · " : null}<EventTime timestamp={timestamp} eventLabel={eventLabel} />
            </span> : null}
          </span>
        )}
        {!stackProvenance && (timestamp || eventLabel) ? <span className="hidden shrink-0 text-caption text-kh-text-muted sm:block"><EventTime timestamp={timestamp} eventLabel={eventLabel} /></span> : null}
      </Link>
      {trailing}
      <RowPreviewButton actions={actions} label={title} className="kh-row-action hidden lg:flex" />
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

export function PersonalHome({ workspaceId, documents, drafts, reminders = [], notices = [], noticesTotal, tasks = [], favoritesCount: favoritesCountProp, slots, guidanceDismissed = false }: { guidanceDismissed?: boolean; slots?: { guidance?: ReactNode }; workspaceId: string; documents: Doc[]; drafts: ContinueDraft[]; reminders?: FreshnessReminder[]; notices?: HomeNotice[]; noticesTotal?: number; tasks?: TaskPreviewItem[]; favoritesCount?: number }) {
  const [dismissed, setDismissed] = useState(guidanceDismissed);
  const router = useRouter();
  const newNoteHref = `/w/${workspaceId}/knowledge/new`;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isNewNoteKey(event)) return;
      event.preventDefault();
      bufferTyping();
      router.push(newNoteHref);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, newNoteHref]);
  const { shortcuts, update, ready } = useDocumentShortcuts(workspaceId);
  const hydrated = useHydrated();
  const { access, confirmed } = useWorkspaceAuthorization();
  const runAction = useActionRunner({ onToggleFavorite: (sourceId, documentId) => update(state => toggleFavoriteDocument(state, documentShortcutKey(sourceId, documentId))) });
  const keyOf = (doc: Doc) => documentShortcutKey(doc.sourceId, doc.documentId);
  const lists = homeLists({ documents, drafts, recent: shortcuts.recent, openedAt: shortcuts.openedAt });
  const activeDocumentCount = documents.filter(doc => doc.status === "ACTIVE" && doc.sourceStatus === "ACTIVE").length;
  const [showAllRecent, setShowAllRecent] = useState(false);
  const hiddenRecent = lists.recent.length - RECENT_SHOWN;
  const favorites = shortcuts.favorites
    .map(key => documents.find(doc => keyOf(doc) === key))
    .filter((doc): doc is Doc => !!doc && doc.status === "ACTIVE" && doc.sourceStatus === "ACTIVE");
  const recentShown = showAllRecent ? lists.recent : lists.recent.slice(0, RECENT_SHOWN);
  // A source name every visible row shares tells the reader nothing; name it only when the rows differ,
  // and then only where it changes from the row above, as a repeated name says nothing either.
  const shown = [...lists.drafts.flatMap(item => item.doc ? [item.doc] : []), ...recentShown.map(item => item.doc)];
  const manySources = new Set(shown.map(doc => doc.sourceId)).size > 1;
  const sourceChanges = (docs: readonly Doc[], i: number) => manySources && docs[i - 1]?.sourceId !== docs[i].sourceId;
  const [showAllDrafts, setShowAllDrafts] = useState(false);
  const draftsShown = showAllDrafts ? lists.drafts : lists.drafts.slice(0, DRAFTS_SHOWN);
  const hiddenDrafts = lists.drafts.length - DRAFTS_SHOWN;
  const [showAllFavorites, setShowAllFavorites] = useState(false);
  const favoritesShown = showAllFavorites ? favorites : favorites.slice(0, FAVORITES_SHOWN);
  const hiddenFavorites = favorites.length - FAVORITES_SHOWN;
  // The header count is the server's until this device's own favourites are ready, then live — as the rail's star menu counts.
  const favoriteCount = ready ? favorites.length : (favoritesCountProp ?? favorites.length);

  function documentRow(doc: Doc, { timestamp, eventLabel, showSource, stackProvenance = false }: { timestamp?: string; eventLabel?: string; showSource: boolean; stackProvenance?: boolean }) {
    const key = keyOf(doc);
    const favorite = shortcuts.favorites.includes(key);
    const actions = actionsFor("row", { workspaceId, workspaceType: "PERSONAL", isPersonalOwner: access.isPersonalOwner, can: access.actions, confirmed,
      target: { ...doc, label: doc.title, favorite, revision: "CURRENT" },
    }).filter(action => action.id !== "document.move");
    const label = `${favorite ? "Remove favorite" : "Favorite"}: ${doc.title}`;
    return (
      <Row
        key={key}
        href={`/w/${workspaceId}/knowledge/${doc.sourceId}/${doc.documentId}`}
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

  function draftHref(item: DraftItem): string {
    if (!item.doc) return `/w/${workspaceId}/knowledge/new?compose`;
    if (item.doc.status === "ACTIVE" && item.doc.sourceStatus === "ACTIVE" && item.doc.ownership === "HUB_MANAGED" && confirmed && access.actions.canWrite && access.workspace.lifecycleState !== "ARCHIVED") {
      return `/w/${workspaceId}/knowledge/${item.doc.sourceId}/${item.doc.documentId}`;
    }
    return `/w/${workspaceId}/knowledge/drafts/${item.doc.sourceId}/${item.doc.documentId}`;
  }

  function draftProvenance(item: DraftItem): string | undefined {
    if (!item.doc) return undefined;
    if (item.doc.sourceStatus === "ARCHIVED") return "Draft · Source archived";
    if (item.doc.status === "ARCHIVED") return "Draft · Original document archived";
    return undefined;
  }

  function draftRow(item: DraftItem) {
    // Draft rows omit document actions.
    return <Row key={item.id} href={draftHref(item)} icon={<PenLine size={14} aria-hidden="true" />} title={item.draft.title || "Untitled draft"} timestamp={item.at} provenance={draftProvenance(item)} />;
  }

  const recentDocs = recentShown.map(item => item.doc);
  const recentRow = (item: RecentItem, i: number) => documentRow(item.doc, { timestamp: item.at, eventLabel: item.label, showSource: sourceChanges(recentDocs, i) });

  return (
    <GuidanceVisibilityContext.Provider value={{ dismissed, setDismissed }}>
    <div className="kh-page kh-home space-y-6 pb-6">
      <PageHeader
        location="My Space"
        locationHref={`/w/${workspaceId}/home`}
        title="Home"
        actions={<>
          <MenuRoot>
            <MenuTrigger aria-label="Home actions" className={buttonClasses({ variant: "ghost", icon: true })}><MoreHorizontal size={16} aria-hidden="true" /></MenuTrigger>
            <MenuContent align="end" className="w-72">
              {/* Only what the primary nav does not already offer: Sources, Tasks, Insights and Knowledge live there. */}
              <MenuItem render={<Link href={`/w/${workspaceId}/agent-context`} />}>Copy for Agent</MenuItem>
              <ReopenGuidanceMenuItem workspaceId={workspaceId} />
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
      <div className="flex items-center gap-3">
        <button type="button" data-home-search onClick={requestQuickSearch} aria-label="Search articles and notes ⌘K" aria-keyshortcuts="Meta+K Control+K" className="kh-focus-ring flex min-h-8 min-w-0 flex-1 items-center gap-3 rounded-md border border-kh-border px-3 py-1 text-body text-kh-text-muted hover:bg-kh-bg-subtle">
          <Search size={16} aria-hidden="true" />
          <span className="flex-1 truncate text-left">Search articles and notes</span>{" "}
          <Kbd size="md" className="hidden shrink-0 sm:inline-flex">⌘K</Kbd>
        </button>
        <Tooltip label="Create document" shortcut="C">
          <Link className={buttonClasses({ variant: "secondary" })} href={newNoteHref} onClick={(event) => { if (!plainClick(event)) return; bufferTyping(); }} aria-keyshortcuts="C"><Plus size={16} aria-hidden="true" />Create document</Link>
        </Tooltip>
      </div>
      {slots?.guidance}
      <NeedsYouQueue workspaceId={workspaceId} notices={notices} noticesTotal={noticesTotal ?? notices.length} reminders={reminders} />
      {/* Below the queue the work lists keep the original two-column topology — Drafts/Recent left,
          Favorites and Agent results in the rail — following the page's own width (kh-home). */}
      <div className="kh-home-grid -mx-3 grid gap-6">
        <div className="min-w-0 space-y-6">
          {lists.drafts.length ? <Section id="home-drafts" title="Drafts" count={lists.drafts.length}>
            <ul onKeyDown={navigateListRows} className="space-y-0.5">{draftsShown.map(draftRow)}</ul>
            {hiddenDrafts > 0 ? <Button variant="ghost" size="sm" className="mx-3 mt-1 text-kh-text-muted" aria-expanded={showAllDrafts} onClick={() => setShowAllDrafts(!showAllDrafts)}>
              {showAllDrafts ? "Show fewer" : `Show ${hiddenDrafts} more`}
            </Button> : null}
          </Section> : null}
          <Section id="home-recent" title="Recent">
            {lists.recent.length ? <ul onKeyDown={navigateListRows} className="space-y-0.5">{recentShown.map(recentRow)}</ul>
              : <EmptyLine>Documents you edit or open will appear here.{activeDocumentCount === 0 && dismissed ? <ReopenGuidanceMenuItem workspaceId={workspaceId} surface="empty" /> : null}</EmptyLine>}
            {hiddenRecent > 0 ? <Button variant="ghost" size="sm" className="mx-3 mt-1 text-kh-text-muted" aria-expanded={showAllRecent} onClick={() => setShowAllRecent(!showAllRecent)}>
              {showAllRecent ? "Show fewer" : `Show ${hiddenRecent} more`}
            </Button> : null}
            {showAllRecent && lists.recent.length === RECENT_LIMIT ? <Link className={`${SECTION_LINK} mx-3 mt-1`} href={`/w/${workspaceId}/knowledge`}>Browse all documents</Link> : null}
          </Section>
        </div>
        <div className="min-w-0 space-y-6">
          <Section id="home-favorites" title="Favorites" count={favoriteCount || undefined}>
            {favorites.length ? <ul onKeyDown={navigateListRows} className="space-y-0.5">{favoritesShown.map((doc, i) => documentRow(doc, { showSource: sourceChanges(favorites, i), stackProvenance: true }))}</ul>
              : <EmptyLine>Star a document to keep it here.</EmptyLine>}
            {hiddenFavorites > 0 ? <Button variant="ghost" size="sm" className="mx-3 mt-1 text-kh-text-muted" aria-expanded={showAllFavorites} onClick={() => setShowAllFavorites(!showAllFavorites)}>
              {showAllFavorites ? "Show fewer" : `Show ${hiddenFavorites} more`}
            </Button> : null}
          </Section>
          {tasks.length ? <Section id="home-agent-results" title="Agent results" action={<Link className={SECTION_LINK} href={`/w/${workspaceId}/tasks`}>Open Tasks</Link>}>
            <ul onKeyDown={navigateListRows} className="space-y-0.5">{tasks.slice(0, 3).map(task => (
              <Row key={task.taskResultId} href={`/w/${workspaceId}/tasks/${task.taskResultId}`} icon={<ListChecks size={14} aria-hidden="true" />} title={task.title} timestamp={task.completedAt} provenance={`${agentName(task.agent)} · ${verificationLabel(task.verificationStatus)}`} />
            ))}</ul>
          </Section> : null}
        </div>
      </div>
    </div>
    </GuidanceVisibilityContext.Provider>
  );
}
