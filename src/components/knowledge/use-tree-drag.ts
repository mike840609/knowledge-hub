"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from "react";
import { dropPlacement, moveDestinations, type DropZone } from "@/lib/knowledge-navigation";
import type { KnowledgeTreeItem } from "@/modules/knowledge/application/knowledge-query-service";
import { CLEAR_FILTER_TO_REORDER, placedNode } from "./organize-messages";
import type { MoveNodeInput } from "./use-tree-mutations";
import { matchesCommittedTreeView } from "./source-tree-cache";

export type TreeDragIndicator = { kind: "line"; top: number; left: number; width: number } | { kind: "into"; nodeId: string } | null;

type Input = {
  items: KnowledgeTreeItem[]; includeArchived: boolean; filtering: boolean; canMove: (id: string) => boolean; isKeyboardBusy: () => boolean; onDragStarted: () => void;
  isCollapsed: (id: string) => boolean; onReorder: (input: { nodeId: string; position: number }, onRefreshRequested?: (tree?: KnowledgeTreeItem[]) => void) => Promise<boolean>;
  onMove: (input: Omit<MoveNodeInput, "sourceId">, onRefreshRequested?: (tree?: KnowledgeTreeItem[]) => void) => Promise<boolean>; onPlaced: (id: string, parentId: string | null, refreshed: boolean) => void;
  onRefreshed: (id: string) => void;
  announce: (text: string) => void; expandFolder: (id: string) => void; treeRef: RefObject<HTMLUListElement | null>;
};

