"use client";

import { UntitledHint, untitledName } from "./untitled-hint";
import { documentPath } from "@/lib/hub-paths";
import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, FileText, Plus, Share2, Star } from "lucide-react";
import {
  buildKnowledgeTree,
  filterKnowledgeTree,
  reorderStep,
  type KnowledgeTreeNode,
} from "@/lib/knowledge-navigation";
import type { KnowledgeTreeItem } from "@/modules/knowledge/application/knowledge-query-service";
import { isStringArray, usePersistedJson } from "@/components/shell/use-persisted-state";
import { RowActionsTrigger, RowContextMenu } from "@/components/actions/action-menu";
import type { Action } from "@/components/actions/action-registry";
import { isSingleKeyShortcut } from "@/lib/shortcut-keys";
import { REVEAL_FOLDER_EVENT } from "./move-request";
import { CLEAR_FILTER_TO_REORDER, alreadyAtEdge, reorderedNode } from "./organize-messages";
import { useTreeDrag } from "./use-tree-drag";
import type { MoveNodeInput } from "./use-tree-mutations";
import { matchesCommittedTreeView } from "./source-tree-cache";
import { Status } from "@/components/ui/status";
import { Tooltip } from "@/components/ui/tooltip";
import { renderTreeRows, tabStop, treeLayout, useTreeWindow, type TreeWindow } from "./tree-window";
import { TreeSkeleton } from "./knowledge-skeletons";
import { RowPreviewButton } from "./row-preview-button";

export type KnowledgeTreeProps = {
  items: KnowledgeTreeItem[];
  includeArchived?: boolean;
  viewportPrefetch?: boolean;
  /** Workspace/Source scope for document links and actions. */
  workspaceId: string;
  sourceId: string;
  selectedDocumentId?: string;
  /** Changes when sections above the tree change height on their own (data arriving, a section opening itself), so the
   *  selected row is revealed again. A reader opening or closing a section does not change it: that must not scroll. */
  revealLayoutKey?: string;
  /** Persisted sidebar sections and initial favorite synchronization have settled. */
  sidebarReady?: boolean;
  /** Client-local filter text; ancestors stay visible and expansion is restored on clear. */
  query?: string;
  favoriteDocumentIds: ReadonlySet<string>;
  /** Folders with a share link open now; each is marked, nothing more (folder share spec §8). */
  sharedFolderIds?: ReadonlySet<string>;
  onToggleFavorite: (documentId: string) => void;
  /** What this reader may do to this document, from the one registry. */
  documentActions: (item: Extract<KnowledgeTreeItem, { type: "document" }>) => readonly Action[];
  /** And to this folder: the same registry, the same rules, a folder's own target. */
  folderActions: (item: Extract<KnowledgeTreeItem, { type: "folder" }>) => readonly Action[];
  onRunAction: (action: Action) => void;
  /**
   * Puts a node at a place among its siblings (Alt+↑/↓), and says whether that happened. The tree
   * decides which place from what it shows; whether it may is the actions' say, and the server's.
   */
  onReorder: (input: { nodeId: string; position: number }, onRefreshRequested?: (tree?: KnowledgeTreeItem[]) => void) => Promise<boolean>;
  /**
   * Puts a node into another folder, or at a place among that folder's siblings, from a drop. The
   * tree decides where from what it shows; whether it may is the actions' say, and the server's.
   */
  onMove: (input: Omit<MoveNodeInput, "sourceId">, onRefreshRequested?: (tree?: KnowledgeTreeItem[]) => void) => Promise<boolean>;
  isSourceArrangementPending?: () => boolean;
};

function documentHref(
  item: Extract<KnowledgeTreeItem, { type: "document" }>,
  scope: { workspaceId: string; sourceId: string },
  includeArchived: boolean,
): string {
  const suffix = includeArchived ? "?includeArchived=true" : "";
  return `${documentPath(scope.workspaceId, scope.sourceId, item.documentId)}${suffix}`;
}

