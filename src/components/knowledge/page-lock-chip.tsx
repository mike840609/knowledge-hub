"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Popover } from "@base-ui-components/react/popover";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useDisplayTimeZone } from "@/components/ui/timestamp";
import { formatDateTime } from "@/lib/format-date";
import { togglePageLock } from "./page-lock-request";

export type PageLock = { lockedByName: string | null; lockedAt: Date | string };

/**
 * A locked page's state, first in the meta line (page lock design): the lock glyph and the word, in `Badge`
 * geometry, like Read only beside it. It is a button, so a keyboard reaches it; its popover says who locked the page
 * and when, and for a reader who may edit it holds Unlock page — one Tab and Enter from the title, without the menu.
 */
export function PageLockChip({ lock, documentId, title, canUnlock }: { lock: PageLock; documentId: string; title: string; canUnlock: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const zone = useDisplayTimeZone();
  const [busy, setBusy] = useState(false);
  const who = lock.lockedByName ?? "someone";
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Locked by ${who}`}
        data-page-lock=""
        className="kh-focus-ring inline-flex items-center gap-1 rounded-sm border border-kh-border bg-kh-bg-subtle px-1.5 py-0.5 text-caption font-medium text-kh-text-muted hover:text-kh-text"
      >
        <Lock className="h-3 w-3" aria-hidden="true" /><span>Locked</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-[80]">
          <Popover.Popup className="max-w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-kh-border bg-kh-bg-raised px-3 py-2 text-body-sm text-kh-text shadow-popover outline-none transition-[opacity,transform] duration-120 ease-out data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0">
            <Popover.Title className="font-medium">Page locked</Popover.Title>
            <Popover.Description render={<p className="mt-1 text-kh-text-muted" />}>
              Locked by {who}, {formatDateTime(new Date(lock.lockedAt), zone)}. It can be read and discussed; nobody can edit it until it is unlocked.
            </Popover.Description>
            {canUnlock ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-2"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const done = await togglePageLock({ documentId, title, locked: false }, toast, () => router.refresh());
                  if (!done) setBusy(false);
                }}
              >
                Unlock page
              </Button>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
