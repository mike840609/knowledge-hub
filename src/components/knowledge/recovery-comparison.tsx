"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@base-ui-components/react/dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";
import type { DocumentContent } from "@/lib/document-autosave";
import { duplicateMarkdown, duplicateTitle } from "@/lib/duplicate-document";
import { buildRecoveryMarkdown } from "@/lib/recovery-markdown";
import { RevisionChanges } from "./revision-changes";
import { documentPath } from "./rendered-links";

type Latest = DocumentContent & { revisionId: string };
type Created = { sourceId: string; documentId: string };

/** The editor stays paused behind the dialog. Only the revision displayed here can be replaced. */
export function RecoveryComparison({ documentId, workspaceId, draft, mine, metadata, writable, onClose, onSaved }: {
  documentId: string;
  workspaceId: string;
  draft: boolean;
  mine: DocumentContent;
  metadata: Record<string, unknown>;
  writable: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [latest, setLatest] = useState<Latest>();
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState("");
  const endpoint = `/api/documents/${documentId}`;
  useEffect(() => {
    let live = true;
    void governanceRequest<Latest>(endpoint + "/peek?brief").then(result => {
      if (live) setLatest(result);
    }).catch(() => {
      if (live) setLoadFailed(true);
    });
    return () => { live = false; };
  }, [endpoint, attempt]);

  async function replace() {
    if (!latest || busy || !writable) return;
    setBusy(true);
    setMessage("");
    try {
      await governanceRequest(endpoint, "PATCH", {
        title: mine.title, markdown: mine.markdown, expectedCurrentRevisionId: latest.revisionId, updateMetadataTitle: true,
      });
      onSaved();
    } catch (error) {
      setBusy(false);
      const failure = governanceFailure(error);
      if (failure.code === "REVISION_CONFLICT") {
        setLatest(undefined);
        setMessage("The saved version changed again. Review the updated comparison before replacing it.");
        setAttempt(value => value + 1);
      } else setMessage(failure.message);
    }
  }

  async function saveCopy() {
    if (busy || !writable || copy) return;
    setBusy(true);
    setMessage("");
    try {
      // Use the existing recovery import so frontmatter survives along with the body.
      const title = duplicateTitle(mine.title);
      const metadataTitle = typeof metadata.title === "string" && metadata.title.trim();
      const markdown = metadataTitle ? mine.markdown : duplicateMarkdown(mine.markdown, title);
      const output = await buildRecoveryMarkdown({ title, markdown, metadata });
      const created = await governanceRequest<Created>(`/api/workspaces/${workspaceId}/documents`, "POST", {
        filename: "copy.kh-recovery.md", markdown: output.markdown,
      });
      setCopy(documentPath(workspaceId, created.sourceId, created.documentId));
    } catch (error) { setMessage(governanceFailure(error).message); }
    finally { setBusy(false); }
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Backdrop className={dialogBackdropClasses()} />
      <Dialog.Popup className={dialogPopupClasses("flex max-h-[90dvh] w-[min(46rem,94vw)] flex-col gap-3")}>
        <Dialog.Title className="pr-8 text-title font-semibold">{draft ? "Preview draft" : "Compare changes"}</Dialog.Title>
        <Dialog.Description className="text-body-sm text-kh-text-muted">
          Removed lines are from the saved version. Added lines are from {draft ? "your recovered draft" : "your edits"}.
        </Dialog.Description>
        {message && <p role="alert" className="text-body-sm text-kh-danger">{message}</p>}
        <div className="min-h-0 overflow-auto [overflow-wrap:anywhere]">
          {latest ? <RevisionChanges historical={latest} current={mine} beforeLabel="Saved version" afterLabel={draft ? "Draft" : "My version"} />
            : loadFailed ? <div className="space-y-2">
              <p role="alert" className="text-body-sm">Could not load the saved version. Your text is still in the editor.</p>
              <Button variant="secondary" onClick={() => { setLoadFailed(false); setAttempt(value => value + 1); }}>Retry comparison</Button>
            </div>
              : <p role="status">Loading saved version…</p>}
        </div>
        {copy && <p role="status" className="text-body-sm">Copy saved in Notes. The original is unchanged.{" "}
          <a className="kh-focus-ring text-kh-link underline" href={copy} target="_blank" rel="noopener noreferrer">Open copy</a>
        </p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>Close</Button>
          {!copy && <Button variant="secondary" disabled={busy || !writable} onClick={() => void saveCopy()}>Save a copy</Button>}
          <Button disabled={busy || !latest || !writable} onClick={() => setConfirming(true)}>{draft ? "Restore draft" : "Keep my version"}</Button>
        </div>
        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Replace the saved version?"
          description="Your title and text will replace the saved version shown here. This creates a new revision."
          confirmLabel="Replace saved version" onConfirm={() => void replace()} />
        <DialogCloseButton disabled={busy} />
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
