"use client";

import { useId, useState, type RefObject } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DeletedAccount } from "@/modules/identity/ports/account-deletion-store";
import { isUuid } from "@/shared/ids/uuid";
import { finishAccountDeletion } from "./deleted-session";

function isReceipt(data: unknown): data is DeletedAccount {
  const ids = (value: unknown) => Array.isArray(value) && value.every(id => typeof id === "string" && isUuid(id));
  return !!data && typeof data === "object" && "sourceIds" in data && ids(data.sourceIds) &&
    "snapshotIds" in data && ids(data.snapshotIds);
}

const UNKNOWN_RESULT = "We couldn’t confirm deletion. Reload the page and check your account before trying again.";

export function DeleteAccount({ identityId, identityName, workspaceId, open, onOpenChange, returnFocus }: {
  identityId: string;
  identityName: string;
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const id = useId();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const confirmed = confirmation === "DELETE";

  async function erase() {
    if (!confirmed || pending) return;
    setPending(true);
    setError("");
    let problem = UNKNOWN_RESULT;
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "If-Match": `"${identityId}"` },
        body: JSON.stringify({ confirmation }),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      const result = await response.json();
      if (response.ok && isReceipt(result)) {
        await finishAccountDeletion(identityId, workspaceId, result);
        return;
      }
      if (response.status === 401) problem = "Your session ended. Sign in again to continue.";
      if (result?.error?.code === "IDENTITY_STATE_CHANGED") problem = "Your account changed. Reload the page before continuing.";
      if (result?.error?.code === "ACCOUNT_REQUIRES_OPERATOR") problem = "This account uses more than one sign-in method. Ask your operator to verify and delete it.";
      if (result?.error?.code === "LAST_TEAM_OWNER") problem = "Ask an administrator to add another owner to each team workspace first.";
    } catch {
      // A lost response can mean the commit succeeded. Never repeat it automatically.
    }
    setError(problem);
    setPending(false);
    setConfirmation("");
  }

  return (
    <ConfirmDialog open={open} title="Delete your Hub account?" returnFocus={returnFocus}
      description={<>This permanently deletes <strong className="break-words">{identityName}</strong>’s Hub account, My Space, notes, history, images, drafts, comments, share links and access tokens. You can’t undo this.</>}
      confirmLabel={pending ? "Deleting…" : "Delete account"} confirmDisabled={!confirmed}
      pending={pending} closeOnConfirm={false} onConfirm={() => void erase()}
      onOpenChange={next => { setConfirmation(""); setError(""); onOpenChange(next); }}>
      <p className="mt-3 text-body text-kh-text-muted">
        Your Google account stays active. Team history, others’ replies, exports and copies on your devices may remain. The operator sets how long backups are kept.
      </p>
      <Label htmlFor={id} className="mt-4">Type <strong>DELETE</strong> to confirm</Label>
      <Input id={id} className="mt-1" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={pending} />
      {error && <p className="mt-2 text-body text-kh-danger" role="alert">{error}</p>}
    </ConfirmDialog>
  );
}
