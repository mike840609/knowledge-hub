"use client";

import { Images } from "lucide-react";
import { useEffect, useState } from "react";
import { MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import type { InsertImages } from "@/lib/note-images";
import { onDemand } from "@/lib/on-demand";

/** Its code did not arrive (offline, or replaced by a deploy). The next opening asks for it again. */
function Unavailable() {
  const showToast = useToast();
  useEffect(() => showToast({ message: "Could not open the image library. Please try again.", tone: "danger" }), [showToast]);
  return null;
}
const ImageLibraryDialog = onDemand(() => import("./image-library-dialog").then(module => module.ImageLibraryDialog), { failed: <Unavailable /> });

/**
 * The writer's earlier uploads: a menu item beside Insert image, and the dialog it opens. Draw the dialog outside a
 * form, and outside the element that takes dropped and pasted images: a portal's events reach both.
 */
export function useImageLibrary({ workspaceId, documentId, parentId, disabled, prepareInsertion }: {
  workspaceId: string;
  documentId?: string;
  parentId?: string;
  disabled: boolean;
  prepareInsertion: () => InsertImages | null;
}) {
  const [opening, setOpening] = useState<{ number: number; insert: InsertImages; returnTo: Element | null } | null>(null);
  const [open, setOpen] = useState(false);
  const target = documentId ? `?documentId=${documentId}` : parentId ? `?parentId=${parentId}` : "";

  function show() {
    // The caret is the place. It is remembered before the dialog takes the focus away from it.
    const insert = prepareInsertion();
    if (!insert) return;
    setOpening(last => ({ number: (last?.number ?? 0) + 1, insert, returnTo: document.activeElement }));
    setOpen(true);
  }

  return {
    menuItem: (
      <MenuItem disabled={disabled} onClick={show}>
        <Images className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Image library</span>
      </MenuItem>
    ),
    dialog: opening && (
      <ImageLibraryDialog key={opening.number} open={open} onClose={() => setOpen(false)} workspaceId={workspaceId} target={target}
        insert={opening.insert} returnTo={opening.returnTo instanceof HTMLElement ? opening.returnTo : null} />
    ),
  };
}
