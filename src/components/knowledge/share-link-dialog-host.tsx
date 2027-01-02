"use client";

import { onDemand } from "@/lib/on-demand";
import { useEffect, useState } from "react";
import { SHARE_REQUEST_EVENT, type ShareTarget } from "@/components/actions/action-menu";

const ShareLinkDialog = onDemand(() => import("./share-link-dialog").then(module => module.ShareLinkDialog));

function parseTarget(detail: Partial<{ documentId: unknown; folderNodeId: unknown; sourceId: unknown; name: unknown }> | null | undefined): ShareTarget | null {
  const name = typeof detail?.name === "string" ? detail.name : undefined;
  if (typeof detail?.documentId === "string") return { documentId: detail.documentId, name };
  if (typeof detail?.folderNodeId === "string") return { folderNodeId: detail.folderNodeId, name };
  if (typeof detail?.sourceId === "string") return { sourceId: detail.sourceId, name };
  return null;
}

/**
 * Mounted once by the knowledge layout. Any surface — row menu, palette,
 * document header — opens it through requestShare(), the same way they ask
 * for the details panel.
 */
export function ShareLinkDialogHost({ currentDocument }: { currentDocument?: { documentId: string; title: string } }) {
  const [target, setTarget] = useState<ShareTarget | null>();
  useEffect(() => {
    const open = (event: Event) => {
      const next = parseTarget((event as CustomEvent<Parameters<typeof parseTarget>[0]>).detail);
      if (next) setTarget(next);
    };
    window.addEventListener(SHARE_REQUEST_EVENT, open);
    return () => window.removeEventListener(SHARE_REQUEST_EVENT, open);
  }, []);
  if (target === undefined) return null;
  // A sidebar row keeps the previous title until autosave finishes. Follow the open editor's
  // title while the dialog is up, without changing which document the request selected.
  const shown = target && "documentId" in target && currentDocument?.documentId === target.documentId
    ? { ...target, name: currentDocument.title }
    : target;
  return (
    <ShareLinkDialog
      target={shown}
      onRetarget={setTarget}
      onOpenChange={(next) => {
        if (!next) setTarget(null);
      }}
    />
  );
}
