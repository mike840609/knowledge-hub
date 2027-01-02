"use client";

import { useEffect } from "react";
import { forgetAccountFolders } from "@/components/imports/folder-handle-store";
import { clearDiagramCache } from "@/components/knowledge/diagram-cache";
import type { DeletedAccount } from "@/modules/identity/ports/account-deletion-store";

/** Keep device preferences and keys belonging to other people using this browser. */
function forgetDrafts(identityId: string, workspaceId?: string) {
  const prefixes = ["templates", "searches", "move", "reading", "caret", "draft:edit", "draft:new", "review-draft:user"]
    .map(name => `kh:${name}:${identityId}:`);
  const keys = new Set<string>();
  if (workspaceId) {
    for (const name of ["favorites-migrated", "document-shortcuts", "tree-filter", "tree-filter-open", "tree-expanded"]) {
      keys.add(`kh:${name}:${workspaceId}`);
    }
    prefixes.push(`kh:tree-collapsed:${workspaceId}:`, `km:import-exclusions:${workspaceId}:`, `kh:persistent:/api/workspaces/${workspaceId}/personal:`);
  }
  for (const area of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[area];
      for (const key of Object.keys(storage)) {
        if (keys.has(key) || prefixes.some(prefix => key.startsWith(prefix))) storage.removeItem(key);
      }
    } catch { /* A browser may block either store independently. */ }
  }
}

export async function clearAccountStorage(identityId: string, workspaceId?: string, removed?: DeletedAccount) {
  forgetDrafts(identityId, workspaceId);
  clearDiagramCache();
  if (removed) await forgetAccountFolders(removed.sourceIds, removed.snapshotIds);
}

function deletionKey(identityId: string) { return `kh:account-deleted:${identityId}`; }

async function leave(identityId: string, workspaceId?: string, removed?: DeletedAccount) {
  const page = document.querySelector("main");
  if (page) page.inert = true;
  // After a confirmed deletion the editor must not save a draft on the way out.
  const discard = (event: Event) => {
    event.stopImmediatePropagation();
    forgetDrafts(identityId, workspaceId);
  };
  window.addEventListener("beforeunload", discard, true);
  window.addEventListener("pagehide", discard, true);
  document.addEventListener("visibilitychange", discard, true);
  // A blocked IndexedDB must never strand a deleted account on screen.
  try {
    await Promise.race([clearAccountStorage(identityId, workspaceId, removed), new Promise(resolve => setTimeout(resolve, 1500))]);
  } finally {
    window.location.replace("/login");
  }
}

export function finishAccountDeletion(identityId: string, workspaceId: string, removed: DeletedAccount) {
  try {
    const key = deletionKey(identityId);
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
  } catch { /* The database check invalidates sessions even without tab notifications. */ }
  return leave(identityId, workspaceId, removed);
}

/** Only an open tab displaying the erased identity should discard its drafts. */
export function useDeletedSession(identityId?: string | null, workspaceId?: string) {
  useEffect(() => {
    if (!identityId) return;
    function onStorage(event: StorageEvent) {
      if (identityId && event.key === deletionKey(identityId) && event.newValue === "1") void leave(identityId, workspaceId);
    }
    // A frozen page may have missed the storage event. Check with the server before using it again.
    function onRestore(event: PageTransitionEvent) { if (event.persisted) window.location.reload(); }
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onRestore);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [identityId, workspaceId]);
}