export function useTreeDrag(input: Input) {
  // Dragover is a hot path: lookup the node once per incoming tree snapshot.
  const itemById = useMemo(() => new Map(input.items.map((item) => [item.id, item])), [input.items]);
  const latestItems = useRef(input.items);
  latestItems.current = input.items;
  const [enabled, setEnabled] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // Drawn straight into the DOM, not held as state: as state, each row the pointer crossed re-rendered
  // every row of the tree (on a 2,000-row source, one full render per row crossed).
  const lineRef = useRef<HTMLDivElement>(null);
  const intoRow = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<TreeDragIndicator>(null);
  const updateIndicator = (next: TreeDragIndicator, row?: HTMLElement) => {
    const previous = indicatorRef.current;
    if (previous === null && next === null) return;
    if (previous?.kind === "into" && next?.kind === "into" && previous.nodeId === next.nodeId) return;
    if (previous?.kind === "line" && next?.kind === "line" && previous.top === next.top && previous.left === next.left && previous.width === next.width) return;
    indicatorRef.current = next;
    intoRow.current?.classList.remove("kh-tree-drop-into");
    intoRow.current = next?.kind === "into" ? row ?? null : null;
    intoRow.current?.classList.add("kh-tree-drop-into");
    const line = lineRef.current;
    if (!line) return;
    line.hidden = next?.kind !== "line";
    if (next?.kind === "line") Object.assign(line.style, { top: `${next.top}px`, left: `${next.left}px`, width: `${next.width}px` });
  };
  const dragging = useRef<string | null>(null);
  const destinations = useRef<ReadonlySet<string>>(new Set());
  // Pointer events can fire dozens of times in one target zone. The sibling
  // sort is only needed when its inputs change, not on every mouse movement.
  const placementCache = useRef<{
    items: KnowledgeTreeItem[]; draggedId: string; targetId: string; zone: DropZone;
    destinations: ReadonlySet<string>; result: ReturnType<typeof dropPlacement>;
  } | null>(null);
  const placementFor = (draggedId: string, targetId: string, zone: DropZone) => {
    const cached = placementCache.current;
    if (cached && cached.items === input.items && cached.draggedId === draggedId
      && cached.targetId === targetId && cached.zone === zone && cached.destinations === destinations.current) return cached.result;
    const result = dropPlacement(input.items, draggedId, targetId, zone, destinations.current);
    placementCache.current = { items: input.items, draggedId, targetId, zone, destinations: destinations.current, result };
    return result;
  };
  const busy = useRef(false);
  const operation = useRef(0);
  const expected = useRef<{ id: string; parentId: string | null; position: number | undefined; oldParent: string | null; oldPosition: number } | null>(null);
  const itemsAtDrop = useRef(input.items);
  const refreshRequested = useRef(false);
  const authoritativeTree = useRef<KnowledgeTreeItem[] | null>(null);
  const itemsAtRefreshRequest = useRef(input.items);
  const refreshMismatch = useRef(false);
  const awaitingResponse = useRef(false);
  const refreshed = useRef(false);
  const focusWaiting = useRef(false);
  const pointerY = useRef<number | null>(null);
  const frame = useRef<number | undefined>(undefined);
  const expandTimer = useRef<number | undefined>(undefined);
  const expandFor = useRef<string | null>(null);
  const clearExpand = () => { window.clearTimeout(expandTimer.current); expandFor.current = null; };
  const cleanup = () => {
    dragging.current = null; placementCache.current = null; pointerY.current = null; setDraggingId(null); updateIndicator(null);
    window.cancelAnimationFrame(frame.current ?? 0); clearExpand();
  };
  useEffect(() => {
    setEnabled(typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
    return () => { window.cancelAnimationFrame(frame.current ?? 0); window.clearTimeout(expandTimer.current); };
  }, []);
  useEffect(() => {
    const wanted = expected.current;
    // A successful append can leave all positions unchanged. Only a new tree snapshot,
    // not a re-render of the old one, can confirm that its refresh has arrived.
    if (!busy.current || !wanted) return;
    const mutationSnapshot = refreshRequested.current;
    // Never settle a drop from a snapshot that preceded the write's own
    // refresh; an unrelated router refresh may otherwise falsely unlock it.
    const confirmed = authoritativeTree.current
      ? matchesCommittedTreeView(input.items, authoritativeTree.current, input.includeArchived)
      : input.items !== (mutationSnapshot ? itemsAtRefreshRequest.current : itemsAtDrop.current);
    if (!confirmed) return;
    const row = itemById.get(wanted.id);
    const changed = row && wanted && (row.parentId !== wanted.oldParent || row.position !== wanted.oldPosition);
    const appended = wanted?.position === undefined || wanted.position === Number.MAX_SAFE_INTEGER;
    const atDestination = row && wanted && row.parentId === wanted.parentId && (appended
      ? input.items.every((item) => item.parentId !== wanted.parentId || item.id === row.id || item.position < row.position)
      : row.position === wanted.position);
    if (mutationSnapshot || ((changed || appended) && atDestination)) {
      // The authoritative server position may be clamped when siblings were
      // concurrently moved away. It still completes this successful write.
      refreshMismatch.current = !atDestination;
      refreshed.current = true;
      if (!awaitingResponse.current && focusWaiting.current) {
        focusWaiting.current = false;
        busy.current = false;
        expected.current = null;
        if (refreshMismatch.current) input.announce("The tree changed while placing the item. Review its current position.");
        else input.onRefreshed(wanted.id);
      }
    }
  }, [input.items]);
  const zoneFor = (event: DragEvent<HTMLElement>, item: KnowledgeTreeItem): DropZone => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    if (item.type === "folder" && item.status !== "ARCHIVED") return ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "into";
    return ratio < 0.5 ? "before" : "after";
  };
  const scroll = () => {
    if (!dragging.current) return;
    const nav = input.treeRef.current?.closest("nav");
    if (nav && pointerY.current !== null) {
      const rect = nav.getBoundingClientRect();
      if (pointerY.current >= rect.top && pointerY.current < rect.top + 24) nav.scrollTop -= 12;
      else if (pointerY.current <= rect.bottom && pointerY.current > rect.bottom - 24) nav.scrollTop += 12;
    }
    frame.current = window.requestAnimationFrame(scroll);
  };
  const rowProps = (nodeId: string) => ({
    draggable: enabled && input.canMove(nodeId),
    "data-row-node-id": nodeId,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      if (!enabled || busy.current || input.isKeyboardBusy() || !input.canMove(nodeId) || input.filtering) {
        event.preventDefault(); if (input.filtering) input.announce(CLEAR_FILTER_TO_REORDER); return;
      }
      operation.current++;
      focusWaiting.current = false;
      input.onDragStarted();
      event.stopPropagation(); event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-kh-tree-node", nodeId);
      destinations.current = new Set(moveDestinations(input.items, nodeId).map((destination) => destination.id));
      placementCache.current = null;
      dragging.current = nodeId; setDraggingId(nodeId); frame.current = window.requestAnimationFrame(scroll);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!dragging.current || busy.current) return;
      event.stopPropagation();
      pointerY.current = event.clientY;
      const item = itemById.get(nodeId);
      if (!item) return;
      const zone = zoneFor(event, item);
      if (!placementFor(dragging.current, nodeId, zone)) {
        event.dataTransfer.dropEffect = "none"; updateIndicator(null); clearExpand(); return;
      }
      event.preventDefault(); event.dataTransfer.dropEffect = "move";
      const rect = event.currentTarget.getBoundingClientRect();
      if (zone === "into") {
        updateIndicator({ kind: "into", nodeId }, event.currentTarget);
        if (input.isCollapsed(nodeId) && expandFor.current !== nodeId) {
          clearExpand(); expandFor.current = nodeId;
          expandTimer.current = window.setTimeout(() => { input.expandFolder(nodeId); expandFor.current = null; }, 500);
        }
      } else {
        clearExpand();
        const bottom = item.type === "folder" ? event.currentTarget.closest("[data-node-id]")?.getBoundingClientRect().bottom ?? rect.bottom : rect.bottom;
        const top = zone === "before" ? rect.top : bottom;
        updateIndicator({ kind: "line", top, left: rect.left, width: rect.width });
      }
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      updateIndicator(null); clearExpand(); pointerY.current = null;
    },
    onDrop: async (event: DragEvent<HTMLElement>) => {
      if (!dragging.current || busy.current) return;
      event.stopPropagation(); event.preventDefault();
      if (input.isKeyboardBusy()) { cleanup(); return; }
      const source = itemById.get(dragging.current);
      const target = itemById.get(nodeId);
      if (!source || !target) { cleanup(); return; }
      const zone = zoneFor(event, target);
      const placement = placementFor(source.id, target.id, zone);
      if (!placement) { cleanup(); return; }
      // Stored positions include hidden archived siblings. Equal numeric positions prove this is a no-op;
      // visible order alone cannot prove an append is unchanged.
      if (placement.kind === "reorder" && placement.position === source.position) {
        input.announce(placedNode(source.label, placement.index, placement.count));
        cleanup(); return;
      }
      busy.current = true; awaitingResponse.current = true; refreshed.current = false;
      refreshMismatch.current = false; refreshRequested.current = false;
      authoritativeTree.current = null;
      itemsAtDrop.current = input.items;
      const onRefreshRequested = (tree?: KnowledgeTreeItem[]) => {
        authoritativeTree.current = tree ?? null;
        refreshRequested.current = true;
        itemsAtRefreshRequest.current = latestItems.current;
        refreshed.current = false; // discard unrelated pre-commit snapshots
        refreshMismatch.current = false;
      };
      expected.current = { id: source.id, parentId: placement.kind === "move" ? placement.parentId : source.parentId,
        position: placement.position, oldParent: source.parentId, oldPosition: source.position };
      const currentOperation = operation.current;
      // The lock is released only when the request settles and the refreshed tree confirms the new
      // place (or the request fails). A UI timeout must never stand in for a completed write: a
      // second PATCH sent while this one is still pending could commit after it and overwrite it.
      let succeeded = false;
      try {
        const parentId = placement.kind === "move" ? placement.parentId : source.parentId;
        const ok = placement.kind === "reorder"
          ? await input.onReorder({ nodeId: source.id, position: placement.position }, onRefreshRequested)
          : await input.onMove({ nodeId: source.id, label: source.label, from: { parentId: source.parentId, position: source.position }, to: { parentId, label: itemById.get(parentId ?? "")?.label ?? null, position: placement.position } }, onRefreshRequested);
        if (operation.current !== currentOperation) return;
        succeeded = ok;
        if (ok && !refreshed.current) focusWaiting.current = true;
        if (ok) {
          if (refreshed.current && refreshMismatch.current) input.announce("The tree changed while placing the item. Review its current position.");
          else if (placement.kind === "reorder") input.announce(placedNode(source.label, placement.index, placement.count));
          input.onPlaced(source.id, parentId, refreshed.current && !refreshMismatch.current);
        }
      } finally {
        if (operation.current === currentOperation) {
          awaitingResponse.current = false;
          if (!succeeded || refreshed.current) {
            busy.current = false;
            focusWaiting.current = false;
            expected.current = null;
          }
          cleanup();
        }
      }
    },
    onDragEnd: () => cleanup(),
  });
  return { rowProps, lineRef, draggingId, isBusy: () => busy.current || dragging.current !== null,
    invalidatePending: () => { operation.current++; focusWaiting.current = false; } };
}
