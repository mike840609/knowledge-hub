/**
 * Asked of the open editor before an action works on the saved document: send what is unsaved now, and hand
 * back that save so the action can wait for it. Lock page asked first (page lock design); Duplicate, Download
 * Markdown, Archive and Copy for Agent ask too (operation gaps design, part 1).
 */
export const DOCUMENT_FLUSH_EVENT = "kh:document-flush";
export type DocumentFlushRequest = { documentId: string; wait: (pending: Promise<unknown>) => void };

/** The page's last words are not saved, so an action on the saved document would work without them. */
export class UnsavedDocumentError extends Error {}

async function askOpenEditor(documentId: string): Promise<PromiseSettledResult<unknown>[]> {
  const pending: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent<DocumentFlushRequest>(DOCUMENT_FLUSH_EVENT, { detail: { documentId, wait: (save) => pending.push(save) } }));
  return Promise.allSettled(pending);
}

/** For Lock: a lock taken mid-sentence must not strand the last keystrokes, but a refused save does not stop it. */
export async function flushOpenEditor(documentId: string): Promise<void> {
  await askOpenEditor(documentId);
}

/** For what reads or closes the saved document. Throws `UnsavedDocumentError` when the open editor could not save. */
export async function saveOpenEditor(documentId: string): Promise<void> {
  if ((await askOpenEditor(documentId)).some((save) => save.status === "rejected")) throw new UnsavedDocumentError("The open document could not be saved.");
}
