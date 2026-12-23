"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Timestamp } from "@/components/ui/timestamp";
import { Button } from "@/components/ui/button";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { governanceRequest, governanceFailure, GovernanceError, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { refreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { useHydrated } from "@/components/shell/use-hydrated";

const RevisionChanges = dynamic(() => import("./revision-changes").then(module => module.RevisionChanges), { loading: () => null });
type Revision = { id: string; revisionNo: number; title: string; markdown: string; createdAt?: Date | string };
export function RevisionRestore({ documentId, href, historical, current, editable }: { documentId: string; href: string; historical: Revision; current: Revision; editable: boolean }) {
  const router = useRouter(); const hydrated = useHydrated(); const { confirmed, access } = useWorkspaceAuthorization();
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<GovernanceFailure | null>(null);
  async function restore() {
    setBusy(true); setError(null);
    try {
      await governanceRequest(`/api/documents/${documentId}/restore-revision`, "POST", { revisionNo: historical.revisionNo, expectedCurrentRevisionId: current.id });
      refreshOnArrival(href); router.push(href);
    } catch (e) { setError(governanceFailure(e)); setBusy(false); }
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
