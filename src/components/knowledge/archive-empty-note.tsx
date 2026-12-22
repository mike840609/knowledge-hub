"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTreeMutations } from "./use-tree-mutations";

export function ArchiveEmptyNote({ workspaceId, documentId, sourceId, revisionId, cancel = false }: {
  workspaceId: string; documentId: string; sourceId: string; revisionId: string; cancel?: boolean;
}) {
  const mutations = useTreeMutations(workspaceId);
  const [busy, setBusy] = useState(false);
  return <Button type="button" size={cancel ? "md" : "sm"} variant="ghost" disabled={busy}
    title="Archive this empty note. You can undo this."
    onClick={async () => {
      setBusy(true);
      try {
        await mutations.archiveDocument({ documentId, sourceId, expectedRevisionId: revisionId, title: "Untitled" });
      } finally { setBusy(false); }
    }}>{cancel ? <><X size={14} aria-hidden="true" />Cancel empty note</> : "Archive"}</Button>;
}
