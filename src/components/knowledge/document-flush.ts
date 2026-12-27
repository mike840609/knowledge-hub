import type { DocumentAutosave } from "@/lib/document-autosave";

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

/**
 * The editor's side: settles once nothing on the page is unsaved. `collect` hands the writer what the editor holds; it
 * is asked again after each save, for the words typed meanwhile. `recover` is given one failure to put right (a merge
 * under way, a retry), so an action is not refused for a save that succeeds a moment later.
 */
export async function saveEverything(writer: DocumentAutosave, { collect, recover }: { collect: () => void; recover: (failure: unknown) => Promise<unknown> }): Promise<void> {
  let recovered = false;
  do {
    collect();
    try {
      await writer.saveCurrent({ afterLeaving: true });
    } catch (failure) {
      // Without a failed save the page is paused (composing, or a recovered draft waits for a decision), or it is gone.
      if (!writer.error || recovered) throw failure;
      recovered = true;
      await recover(failure);
      if (writer.error) throw writer.error;
    }
    collect();
  } while (writer.dirty);
}
