"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionIcon } from "@/components/actions/action-icon";
import { Button, buttonClasses } from "@/components/ui/button";

export type ArchivedLineProps = {
  /** The source is what was archived: its documents cannot come back before it does. */
  sourceArchived: boolean;
  /** Where that source is brought back; absent for a reader who may not see it. */
  sourceHref?: string;
  /** Puts the document back; absent for a reader who may not. */
  onRestore?: () => Promise<void>;
};

/** That a page is archived, said above its title, with the way back beside it. */
export function ArchivedLine({ sourceArchived, sourceHref, onRestore }: ArchivedLineProps) {
  const [busy, setBusy] = useState(false);
  return (
    // As high without its button as with it, so what is under it stands still whoever reads it.
    <div data-archived-line="" className="mt-2 flex min-h-11 items-center gap-2 rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-1 text-body-sm text-kh-text">
      <ActionIcon name="archive" className="size-4 shrink-0 text-kh-text-muted" />
      <p className="min-w-0 flex-1">{sourceArchived ? "This document’s source is archived." : "This document is archived."}</p>
      {sourceArchived ? sourceHref ? <Link href={sourceHref} className={buttonClasses({ variant: "secondary" })}>Manage source</Link> : null
        : onRestore ? <Button variant="secondary" disabled={busy} onClick={() => {
          setBusy(true);
          void onRestore().finally(() => setBusy(false));
        }}>{busy ? "Restoring…" : "Restore"}</Button> : null}
    </div>
  );
}
