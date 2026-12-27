"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Timestamp } from "@/components/ui/timestamp";
import { Button } from "@/components/ui/button";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { governanceRequest, governanceFailure, GovernanceError, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { refreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { useHydrated } from "@/components/shell/use-hydrated";
import { useToast } from "@/components/ui/toast";
import { offerTitleLinks } from "./title-link-update";

const RevisionChanges = dynamic(() => import("./revision-changes").then(module => module.RevisionChanges), { loading: () => null });
type Revision = { id: string; revisionNo: number; title: string; markdown: string; createdAt?: Date | string };
export function RevisionRestore({ documentId, href, historical, current, editable }: { documentId: string; href: string; historical: Revision; current: Revision; editable: boolean }) {
  const router = useRouter(); const toast = useToast(); const hydrated = useHydrated(); const { confirmed, access } = useWorkspaceAuthorization();
  const [comparing, setComparing] = useState(false);
  const [sending, setSending] = useState(false); const [refreshing, startRefresh] = useTransition(); const busy = sending || refreshing;
  const [error, setError] = useState<GovernanceFailure | null>(null);
  async function restore() {
    setSending(true); setError(null);
    try {
      await governanceRequest(`/api/documents/${documentId}/restore-revision`, "POST", { revisionNo: historical.revisionNo, expectedCurrentRevisionId: current.id });
      refreshOnArrival(href); router.push(href);
      // The restored title is a rename: links by the title it replaces are offered an update on arrival.
      if (historical.title !== current.title) void offerTitleLinks(toast, documentId, current.title);
    } catch (e) {
      const failure = governanceFailure(e);
      setSending(false);
      if (failure.code !== "REVISION_CONFLICT") { setError(failure); return; }
      // The page was rendered over an older version, and would send it again for ever. What a restore would replace is no
      // longer what the reader compared, so the page shows it and asks once more (operation gaps design, part 1).
      setError({ ...failure, message: "This document has changed since you opened this page. The comparison now shows its current version. Review it, then restore again." });
      startRefresh(() => router.refresh());
    }
  }
  return <section className="mb-4 space-y-3 border-b border-kh-border pb-4">
    <details onToggle={event => setComparing(event.currentTarget.open)}><summary className="kh-focus-ring rounded-md text-body text-kh-link">Compare revision {historical.revisionNo} with current revision {current.revisionNo}</summary>
      {comparing && <RevisionChanges caption={`Changed lines from revision ${historical.revisionNo} to ${current.revisionNo}`} historical={historical} current={current} beforeLabel={`Revision ${historical.revisionNo}`} afterLabel={`Revision ${current.revisionNo}`}>
        <p className="text-caption text-kh-text-muted">Revision {historical.revisionNo}{historical.createdAt ? <> · <Timestamp value={historical.createdAt} /></> : null} → Revision {current.revisionNo}{current.createdAt ? <> · <Timestamp value={current.createdAt} /></> : null}</p>
      </RevisionChanges>}
    </details>
    {editable && access.actions.canWrite && <><p className="text-caption text-kh-text-muted">Restoring saves this content as a new version. Existing history is preserved.</p><Button variant="secondary" disabled={!hydrated || !confirmed || busy} onClick={() => void restore()}>{busy ? "Restoring…" : `Restore revision ${historical.revisionNo}`}</Button></>}
    <GovernanceError error={error} />
  </section>;
}