function TreeNodeRow({
  windowed, position, siblings,
  node,
  depth,
  scope,
  includeArchived,
  selectedDocumentId,
  collapsedIds,
  activeId,
  onToggle,
  onFocusNode,
  favoriteDocumentIds,
  sharedFolderIds,
  onToggleFavorite,
  documentActions,
  folderActions,
  onRunAction,
  drag,
}: {
  windowed?: TreeWindow;
  position: number;
  siblings: number;
  drag: ReturnType<typeof useTreeDrag>;
  node: KnowledgeTreeNode;
  depth: number;
  scope: { workspaceId: string; sourceId: string; viewportPrefetch: boolean };
  includeArchived: boolean;
  selectedDocumentId: string | undefined;
  collapsedIds: ReadonlySet<string>;
  activeId: string | undefined;
  onToggle: (id: string) => void;
  onFocusNode: (id: string) => void;
  favoriteDocumentIds: ReadonlySet<string>;
  sharedFolderIds: ReadonlySet<string> | undefined;
  onToggleFavorite: (documentId: string) => void;
  documentActions: (item: Extract<KnowledgeTreeItem, { type: "document" }>) => readonly Action[];
  folderActions: (item: Extract<KnowledgeTreeItem, { type: "folder" }>) => readonly Action[];
  onRunAction: (action: Action) => void;
}) {
  const { item } = node;
  const archived = item.status === "ARCHIVED";
  // The row's own link and buttons go with it: out of the Tab order until the row has the tree's one stop.
  const tabIndex = activeId === item.id ? 0 : -1;

  if (item.type === "document") {
    const selected = selectedDocumentId !== undefined && item.documentId === selectedDocumentId;
    const isFavorite = favoriteDocumentIds.has(item.documentId);
    const actions = documentActions(item);
    return (
      <RowContextMenu
        {...drag.rowProps(item.id)}
        actions={actions}
        onRun={onRunAction}
        role="treeitem"
        aria-label={untitledName(item.label, item.untitled)}
        aria-level={depth}
        aria-posinset={windowed ? position + 1 : undefined}
        aria-setsize={windowed ? siblings : undefined}
        aria-current={selected ? "page" : undefined}
        aria-selected={selected ? true : undefined}
        data-node-id={item.id}
        data-status={item.status}
        tabIndex={tabIndex}
        onFocus={() => onFocusNode(item.id)}
        className={`kh-interactive-row group relative flex kh-rail-row items-center ${selected ? "bg-kh-bg-selected" : ""} ${drag.draggingId === item.id ? "kh-tree-drag-source" : ""}`}
      >
        <Link
          tabIndex={tabIndex}
          draggable={false}
          data-source-id={scope.sourceId}
          href={documentHref(item, scope, includeArchived)}
          prefetch={selected || !scope.viewportPrefetch ? false : undefined}
          data-note-prefetch={selected || archived ? undefined : ""}
          title={item.label}
          className={`kh-tree-document-link kh-control flex kh-rail-row min-w-0 flex-1 items-center gap-2 rounded-md px-2 kh-rail-text kh-focus-ring ${
            selected ? "font-medium text-kh-selected-text" : "text-kh-text-muted"
          }`}
        >
          {item.pageIcon ? <span className="flex size-3.5 shrink-0 items-center justify-center text-body leading-none" aria-hidden="true">{item.pageIcon}</span> : <FileText size={14} className="shrink-0 text-kh-text-muted" aria-hidden="true" />}
          <span className="truncate">{item.label}<UntitledHint title={item.label} untitled={item.untitled} /></span>
          {archived ? <Status kind="archived" className="ml-auto shrink-0 text-caption font-normal text-kh-text-muted">Archived</Status> : null}
        </Link>
        {/* Float the actions in front of the label to keep its full width at rest. */}
        <div className="kh-tree-row-actions kh-row-action absolute right-1 top-1/2 flex -translate-y-1/2 items-center rounded-md bg-inherit">
          <RowPreviewButton actions={actions} label={item.label} tabIndex={tabIndex} className="kh-row-shortcut hidden xl:flex" />
          <RowActionsTrigger actions={actions} onRun={onRunAction} label={item.label} tabIndex={tabIndex} />
          <Tooltip label={isFavorite ? "Remove from favorites" : "Add to favorites"}><button type="button" tabIndex={tabIndex} onClick={() => onToggleFavorite(item.documentId)} aria-label={`${isFavorite ? "Remove from" : "Add to"} favorites: ${item.label}`} className="kh-row-shortcut inline-flex kh-control kh-icon-control h-6 w-6 shrink-0 items-center justify-center rounded-md text-kh-text-muted hover:bg-kh-bg-hover kh-focus-ring">
            <Star size={14} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
          </button></Tooltip>
        </div>
      </RowContextMenu>
    );
  }

  const collapsed = collapsedIds.has(item.id);
  const actions = item.type === "folder" ? folderActions(item) : [];
  const newHere = actions.find((action) => action.id === "folder.new-document");
  return (
    <li
      role="treeitem"
      aria-label={item.label}
      aria-level={depth}
        aria-posinset={windowed ? position + 1 : undefined}
        aria-setsize={windowed ? siblings : undefined}
      aria-expanded={!collapsed}
      data-node-id={item.id}
      data-status={item.status}
      tabIndex={tabIndex}
      // Its header's buttons are its own; what is focused in a row inside it is that row's.
      onFocus={event => { if (event.target.closest('[role="treeitem"]') === event.currentTarget) onFocusNode(item.id); }}
      className="rounded-md kh-focus-ring"
    >
      <RowContextMenu
        as="div"
        {...drag.rowProps(item.id)}
        actions={actions}
        onRun={onRunAction}
        className={`kh-interactive-row group relative flex kh-rail-row items-center ${drag.draggingId === item.id ? "kh-tree-drag-source" : ""} ${drag.indicator?.kind === "into" && drag.indicator.nodeId === item.id ? "kh-tree-drop-into" : ""}`}
      >
        <button
          type="button"
          onClick={() => onToggle(item.id)}
          aria-expanded={!collapsed}
          title={item.label}
          tabIndex={-1}
          className={`kh-tree-folder-button kh-control flex kh-rail-row min-w-0 flex-1 items-center gap-2 px-2 text-left kh-rail-text font-medium kh-focus-ring rounded-md ${archived ? "text-kh-text-muted" : "text-kh-text"}`}
        >
          <ChevronRight
            size={14}
            className={`shrink-0 text-kh-text-muted transition-transform duration-120 ease-out ${collapsed ? "" : "rotate-90"}`}
            aria-hidden="true"
          />
          <span className="min-w-0 truncate">{item.label}</span>
          {/* Right after the name, not at the row's edge: the row's menu button is floated over that edge. */}
          {sharedFolderIds?.has(item.id) ? <Share2 size={14} role="img" aria-label="Shared" data-shared-folder="" className="shrink-0 text-kh-text-muted" /> : null}
          <span className="flex-1" aria-hidden="true" />
          {archived ? <Status kind="archived" className="shrink-0 text-caption font-normal text-kh-text-muted">Archived</Status> : null}
        </button>
        {/* Floated over the header's own background, as a document row's is: a
            second control slot would have re-truncated every folder name. */}
        <div className="kh-row-action absolute right-1 top-1/2 flex -translate-y-1/2 items-center rounded-md bg-inherit">
          <RowActionsTrigger actions={actions} onRun={onRunAction} label={item.label} tabIndex={tabIndex} />
          {/* A document is made in a folder from its row, as a Notion page is from its `+`. */}
          {newHere ? <Tooltip label="Create document here"><button type="button" tabIndex={-1} aria-label={`Create document in ${item.label}`} onClick={() => onRunAction(newHere)} className="inline-flex kh-control kh-icon-control h-6 w-6 shrink-0 items-center justify-center rounded-md text-kh-text-muted hover:bg-kh-bg-hover kh-focus-ring"><Plus size={14} aria-hidden="true" /></button></Tooltip> : null}
        </div>
      </RowContextMenu>
      {!collapsed && node.children.length > 0 ? (
        <ul role="group" className={"ml-3 border-l border-kh-border pl-2" + (windowed ? " mt-0.5 space-y-0.5" : "")}>
          {renderTreeRows(node.children, windowed, (child, index) => (
            <TreeNodeRow
              key={child.item.id}
              windowed={windowed} position={index} siblings={node.children.length}
              drag={drag}
              node={child}
              depth={depth + 1}
              scope={scope}
              includeArchived={includeArchived}
              selectedDocumentId={selectedDocumentId}
              collapsedIds={collapsedIds}
              activeId={activeId}
              onToggle={onToggle}
              onFocusNode={onFocusNode}
              favoriteDocumentIds={favoriteDocumentIds}
              sharedFolderIds={sharedFolderIds}
              onToggleFavorite={onToggleFavorite}
              documentActions={documentActions}
              folderActions={folderActions}
              onRunAction={onRunAction}
            />
          ))}
        </ul>
      ) : null}
      {!collapsed && node.children.length === 0 ? (
        <p className={"pl-6 text-caption text-kh-text-muted " + (windowed ? "mt-0.5 flex kh-rail-row items-center truncate" : "py-1")}>No documents yet.</p>
      ) : null}
    </li>
  );
}

