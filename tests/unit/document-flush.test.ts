// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DOCUMENT_FLUSH_EVENT, UnsavedDocumentError, flushOpenEditor, saveOpenEditor, type DocumentFlushRequest } from "@/components/knowledge/document-flush";

const editors: EventListener[] = [];
/** An open editor: it answers for its own document only, as `EditableDocument` does. */
function openEditor(documentId: string, save: () => Promise<unknown>) {
  const listener = (event: Event) => {
    const request = (event as CustomEvent<DocumentFlushRequest>).detail;
    if (request.documentId === documentId) request.wait(save());
  };
  editors.push(listener);
  window.addEventListener(DOCUMENT_FLUSH_EVENT, listener);
}
afterEach(() => { for (const listener of editors.splice(0)) window.removeEventListener(DOCUMENT_FLUSH_EVENT, listener); });

/** Whether a promise has settled by now, without waiting for it. */
async function settled(promise: Promise<unknown>) {
  let done = false;
  void promise.then(() => { done = true; }, () => { done = true; });
  await new Promise(resolve => setTimeout(resolve, 0));
  return done;
}

describe("saving the open editor before an action reads the document (operation gaps design, part 1)", () => {
  it("answers at once for a document no editor holds open", async () => {
    openEditor("other", () => new Promise(() => {}));
    await expect(saveOpenEditor("doc")).resolves.toBeUndefined();
  });

  it("waits for the open editor's save", async () => {
    let finish!: () => void;
    openEditor("doc", () => new Promise<void>(resolve => { finish = resolve; }));
    const saving = saveOpenEditor("doc");
    expect(await settled(saving)).toBe(false);
    finish();
    await expect(saving).resolves.toBeUndefined();
  });

  it("fails when the save does, whatever the reason", async () => {
    openEditor("doc", () => Promise.reject(new Error("conflict")));
    await expect(saveOpenEditor("doc")).rejects.toBeInstanceOf(UnsavedDocumentError);
  });

  it("lets Lock go on after a failed save, as the page lock design records", async () => {
    openEditor("doc", () => Promise.reject(new Error("conflict")));
    await expect(flushOpenEditor("doc")).resolves.toBeUndefined();
  });
});
