import { Dialog } from "@base-ui-components/react/dialog";
import { useEffect, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { normalizeLinkKey } from "@/modules/knowledge/domain/link-resolution";
import { folders, MAX_BYTES, MAX_TITLE, noteError, type Note } from "./workspace";

const empty: Note = { title: "", folder: folders[0], body: "" };

export function DemoEditor({ notes, index, expiresAt, onSave, onClose }: {
  notes: Note[];
  index: number;
  expiresAt: number;
  onSave: (note: Note) => void;
  onClose: () => void;
}) {
  const original = notes[index] ?? empty;
  const [draft, setDraft] = useState(original);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft.title !== original.title || draft.folder !== original.folder || draft.body !== original.body;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      // The hard session deadline must still clear the demo while a dialog is open.
      if (Date.now() < expiresAt) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, expiresAt]);

  function save() {
    const issue = noteError(draft);
    if (issue) return setError(issue);
    if (notes.some((note, i) => i !== index && normalizeLinkKey(note.title) === normalizeLinkKey(draft.title))) {
      return setError("A document with this title already exists. Choose a different title.");
    }
    onSave({ ...draft, title: draft.title.trim() });
  }

  return (
    <>
      <Dialog.Root open onOpenChange={(open) => {
        if (!open) {
          if (dirty) setDiscard(true);
          else onClose();
        }
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className={dialogBackdropClasses()} />
          <Dialog.Popup className={dialogPopupClasses("max-h-[92dvh] w-[min(42rem,94vw)] overflow-y-auto")}>
            <Dialog.Title className="text-title font-semibold">{notes[index] ? "Edit document" : "New document"}</Dialog.Title>
            <Dialog.Description className="mt-1 text-body-sm text-kh-text-muted">
              Use Markdown and link to another page with [[Title]]. Up to 32 KB per document.
            </Dialog.Description>
            <form className="mt-4 flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <div className="min-w-0">
                  <Label htmlFor="note-title" className="mb-1">Title</Label>
                  <Input id="note-title" required maxLength={MAX_TITLE} value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
                </div>
                <div>
                  <Label htmlFor="note-folder" className="mb-1">Folder</Label>
                  <SelectMenu id="note-folder" className="w-full" value={draft.folder}
                    options={folders.map((value) => ({ value, label: value }))}
                    onValueChange={(folder) => setDraft({ ...draft, folder })} />
                </div>
              </div>
              <div>
                <Label htmlFor="note-body" className="mb-1">Markdown</Label>
                <Textarea id="note-body" rows={10} className="font-mono" value={draft.body} maxLength={MAX_BYTES + 1}
                  onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
              </div>
              {error && <p role="alert" className="text-body-sm text-kh-danger">{error}</p>}
              <div className="flex justify-end gap-2">
                <Dialog.Close className={buttonClasses({ variant: "ghost" })}>Cancel</Dialog.Close>
                <Button type="submit">Save</Button>
              </div>
            </form>
            <DialogCloseButton />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      <ConfirmDialog open={discard} onOpenChange={setDiscard} title="Discard changes?"
        description="Your unsaved changes will be lost." cancelLabel="Keep editing" confirmLabel="Discard" onConfirm={onClose} />
    </>
  );
}
