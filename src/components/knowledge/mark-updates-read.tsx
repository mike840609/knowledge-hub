"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Clears every folder's updates up to the newest one shown (2026-12-28-ui-review-second-round-design.md §3). */
export function MarkUpdatesRead({ workspaceId, through }: { workspaceId: string; through: string }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // The refresh also drops the pages kept for Back, Insights among them, which still count what was unread.
  const [refreshing, startRefresh] = useTransition();
  async function mark() {
    setSending(true); setFailed(false);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/updates/read`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ through }) });
      if (!response.ok) throw new Error();
      startRefresh(() => router.refresh());
    } catch { setFailed(true); } finally { setSending(false); }
  }
  return <>
    <Button type="button" variant="ghost" disabled={sending || refreshing} onClick={() => void mark()}><CheckCheck className="size-4" aria-hidden="true" />Mark all read</Button>
    {failed ? <p role="alert" className="text-body-sm text-kh-danger">Could not mark the updates read. Try again.</p> : null}
  </>;
}
