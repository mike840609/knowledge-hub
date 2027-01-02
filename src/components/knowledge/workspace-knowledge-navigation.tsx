"use client";

import { shortDocumentId } from "@/lib/hub-paths";
import { DocumentTopbarContext } from "@/components/shell/document-topbar-context";
import { useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import { FolderNameDialogHost } from "./folder-name-dialog";
import { MoveDialogHost } from "./move-dialog-host";
import { ShareLinkDialogHost } from "./share-link-dialog-host";
import { SourceSidebar } from "./source-sidebar";
import { isNotesSource } from "./sidebar-source-groups";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { useSourceTrees } from "./use-source-trees";

type WorkspaceKnowledgeNavigationProps = {
  userId?: string;
  workspaceId: string;
  sources: SourceView[] | null;
  target: HTMLElement | null;
  onClick?: MouseEventHandler<HTMLDivElement>;
};

const EMPTY_SOURCES: SourceView[] = [];

export function WorkspaceKnowledgeNavigation(props: WorkspaceKnowledgeNavigationProps) {
  return <WorkspaceKnowledge key={props.workspaceId} {...props} />;
}

function WorkspaceKnowledge({ userId, workspaceId, sources, target, onClick }: WorkspaceKnowledgeNavigationProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const headers = sources ?? EMPTY_SOURCES;
  const { access, confirmed } = useWorkspaceAuthorization();
  const trees = useSourceTrees(workspaceId, headers);
  const lastSourceId = useRef<string | undefined>(undefined);

  const active = useContext(DocumentTopbarContext)?.document;
  const currentDocument = active?.pathname === pathname && active.target.revision === "CURRENT"
    ? { documentId: active.target.documentId, title: active.title }
    : undefined;
  const shortId = shortDocumentId(pathname);
  const prefix = pathname.startsWith("/knowledge/") ? "/knowledge/" : `/w/${workspaceId}/knowledge/`;
  // The short route deliberately omits the source. Use only the matching,
  // authorized reader's metadata, never the previous document during a transition.
  const [sourceId, documentId, action, extra] = shortId && active?.pathname === pathname && active.target.documentId === shortId
    ? [active.target.sourceId, shortId]
    : pathname.startsWith(prefix) ? pathname.slice(prefix.length).split("/") : [];
  const source = headers.find((candidate) => candidate.id === sourceId) ?? null;
  const selectedDocumentId = source && (!action || action === "edit") && extra === undefined ? documentId : undefined;
  const routeSourceId = source?.status === "ACTIVE" ? source.id : undefined;
  const defaultSourceId = (
    headers.find((candidate) => candidate.status === "ACTIVE" && candidate.id === lastSourceId.current)
    ?? headers.find((candidate) => isNotesSource(candidate))
    ?? headers.find((candidate) => candidate.status === "ACTIVE")
  )?.id;

  useLayoutEffect(() => {
    if (routeSourceId) lastSourceId.current = routeSourceId;
  }, [routeSourceId]);

  // Warm only code, never document data. Do not compete with initial rendering
  // or spend bandwidth on a read-only workspace, mobile or metered connection.
  useEffect(() => {
    if (!portal || !confirmed || !access.actions.canWrite || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
    let cancel: (() => void) | undefined;
    const warm = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void import("./editor/rendered-editor").catch(() => {
        // Opening the note always attempts its own load with the normal source fallback.
      });
    };
    const intent = (event: Event) => {
      if (cancel || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a.kh-tree-document-link");
      const id = link?.dataset.sourceId;
      if (!id) return;
      if (!headers.some(source => source.id === id && source.ownership === "HUB_MANAGED" && source.status === "ACTIVE")) return;
      if (window.requestIdleCallback) {
        const idle = window.requestIdleCallback(warm);
        cancel = () => window.cancelIdleCallback(idle);
      } else {
        const timer = window.setTimeout(warm, 150);
        cancel = () => window.clearTimeout(timer);
      }
    };
    portal.addEventListener("pointerover", intent);
    portal.addEventListener("focusin", intent);
    return () => {
      portal.removeEventListener("pointerover", intent);
      portal.removeEventListener("focusin", intent);
      cancel?.();
    };
  }, [portal, confirmed, access.actions.canWrite, headers]);

  // Changing the container passed to createPortal remounts the explorer.
  // Move one container between slots to keep the scroll element and tree state.
  useLayoutEffect(() => {
    const element = document.createElement("div");
    element.className = "h-full min-h-0";
    setPortal(element);
    return () => element.remove();
  }, []);
  useLayoutEffect(() => {
    if (!portal) return;
    if (target) target.appendChild(portal);
    else portal.remove();
  }, [portal, target]);

  return (
    <>
      {portal && createPortal(
        <div className="contents" onClick={onClick}>
            <SourceSidebar
              workspaceId={workspaceId}
              source={source}
              defaultSourceId={defaultSourceId}
              selectedDocumentId={selectedDocumentId}
              sources={headers}
              collections={trees.collections}
              treeStates={trees.states}
              ensureTree={sources === null ? undefined : trees.ensure}
              retryTree={trees.retry}
              onRetrySources={sources === null ? () => router.refresh() : undefined}
            />
        </div>,
        portal,
      )}
      <FolderNameDialogHost workspaceId={workspaceId} />
      <MoveDialogHost userId={userId} workspaceId={workspaceId} collections={trees.collections} ensureTree={trees.ensure} retryTree={trees.retry} treeStates={trees.states} />
      <ShareLinkDialogHost currentDocument={currentDocument} />
    </>
  );
}
