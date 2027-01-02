"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { GovernanceError, governanceFailure, governanceRequest, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { saveOpenEditor, UnsavedDocumentError } from "./document-flush";
import { RecipientPicker, type Recipient } from "./recipient-picker";

type Named = { userId: string; name: string; nameEn: string | null; empId: string };
type Proposal = Named & { id: string; orgCode: string; proposedByName: string | null };

const personText = (person: Named) => [person.name, person.empId, person.nameEn].filter(Boolean).join(" · ");

/**
 * Who a named share names (`onCount` must be stable, it is a dependency of the load): who a recipient proposed, to approve or
 * decline, the people now, a way to add more, and a way to take one away. Each change is its own request, so what is listed is
 * what the server holds after it answers.
 */
export function NamedShareRecipients({ linkId, documentId, onCount }: {
  linkId: string;
  /** Only a direct document grant depends on the open editor's save. */
  documentId?: string;
  onCount: (linkId: string, count: number) => void;
}) {
  const [people, setPeople] = useState<Named[] | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [pending, setPending] = useState<Recipient[]>([]);
  const [status, setStatus] = useState<"saving" | "updating" | null>(null);
  const busy = status !== null;
  const [error, setError] = useState<GovernanceFailure | null>(null);
  const url = `/api/share-links/${linkId}/recipients`;
  const operation = useRef(0);
  useLayoutEffect(() => {
    setStatus(null);
    return () => { operation.current += 1; };
  }, [linkId, documentId]);

  const load = useCallback(async () => {
    const [{ recipients }, proposed] = await Promise.all([
      governanceRequest<{ recipients: Named[] }>(url),
      governanceRequest<{ proposals: Proposal[] }>(`/api/share-links/${linkId}/proposals`),
    ]);
    setPeople(recipients);
    setProposals(proposed.proposals);
    onCount(linkId, recipients.length);
  }, [url, linkId, onCount]);

  useEffect(() => {
    load().catch((failure) => setError(governanceFailure(failure)));
  }, [load]);

  const change = async (action: "add" | "approve" | "remove" | "decline", request: () => Promise<unknown>) => {
    // Closing the panel or restricting access supersedes an expansion still waiting on the editor.
    const id = ++operation.current;
    setError(null);
    try {
      if (documentId && (action === "add" || action === "approve")) {
        setStatus("saving");
        await saveOpenEditor(documentId);
        if (id !== operation.current) return false;
      }
      setStatus("updating");
      await request();
      if (id !== operation.current) return false;
      await load();
      return id === operation.current;
    } catch (failure) {
      if (id === operation.current) setError(failure instanceof UnsavedDocumentError
        ? { code: "UNSAVED", message: "Your changes were not saved. No one was added. Save the document and try again." }
        : governanceFailure(failure));
      return false;
    } finally {
      if (id === operation.current) setStatus(null);
    }
  };

  // A decision settles Inbox entries (the owner's request, the others' notices): the badge counts again, as the Inbox's own decision makes it.
  const decide = (proposalId: string, decision: "approve" | "decline") => change(decision, async () => {
    await governanceRequest(`/api/share-links/${linkId}/proposals/${proposalId}/${decision}`, "POST");
    window.dispatchEvent(new Event("kh:notification-changed"));
  });

  return (
    <div className="space-y-3 border-t border-kh-border pt-3">
      {proposals.length > 0 ? (
        <div className="space-y-1">
          <p className="text-caption font-medium text-kh-text-muted">Pending approval</p>
          <ul aria-label="Pending approval" className="divide-y divide-kh-border">
            {proposals.map((proposal) => (
              <li key={proposal.id} className="flex items-center gap-3 py-1">
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-body-sm text-kh-text">{personText(proposal)}</span>
                    <span className="shrink-0 text-caption text-kh-text-muted">{proposal.orgCode}</span>
                  </span>
                  <span className="block truncate text-caption text-kh-text-muted">proposed by {proposal.proposedByName ?? "someone"}</span>
                </span>
                <Button variant="secondary" size="sm" type="button" disabled={busy} aria-label={`Approve adding ${proposal.name}`} onClick={() => void decide(proposal.id, "approve")}>
                  Approve
                </Button>
                <Button variant="ghost" size="sm" type="button" disabled={status === "updating"} aria-label={`Decline adding ${proposal.name}`} onClick={() => void decide(proposal.id, "decline")}>
                  Decline
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {people === null ? null : people.length === 0 ? (
        <p className="text-body-sm text-kh-text-muted">No one yet — only you can open it.</p>
      ) : (
        <ul aria-label="People who can open this link" className="divide-y divide-kh-border">
          {people.map((person) => (
            <li key={person.userId} className="flex items-center justify-between gap-3 py-1">
              <span className="min-w-0 truncate text-body-sm text-kh-text">{personText(person)}</span>
              <Button variant="ghost" size="sm" type="button" disabled={status === "updating"} aria-label={`Remove ${person.name} from this link`} onClick={() => void change("remove", () => governanceRequest(`${url}/${person.userId}`, "DELETE"))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <RecipientPicker value={pending} onChange={setPending} disabled={busy} exclude={[...(people ?? []).map((person) => person.userId), ...proposals.map((proposal) => proposal.userId)]} label="Add people to this link" />
        </div>
        <Button
          variant="secondary"
          size="md"
          type="button"
          disabled={busy || pending.length === 0}
          onClick={async () => { if (await change("add", () => governanceRequest(url, "POST", { userIds: pending.map((person) => person.id) }))) setPending([]); }}
        >
          Add
        </Button>
      </div>
      <GovernanceError error={error} />
    </div>
  );
}
