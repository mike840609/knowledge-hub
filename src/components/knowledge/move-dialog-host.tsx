"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { KnowledgeTreeItem, SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import { MOVE_REQUEST_EVENT, type MoveRequest } from "./move-request";
import type { TreeLoadState } from "./source-tree-cache";

type Collections = { source: SourceView; tree: KnowledgeTreeItem[] }[];
const MoveDialog = dynamic(() => import("./move-dialog").then(module => module.MoveDialog), { loading: () => null });

/**
 * Mounted once in the workspace, beside the share and folder-name dialogs, and asked for the
 * same way (`requestMove`). It has the sidebar's own trees, so the folders it lists are the ones the
 * reader can see — and what it offers is only that: the server decides what happens, and refuses a
 * destination archived or gone since this list was made, in words beside the list.
 */
export function MoveDialogHost({ userId, workspaceId, collections, ensureTree, retryTree, treeStates }: { userId?: string; workspaceId: string; collections: Collections; ensureTree?: (id: string) => Promise<void>; retryTree?: (id: string) => Promise<void>; treeStates?: Record<string, TreeLoadState> }) {
  const [request, setRequest] = useState<MoveRequest | null>();
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<MoveRequest | undefined>).detail;
      if (detail && typeof detail.sourceId === "string" && detail.node) setRequest(detail);
    };
    window.addEventListener(MOVE_REQUEST_EVENT, open);
    return () => window.removeEventListener(MOVE_REQUEST_EVENT, open);
  }, []);
  useEffect(() => { if (request) void ensureTree?.(request.sourceId); }, [request, ensureTree]);
  const state = request ? treeStates?.[request.sourceId] : undefined;
  if (request === undefined) return null;
  return <MoveDialog userId={userId} workspaceId={workspaceId} request={request} collections={collections} loading={!!ensureTree && !!request && (!state || state.status === "loading")} failed={state?.status === "error"} onRetry={() => { if (request) void retryTree?.(request.sourceId); }} onClose={() => setRequest(null)} />;
}
