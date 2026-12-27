// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOCUMENT_FLUSH_EVENT, UnsavedDocumentError, flushOpenEditor, saveEverything, saveOpenEditor, type DocumentFlushRequest } from "@/components/knowledge/document-flush";
import { DocumentAutosave, type DocumentContent } from "@/lib/document-autosave";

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

describe("what the open editor does before it answers", () => {
  const text = (markdown: string): DocumentContent => ({ title: "Plan", markdown });
  /** The writer over a server that answers each save in turn; `typed` is what the editor holds and has not handed over. */
  function editor(answers: (() => Promise<void>)[]) {
    let revision = 1;
    const written: string[] = [];
    const state: { typed?: string; settling: Promise<void> } = { settling: Promise.resolve() };
    const writer = new DocumentAutosave(text("Saved"), "r1", {
      write: async (content) => {
        await answers.shift()?.();
        written.push(content.markdown);
        return { revisionId: `r${++revision}`, revisionNo: revision, changed: true };
      },
      change: () => {}, saved: () => {},
    });
    const collect = () => { if (state.typed !== undefined) { writer.change(text(state.typed)); state.typed = undefined; } };
    return { state, writer, written, save: (recover: () => Promise<unknown>) => saveEverything(writer, { collect, recover }) };
  }
  const refuse = (message: string) => () => Promise.reject(new Error(message));

  it("saves the words typed while the first save was on its way", async () => {
    let finish!: () => void;
    const { state, written, save } = editor([() => new Promise<void>(resolve => { finish = resolve; })]);
    state.typed = "Saved and more";
    const saving = save(() => Promise.resolve());
    await vi.waitFor(() => expect(finish).toBeDefined());
    state.typed = "Saved and more, and the last words";
    finish();
    await saving;
    expect(written).toEqual(["Saved and more", "Saved and more, and the last words"]);
  });

  it("goes on after a failure the editor puts right by itself", async () => {
    const { state, writer, written, save } = editor([refuse("conflict")]);
    state.typed = "Mine";
    // The merge of a version saved elsewhere, as `settleConflict` makes it.
    await save(async () => { writer.rebase(text("Theirs"), "r7", text("Theirs and mine")); });
    expect(written).toEqual(["Theirs and mine"]);
  });

  it("fails with a failure that stays, after trying to put it right once", async () => {
    const { state, writer, save } = editor([refuse("offline"), refuse("still offline")]);
    state.typed = "Mine";
    const recover = vi.fn(() => writer.retry());
    await expect(save(recover)).rejects.toThrow("still offline");
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it("does not try to put right a page whose saving is paused for a decision", async () => {
    const { state, writer, save } = editor([]);
    state.typed = "A recovered draft";
    writer.pause(true);
    const recover = vi.fn(() => Promise.resolve());
    await expect(save(recover)).rejects.toThrow("Finish editing or recovering");
    expect(recover).not.toHaveBeenCalled();
  });
});