const EMPTY_COLLAPSED: string[] = [];

/** Fired on `window` by an open document whose saved title changed, so the tree names it without a refetch. */
export const DOCUMENT_RENAMED = "kh:document-renamed";
export type DocumentRenamed = { documentId: string; title: string };

const WINDOW_THRESHOLD = 80;

export function KnowledgeTree(props: KnowledgeTreeProps) {
  // The tree arrives from a synchronous external store. Keep the existing
  // placeholder while React prepares the first window at interruptible priority.
  // Once mounted, selection, filtering and drag updates stay immediate.
  const ready = useDeferredValue(true, props.items.length < WINDOW_THRESHOLD);
  if (!ready) return <TreeSkeleton />;
  return <TreeRows {...props} />;
}

function TreeRows({
  items: given,
  includeArchived = false,
  viewportPrefetch = false,
  workspaceId,
  sourceId,
  selectedDocumentId,
  revealLayoutKey,
  sidebarReady = true,
  query = "",
  favoriteDocumentIds,
  sharedFolderIds,
  onToggleFavorite,
  documentActions,
  folderActions,
  onRunAction,
  onReorder,
  onMove,
  isSourceArrangementPending = () => false,
}: KnowledgeTreeProps) {
  const router = useRouter();
  const treeRef = useRef<HTMLUListElement>(null);
  // Collapsed folders are per source: the same workspace can hold several
  // trees, and collapsing one should not fold another.
  const [collapsedList, setCollapsedList, collapsedReady] = usePersistedJson<string[]>(
    `kh:tree-collapsed:${workspaceId}:${sourceId}`,
    EMPTY_COLLAPSED,
    isStringArray,
  );
  const collapsedIds = useMemo<ReadonlySet<string>>(() => new Set(collapsedList), [collapsedList]);
  // A title saved here is shown at once; the next server tree (a refresh, a navigation) replaces the overlay.
  const [renamed, setRenamed] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    setRenamed(previous => previous.size ? new Map() : previous);
  }, [given]);
  useEffect(() => {
    const rename = (event: Event) => {
      const { documentId, title } = (event as CustomEvent<DocumentRenamed>).detail;
      setRenamed(previous => new Map(previous).set(documentId, title));
    };
    window.addEventListener(DOCUMENT_RENAMED, rename);
    return () => window.removeEventListener(DOCUMENT_RENAMED, rename);
  }, []);
  const items = useMemo(
    () => renamed.size === 0 ? given : given.map(item => item.type === "document" && renamed.has(item.documentId) ? { ...item, label: renamed.get(item.documentId)! } : item),
    [given, renamed],
  );
  const [activeId, setActiveId] = useState<string | null>(null);

  const roots = useMemo(() => {
    const nested = buildKnowledgeTree(items);
    const needle = query.trim();
    if (needle === "") return nested;
    return filterKnowledgeTree(nested, needle);
  }, [items, query]);

  const filtering = query.trim() !== "";
  // While filtering, ancestors auto-expand; collapsed state is untouched so
  // clearing the filter restores the pre-filter expansion state.
  const effectiveCollapsed = useMemo(
    () => (filtering ? new Set<string>() : collapsedIds),
    [filtering, collapsedIds],
  );

  // Reveal only the hidden portion of the selected row, without moving the
  // document pane or recentering a row that is already visible.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    tree.setAttribute("aria-busy", "true");
    if (!collapsedReady) return;
    const selected = tree.querySelector<HTMLElement>('[aria-current="page"]');
    const scroller = tree.closest("nav");
    if (selected && scroller) {
      const row = selected.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      if (row.top < viewport.top) scroller.scrollTop += row.top - viewport.top;
      else if (row.bottom > viewport.bottom) scroller.scrollTop += row.bottom - viewport.bottom;
    }
    // Reveal immediately even when favorite synchronization is slow; only readiness waits for it.
    if (!sidebarReady) return;
    // Ancestor expansion runs in an effect. A newer layout cancels these frames before readiness is exposed.
    // Only the accessibility attribute changes here; settling geometry must not re-render an arriving route.
    let second: number | undefined;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => tree.setAttribute("aria-busy", "false"));
    });
    return () => {
      window.cancelAnimationFrame(first);
      if (second !== undefined) window.cancelAnimationFrame(second);
    };
  }, [selectedDocumentId, effectiveCollapsed, roots, revealLayoutKey, sidebarReady, collapsedReady]);

  const itemById = useMemo(() => {
    const map = new Map<string, KnowledgeTreeItem>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  // Opens `startId` and every folder above it, and only those: the reader's other folders stay as they were.
  const expandFrom = useCallback(
    (startId: string | null) => {
      const open = new Set<string>();
      for (let cursor = startId; cursor && !open.has(cursor); cursor = itemById.get(cursor)?.parentId ?? null) open.add(cursor);
      setCollapsedList((previous) => (previous.some((id) => open.has(id)) ? previous.filter((id) => !open.has(id)) : previous));
    },
    [itemById, setCollapsedList],
  );

  // A document opened from somewhere else — a search hit, a link, a new document made inside a
  // folder — is shown in the tree, not hidden in a folder that was collapsed. Once per document:
  // collapsing its folder afterwards is the reader's choice and stays.
  const revealedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!selectedDocumentId || revealedFor.current === selectedDocumentId) return;
    const opened = items.find((item) => item.type === "document" && item.documentId === selectedDocumentId);
    if (!opened) return;
    revealedFor.current = selectedDocumentId;
    expandFrom(opened.parentId);
  }, [selectedDocumentId, items, expandFrom]);

  // Something was put inside a folder (the move dialog): open it, so it is seen where it went. Only
  // the tree that has that folder answers.
  useEffect(() => {
    const reveal = (event: Event) => {
      const folderId = (event as CustomEvent<{ folderId?: unknown }>).detail?.folderId;
      if (typeof folderId === "string" && itemById.get(folderId)?.type === "folder") expandFrom(folderId);
    };
    window.addEventListener(REVEAL_FOLDER_EVENT, reveal);
    return () => window.removeEventListener(REVEAL_FOLDER_EVENT, reveal);
  }, [itemById, expandFrom]);

  // Alt+↑/↓ moves the focused row among its siblings. A request is in flight until the tree it changed
  // arrives; a key pressed meanwhile is not aimed at a tree that is about to be different, but kept —
  // the latest one, so a held key goes one step per round trip and stops when it is let go, and a press
  // the other way is a step back rather than lost — and made when the new tree is here. The focus is
  // put back on the row then too, since a row that has changed its place in the list may have been
  // taken out of the page and put back, which drops focus.
  const reordering = useRef(false);
  const reorderOperation = useRef(0);
  const expectedReorder = useRef<{ id: string; parentId: string | null; position: number } | null>(null);
  const queuedReorder = useRef<{ id: string; direction: -1 | 1 } | null>(null);
  const itemsAtReorderStart = useRef(items);
  const latestItems = useRef(items);
  latestItems.current = items;
  const refreshRequested = useRef(false);
  const authoritativeTree = useRef<KnowledgeTreeItem[] | null>(null);
  const itemsAtRefreshRequest = useRef(items);
  const reorderReplySeen = useRef(false);
  const [reorderReplyVersion, markReorderReply] = useState(0);
  const focusAfterReorder = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState({ text: "", sequence: 0 });
  const announce = (text: string) => setAnnouncement((previous) => ({ text, sequence: previous.sequence + 1 }));
  const drag = useTreeDrag({
    items, includeArchived, filtering, isKeyboardBusy: () => reordering.current, onDragStarted: () => { reorderOperation.current++; },
    canMove: (id) => { const item = itemById.get(id); if (isSourceArrangementPending() || !item || item.status === "ARCHIVED") return false; return (item.type === "document" ? documentActions(item) : folderActions(item)).some((action) => action.id === "document.move" || action.id === "folder.move"); },
    isCollapsed: (id) => effectiveCollapsed.has(id), onReorder, onMove,
    onPlaced: (id, parentId, refreshed) => {
      if (parentId) expandFrom(parentId);
      if (refreshed) {
        focusAfterReorder.current = id;
        const row = Array.from(treeRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? []).find((element) => element.dataset.nodeId === id);
        if (row) { row.focus(); focusAfterReorder.current = null; }
      }
    },
    onRefreshed: (id) => { focusAfterReorder.current = id; },
    announce, expandFolder: expandFrom, treeRef,
  });
  useEffect(() => {
    const expected = expectedReorder.current;
    // A matching tree may arrive before the PATCH response. Never start a queued
    // write until both the server reply and the refreshed position are confirmed.
    if (!reordering.current || !expected || !reorderReplySeen.current) return;
    const row = itemById.get(expected.id);
    const matched = row?.parentId === expected.parentId && row.position === expected.position;
    // An unrelated refresh can render before PATCH commits. Only a tree
    // snapshot arriving after this mutation requested its own refresh may
    // confirm a clamped position or flush a queued keyboard step.
    const confirmedSnapshot = authoritativeTree.current
      ? matchesCommittedTreeView(items, authoritativeTree.current, includeArchived)
      : refreshRequested.current
        ? items !== itemsAtRefreshRequest.current
        : items !== itemsAtReorderStart.current; // legacy callback-free callers
    if (!confirmedSnapshot) return;
    reordering.current = false;
    reorderReplySeen.current = false;
    refreshRequested.current = false;
    authoritativeTree.current = null;
    expectedReorder.current = null;
    const queued = queuedReorder.current;
    queuedReorder.current = null;
    if (!matched) {
      focusAfterReorder.current = null;
      announce("The tree changed while sorting. Review the current order and try again.");
      return;
    }
    const item = queued ? itemById.get(queued.id) : undefined;
    if (queued && item) void reorder(item, queued.direction);
    // Recheck on either event: the refreshed tree or the response settling.
  }, [items, reorderReplyVersion]);

  useEffect(() => {
    const id = focusAfterReorder.current;
    if (!id) return;
    const row = Array.from(treeRef.current?.querySelectorAll<HTMLElement>("[data-node-id]") ?? []).find((element) => element.dataset.nodeId === id);
    if (row) { row.focus(); focusAfterReorder.current = null; }
  }, [items, effectiveCollapsed]);

  async function reorder(item: KnowledgeTreeItem, direction: -1 | 1) {
    // A filtered tree shows some of the siblings, and the ones next to this row in it are not its neighbours.
    if (filtering) {
      announce(CLEAR_FILTER_TO_REORDER);
      return;
    }
    if (drag.isBusy()) return;
    if (reordering.current) {
      queuedReorder.current = { id: item.id, direction };
      return;
    }
    if (isSourceArrangementPending()) return;
    const step = reorderStep(roots, item.id, direction);
    if (!step) return;
    if (step.kind === "edge") {
      announce(alreadyAtEdge(item.label, direction < 0 ? "first" : "last"));
      return;
    }
    reordering.current = true;
    reorderReplySeen.current = false;
    refreshRequested.current = false;
    authoritativeTree.current = null;
    itemsAtReorderStart.current = items;
    drag.invalidatePending();
    const operation = ++reorderOperation.current;
    expectedReorder.current = { id: item.id, parentId: item.parentId, position: step.position };
    // The refreshed tree may arrive before the request resolves. The row that will move is known
    // now, so the focus effect can put focus back on it as soon as that tree lands; waiting for the
    // promise would leave a tree that already arrived with nothing to focus.
    focusAfterReorder.current = item.id;
    const ok = await onReorder({ nodeId: item.id, position: step.position }, (tree) => {
      authoritativeTree.current = tree ?? null;
      refreshRequested.current = true;
      itemsAtRefreshRequest.current = latestItems.current;
    });
    if (reorderOperation.current !== operation) return;
    if (ok) {
      reorderReplySeen.current = true;
      markReorderReply((version) => version + 1);
      announce(reorderedNode(item.label, direction < 0 ? "up" : "down", step.index, step.count));
    } else {
      focusAfterReorder.current = null;
      reordering.current = false;
      reorderReplySeen.current = false;
      refreshRequested.current = false;
      expectedReorder.current = null;
      queuedReorder.current = null;
    }
  }

  const layout = useMemo(() => treeLayout(roots, effectiveCollapsed, selectedDocumentId), [roots, effectiveCollapsed, selectedDocumentId]);
  const stop = tabStop(layout, activeId);
  const windowed = useTreeWindow(treeRef, items.length >= WINDOW_THRESHOLD ? layout : undefined, stop, drag.draggingId);
  const toggle = (id: string) => {
    setCollapsedList((previous) =>
      previous.includes(id) ? previous.filter((entry) => entry !== id) : [...previous, id],
    );
    setActiveId(id);
  };

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    // Alt+arrow is a different key from the arrow: the plain one moves the focus, this one moves the row.
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      const row = (event.target as HTMLElement).closest?.('[role="treeitem"]') as HTMLElement | null;
      const item = row?.dataset.nodeId ? itemById.get(row.dataset.nodeId) : undefined;
      if (!item) return;
      const actions = item.type === "document" ? documentActions(item) : folderActions(item);
      // Only a row the reader may move: the same actions the row's menu is made of, so a row that has no
      // Move there has no reorder here, and the key is left alone for whatever else wanted it.
      if (!actions.some((action) => action.id === "document.move" || action.id === "folder.move")) return;
      event.preventDefault();
      void reorder(item, event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    const container = event.currentTarget;
    const visible = Array.from(container.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    if (visible.length === 0) return;
    const current = (event.target as HTMLElement).closest?.('[role="treeitem"]') as HTMLElement | null;
    const index = current ? visible.indexOf(current) : -1;
    const focusAt = (nextIndex: number) => {
      const target = visible[nextIndex];
      if (target) {
        target.focus();
        if (target.dataset.nodeId) setActiveId(target.dataset.nodeId);
      }
    };
    // A single key is only a key where it is not a character (`isSingleKeyShortcut`): not in a field, a
    // dialog or a menu, not with a modifier. Local `j`/`k` navigation asks that first.
    const single = isSingleKeyShortcut(event.nativeEvent) ? event.key.toLowerCase() : "";
    // j and k are the arrows' other spelling; held with a modifier they are not keys at all.
    const arrow = single === "j" ? "ArrowDown" : single === "k" ? "ArrowUp" : event.key;
    switch (arrow) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(index < 0 ? 0 : Math.min(index + 1, visible.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        focusAt(index < 0 ? 0 : Math.max(index - 1, 0));
        break;
      case "ArrowRight":
        if (current?.dataset.nodeId) {
          const item = itemById.get(current.dataset.nodeId);
          if (item?.type === "folder" && collapsedIds.has(item.id)) {
            event.preventDefault();
            toggle(item.id);
          }
        }
        break;
      case "ArrowLeft":
        if (current?.dataset.nodeId) {
          const item = itemById.get(current.dataset.nodeId);
          if (item?.type === "folder" && !collapsedIds.has(item.id)) {
            event.preventDefault();
            toggle(item.id);
          } else {
            const parent = current.parentElement?.closest?.('[role="treeitem"]') as HTMLElement | null;
            if (parent) {
              event.preventDefault();
              parent.focus();
              if (parent.dataset.nodeId) setActiveId(parent.dataset.nodeId);
            }
          }
        }
        break;
      case "Enter":
        if (current?.dataset.nodeId && !["A", "BUTTON"].includes((event.target as HTMLElement).tagName)) {
          const item = itemById.get(current.dataset.nodeId);
          if (item?.type === "folder") {
            event.preventDefault();
            toggle(item.id);
          } else if (item?.type === "document") {
            event.preventDefault();
            router.push(documentHref(item, { workspaceId, sourceId }, includeArchived));
          }
        }
        break;
      default:
        break;
    }
  }

  if (roots.length === 0) {
    return filtering ? (
      <p className="px-2 py-3 text-body text-kh-text-muted">No matching documents.</p>
    ) : (
      <p className="text-body text-kh-text-muted">No documents in this collection.</p>
    );
  }

  return (
    <>
    {/* Where a row went after Alt+↑/↓, said aloud. Remounted per message so the same words twice are heard twice.
        A live region and not `role="status"`: the toast layer is the page's one status, and a second would
        make every "the status" of a page with a tree ambiguous. */}
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      <p key={announcement.sequence}>{announcement.text}</p>
    </div>
    {drag.indicator?.kind === "line" ? <div className="kh-tree-drop-line" aria-hidden="true" style={{ top: drag.indicator.top, left: drag.indicator.left, width: drag.indicator.width }} /> : null}
    <ul
      ref={treeRef}
      role="tree"
      aria-label="Knowledge tree"
      // The layout effect owns this attribute after hydration, resetting it for each new layout.
      aria-busy="true"
      onKeyDown={handleKeyDown}
      className="space-y-0.5"
    >
      {renderTreeRows(roots, windowed, (node, index) => (
        <TreeNodeRow
          key={node.item.id}
          windowed={windowed} position={index} siblings={roots.length}
          drag={drag}
          node={node}
          depth={1}
          scope={{ workspaceId, sourceId, viewportPrefetch }}
          includeArchived={includeArchived}
          selectedDocumentId={selectedDocumentId}
          collapsedIds={effectiveCollapsed}
          activeId={stop}
          onToggle={toggle}
          onFocusNode={setActiveId}
          favoriteDocumentIds={favoriteDocumentIds}
          sharedFolderIds={sharedFolderIds}
          onToggleFavorite={onToggleFavorite}
          documentActions={documentActions}
          folderActions={folderActions}
          onRunAction={onRunAction}
        />
      ))}
    </ul>
    </>
  );
}
