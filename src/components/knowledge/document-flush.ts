import type { DocumentAutosave } from "@/lib/document-autosave";
import { SAVING_FIRST, notSavedFirst } from "./organize-messages";

/**
 * Asked of the open editor before an action works on the saved document: send what is unsaved now, and hand
 * back that save so the action can wait for it. Lock page asked first (page lock design); Duplicate, Download
 * Markdown, Archive and Copy for Agent ask too (operation gaps design, part 1), and Sign out, of any open page.
 */
export const DOCUMENT_FLUSH_EVENT = "kh:document-flush";
/** `once`: one save is enough, whatever is typed during it. Without `documentId`, whichever document is open. */
export type DocumentFlushRequest = { documentId?: string; once?: boolean; wait: (pending: Promise<unknown>) => void };

/** The page's last words are not saved, so an action on the saved document would work without them. */
export class UnsavedDocumentError extends Error {}

async function askOpenEditor(documentId: string | undefined, once?: boolean): Promise<PromiseSettledResult<unknown>[]> {
  const pending: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent<DocumentFlushRequest>(DOCUMENT_FLUSH_EVENT, { detail: { documentId, once, wait: (save) => pending.push(save) } }));
  return Promise.allSettled(pending);
}

/** For Lock: a lock taken mid-sentence must not strand the last keystrokes, but a refused save does not stop it. */
export async function flushOpenEditor(documentId: string): Promise<void> {
  await askOpenEditor(documentId, true);
}

/** For what reads or closes the saved document. Throws `UnsavedDocumentError` when the open editor could not save. */
export async function saveOpenEditor(documentId?: string): Promise<void> {
  if ((await askOpenEditor(documentId)).some((save) => save.status === "rejected")) throw new UnsavedDocumentError("The open document could not be saved.");
}

/** After this long the reader is told what an action waits for. */
export const SLOW_MS = 800;
const underWay = new Set<string>();

/**
 * Runs what reads or closes the saved document once the open page is saved, or says why it did not. The same action
 * chosen again before it is done is the same wish, not a second one.
 */
export async function onceSaved(
  done: Parameters<typeof notSavedFirst>[0],
  documentId: string,
  toast: (request: { message: string; tone?: "danger" }) => void,
  run: () => unknown,
): Promise<void> {
  const key = `${done}:${documentId}`;
  if (underWay.has(key)) return;
  underWay.add(key);
  const slow = setTimeout(() => toast({ message: SAVING_FIRST }), SLOW_MS);
  try {
    await saveOpenEditor(documentId);
    clearTimeout(slow);
    await run();
  } catch (failure) {
    if (!(failure instanceof UnsavedDocumentError)) throw failure;
    toast({ message: notSavedFirst(done), tone: "danger" });
  } finally {
    clearTimeout(slow);
    underWay.delete(key);
  }
}

/** The saves one action waits for. Somebody who goes on typing past them keeps the rest in the page and its draft. */
const MOST_SAVES = 3;

/**
 * The editor's side: settles once nothing on the page is unsaved. `collect` hands the writer what the editor holds; it
 * is asked again after each save, for the words typed meanwhile. `composed` settles when no word is being composed with
 * an input method, which holds saving back. `recover` is given one failure to put right (a merge under way, a retry), so
 * an action is not refused for a save that succeeds a moment later.
 */
export async function saveEverything(writer: DocumentAutosave, { collect, composed, recover, once }: {
  collect: () => void;
  composed: () => Promise<void>;
  recover: (failure: unknown) => Promise<unknown>;
  once?: boolean;
}): Promise<void> {
  let recovered = false;
  for (let saves = once ? 1 : MOST_SAVES; saves > 0; saves--) {
    await composed();
    collect();
    try {
      await writer.saveCurrent({ afterLeaving: true });
    } catch (failure) {
      // Without a failed save the page is paused (a recovered draft waits for a decision, or access is gone), or it is closed.
      if (!writer.error || recovered) throw failure;
      recovered = true;
      await recover(failure);
      if (writer.error) throw writer.error;
      // What the recovery left to send is not one more save of new words.
      saves++;
    }
    collect();
    if (!writer.dirty) return;
  }
}
