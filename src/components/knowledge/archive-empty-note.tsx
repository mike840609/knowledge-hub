"use client";

import { useState } from "react";
import { Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { newDocumentOrigin } from "./new-note-starter";
import { useTreeMutations } from "./use-tree-mutations";

/** On the page itself (`offer`) it says what it does; in Home's list of empty documents, the list does. */
export function ArchiveEmptyNote({ workspaceId, documentId, sourceId, revisionId, title, offer = false, ready = true }: {
  workspaceId: string; documentId: string; sourceId: string; revisionId: string; title: string; offer?: boolean;
  /** False while a save is on its way: `revisionId` is then about to be out of date. */
  ready?: boolean;
}) {
  const mutations = useTreeMutations(workspaceId);
  const [busy, setBusy] = useState(false);
  return <Button type="button" size={offer ? "md" : "sm"} variant="ghost" disabled={busy || !ready}
    title="Archive this empty document. You can undo this."
    onClick={async () => {
      setBusy(true);
      try {
        await mutations.archiveDocument({ documentId, sourceId, expectedRevisionId: revisionId, title, returnTo: newDocumentOrigin(documentId) });
      } finally { setBusy(false); }
    }}>{offer ? <><Archive size={14} aria-hidden="true" />Archive empty document</> : "Archive"}</Button>;
}
