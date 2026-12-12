"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useTreeMutations } from "./use-tree-mutations";

export function ArchiveEmptyNote({ workspaceId, documentId, sourceId, revisionId, cancel = false }: {
  workspaceId: string; documentId: string; sourceId: string; revisionId: string; cancel?: boolean;
}) {
  const mutations = useTreeMutations(workspaceId);
  const [busy, setBusy] = useState(false);
  return <Button type="button" size="sm" variant="ghost" disabled={busy}
    title="Archive this empty note. You can undo this."
    onClick={async () => {
      setBusy(true);
      try {
        await mutations.archiveDocument({ documentId, sourceId, expectedRevisionId: revisionId, title: "Untitled" });
      } finally { setBusy(false); }
    }}>{cancel ? "Cancel empty note" : "Archive"}</Button>;
}
