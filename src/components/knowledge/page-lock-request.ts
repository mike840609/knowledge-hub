"use client";

import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";
import { lockedPage, unlockedPage } from "./organize-messages";

/**
 * Asked of the open editor before its page is locked (page lock design): send what is unsaved now, and hand back
 * the save so the lock waits for it. A lock taken mid-sentence must not strand the last keystrokes.
 */
export const DOCUMENT_FLUSH_EVENT = "kh:document-flush";
export type DocumentFlushRequest = { documentId: string; wait: (pending: Promise<unknown>) => void };

async function flushOpenEditor(documentId: string): Promise<void> {
  const pending: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent<DocumentFlushRequest>(DOCUMENT_FLUSH_EVENT, { detail: { documentId, wait: (save) => pending.push(save) } }));
  await Promise.allSettled(pending);
}

export type PageLockState = { locked: boolean; lockedAt: string | null; lockedBy: string | null };

/** Locks or unlocks a page. The server decides whether this caller may; a refusal is thrown as it came. */
export async function requestPageLock(documentId: string, locked: boolean): Promise<PageLockState> {
  if (locked) await flushOpenEditor(documentId);
  return governanceRequest<PageLockState>(`/api/documents/${documentId}/lock`, "PUT", { locked });
}

/**
 * What the menu, the palette and the Locked chip all do: ask, then say what happened in the toast (announced, as the
 * page's one status region), then refresh, so the server renders the page read-only or editable again.
 */
export async function togglePageLock(
  input: { documentId: string; title: string; locked: boolean },
  toast: (request: { message: string; tone?: "default" | "danger" }) => void,
  refresh: () => void,
): Promise<boolean> {
  try {
    await requestPageLock(input.documentId, input.locked);
  } catch (failure) {
    toast({ message: governanceFailure(failure).message, tone: "danger" });
    return false;
  }
  toast({ message: input.locked ? lockedPage(input.title) : unlockedPage(input.title) });
  refresh();
  return true;
}
