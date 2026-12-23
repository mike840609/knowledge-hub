"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SHARE_REQUEST_EVENT, type ShareTarget } from "@/components/actions/action-menu";

const ShareLinkDialog = dynamic(() => import("./share-link-dialog").then(module => module.ShareLinkDialog));

function parseTarget(detail: Partial<{ documentId: unknown; folderNodeId: unknown; sourceId: unknown; name: unknown }> | null | undefined): ShareTarget | null {
  if (typeof detail?.documentId === "string") return { documentId: detail.documentId };
  if (typeof detail?.folderNodeId === "string") return { folderNodeId: detail.folderNodeId, name: typeof detail.name === "string" ? detail.name : undefined };
  if (typeof detail?.sourceId === "string") return { sourceId: detail.sourceId, name: typeof detail.name === "string" ? detail.name : undefined };
  return null;
}

type Request = { target: ShareTarget | null; anchor: HTMLElement | null };

/**
 * Mounted once by the knowledge layout. Any surface — row menu, palette,
 * document header — opens it through requestShare(), the same way they ask
 * for the details panel.
 */
export function ShareLinkDialogHost() {
  const [request, setRequest] = useState<Request>();
  const current = useRef(request);
  current.current = request;
  const busy = useRef(false);
  const close = () => setRequest((previous) => previous && { ...previous, target: null });
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<Parameters<typeof parseTarget>[0] & { anchor?: unknown }>).detail;
      const target = parseTarget(detail);
      if (!target) return;
      const anchor = detail?.anchor instanceof HTMLElement ? detail.anchor : null;
      // The button it hangs from closes it too, but not while a request is out: its answer would be missed.
      if (anchor && current.current?.target && current.current.anchor === anchor) {
        if (!busy.current) close();
      } else setRequest({ target, anchor });
    };
    window.addEventListener(SHARE_REQUEST_EVENT, open);
    return () => window.removeEventListener(SHARE_REQUEST_EVENT, open);
  }, []);

  // A popover hangs from a button of the page it was opened on.
  const pathname = usePathname();
  useEffect(() => {
    if (current.current?.anchor) close();
  }, [pathname]);

  const anchor = request?.anchor;
  const open = Boolean(request?.target);
  useEffect(() => {
    if (!anchor || !open) return;
    anchor.setAttribute("aria-expanded", "true");
    anchor.setAttribute("data-popup-open", "");
    return () => {
      anchor.setAttribute("aria-expanded", "false");
      anchor.removeAttribute("data-popup-open");
    };
  }, [anchor, open]);

  if (request === undefined) return null;
  return (
    <ShareLinkDialog
      target={request.target}
      anchor={request.anchor}
      onBusyChange={(next) => { busy.current = next; }}
      onRetarget={(target) => setRequest({ target, anchor: request.anchor })}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    />
  );
}
