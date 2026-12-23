"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { SHARE_REQUEST_EVENT, type ShareTarget } from "@/components/actions/action-menu";

const ShareLinkDialog = dynamic(() => import("./share-link-dialog").then(module => module.ShareLinkDialog), { loading: () => null });

function parseTarget(detail: Partial<{ documentId: unknown; folderNodeId: unknown; sourceId: unknown; name: unknown }> | null | undefined): ShareTarget | null {
  if (typeof detail?.documentId === "string") return { documentId: detail.documentId };
  if (typeof detail?.folderNodeId === "string") return { folderNodeId: detail.folderNodeId, name: typeof detail.name === "string" ? detail.name : undefined };
  if (typeof detail?.sourceId === "string") return { sourceId: detail.sourceId, name: typeof detail.name === "string" ? detail.name : undefined };
  return null;
}

/**
 * Mounted once by the knowledge layout. Any surface — row menu, palette,
 * document header — opens it through requestShare(), the same way they ask
 * for the details panel.
 */
export function ShareLinkDialogHost() {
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
  return (
    <ShareLinkDialog
      target={target}
      onRetarget={setTarget}
      onOpenChange={(next) => {
        if (!next) setTarget(null);
      }}
    />
  );
}
