import { BookOpen, FileCode2, LayoutList } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { importRenderedEditor } from "@/components/knowledge/editor/load-rendered-editor";
import { MARKDOWN_SOURCE_FIELD } from "@/components/knowledge/markdown-source";
import { useFormKeys } from "@/components/knowledge/use-form-keys";
import { useSourceSwitch } from "@/components/knowledge/use-source-switch";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { tabClasses, tabListClasses } from "@/components/ui/tab";
import { onDemand } from "@/lib/on-demand";
import { normalizeLinkKey } from "@/modules/knowledge/domain/link-resolution";
import { folders, MAX_TITLE, noteError, type Note } from "./workspace";

const empty: Note = { title: "", folder: folders[0], body: "" };
const noUploads = "Uploads are disabled in the demo. Paste text or Markdown instead.";

// The editor's mobile toolbar, slash list and block menus live on document.body.
// Give them the page rather than trapping focus and pointer events inside a modal.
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
  const [source, setSource] = useState(false);
  const [changed, setChanged] = useState(false);
  const [editor, setEditor] = useState<MarkdownEditor | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const RenderedEditor = useMemo(() => onDemand(importRenderedEditor), [attempt]);
  const targets = useMemo(() => notes.flatMap((note, i) => i === index ? [] : [{ title: note.title, sourceName: note.folder }]), [notes, index]);
  const pane = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const sourceSwitch = useSourceSwitch(field, pane, source, draft.body);
  const openedWith = useRef(original.body);
  const focusedSource = useRef(false);
  const dirty = changed || draft.title !== original.title || draft.folder !== original.folder || draft.body !== original.body;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      // The hard session deadline must still clear the demo during an edit.
      if (Date.now() < expiresAt) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, expiresAt]);

  function showFallback() {
    setFailed(true);
    setEditor(null);
    setSource(true);
  }

  useLayoutEffect(() => {
    if (source) {
      // Loading the blocks in the background must not move a source caret or take focus from the title.
      if (!focusedSource.current) sourceSwitch.focusSource(editor);
      focusedSource.current = true;
      return;
    }
    if (!editor) return;
    try {
      if (openedWith.current !== draft.body) {
        editor.replaceMarkdown(draft.body, { returningFromSource: true });
        openedWith.current = draft.body;
      }
      sourceSwitch.restoreEditor(editor);
      if (focusedSource.current || document.activeElement === document.body) editor.focus();
      focusedSource.current = false;
    } catch {
      showFallback();
    }
  }, [source, editor]);

  // Read on Save and on mode switches, never from an earlier debounced snapshot.
  // An untouched render must keep the original Markdown, including whitespace.
  function snapshot(): Note | null {
    if (source || !editor || !changed) return draft;
    try {
      return { ...draft, body: editor.getMarkdown() };
    } catch {
      setError("Couldn’t convert these blocks to Markdown. Your changes are still here.");
      return null;
    }
  }

  function toggleMode() {
    if (failed) {
      setFailed(false);
      setAttempt(attempt + 1);
    }
    const current = snapshot();
    if (!current) return;
    sourceSwitch.capture(editor);
    if (!source) {
      if (editor) openedWith.current = current.body;
      setDraft(current);
      setChanged(false);
    }
    setSource(!source);
  }

  function save() {
    const current = snapshot();
    if (!current) return;
    const issue = noteError(current);
    if (issue) return setError(issue);
    if (notes.some((note, i) => i !== index && normalizeLinkKey(note.title) === normalizeLinkKey(current.title))) {
      return setError("A document with this title already exists. Choose a different title.");
    }
    onSave({ ...current, title: current.title.trim() });
  }

  function cancel() {
    if (dirty) setDiscard(true);
    else onClose();
  }

  const formKeys = useFormKeys({ dirty, busy: false, onCancel: cancel, mode: { toggle: toggleMode } });
  return (
    <main className="flex min-h-0 flex-1 flex-col bg-kh-bg">
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); save(); }}
        onKeyDown={formKeys}
        onPasteCapture={(event) => {
          if (!event.clipboardData.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          setError(noUploads);
        }}
        onDragOverCapture={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDropCapture={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          setError(noUploads);
        }}>
        <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-kh-border bg-kh-bg-raised px-3 sm:px-5">
          <BookOpen className="hidden size-5 text-kh-primary sm:block" aria-hidden="true" />
          <span className="hidden text-body font-semibold sm:block">Knowledge Hub</span>
          <span className="rounded-sm bg-kh-bg-selected px-1.5 py-0.5 text-caption font-medium text-kh-selected-text">Demo</span>
          <h1 className="truncate text-body-sm font-medium">{notes[index] ? "Edit document" : "New document"}</h1>
          <span className="ml-auto hidden text-caption text-kh-text-muted md:block">This tab only · 24 hours · 32 KB per document</span>
          <Button type="button" variant="ghost" className="ml-auto md:ml-0" onClick={cancel}>Cancel</Button>
          <Button type="submit" aria-keyshortcuts="Control+Enter Meta+Enter">Save</Button>
        </header>
        {error && <p role="alert" className="shrink-0 bg-kh-warning-bg px-4 py-2 text-body-sm text-kh-warning">{error}</p>}
        <div className="kh-document-pane min-h-0 flex-1 overflow-y-auto overscroll-contain" ref={pane}>
          <div className="kh-reading-column pb-16 pt-4 sm:pt-6">
            <div className="mx-auto max-w-measure">
              <div role="group" aria-label="Editing mode" className={tabListClasses}>
                <button type="button" className={tabClasses(!source, "inline-flex items-center gap-2")} aria-pressed={!source}
                  onClick={() => { if (source) toggleMode(); }}>
                  <LayoutList className="hidden size-4 sm:block" aria-hidden="true" />Blocks
                </button>
                <button type="button" className={tabClasses(source, "inline-flex items-center gap-2")} aria-pressed={source}
                  onClick={() => { if (!source) toggleMode(); }}>
                  <FileCode2 className="hidden size-4 sm:block" aria-hidden="true" />Markdown
                </button>
                <SelectMenu aria-label="Folder" className="mb-1 ml-auto" value={draft.folder}
                  options={folders.map((value) => ({ value, label: value }))}
                  onValueChange={(folder) => setDraft({ ...draft, folder })} />
              </div>
              <p className="mb-4 mt-3 text-body-sm text-kh-text-muted">
                {failed ? "Blocks couldn’t load. Your Markdown is intact. Choose Blocks to retry."
                  : source ? "Edit the Markdown here. Switch back to Blocks to see your changes."
                    : <>Type <kbd className="rounded-sm border border-kh-border bg-kh-bg-subtle px-1">/</kbd> for blocks or <kbd className="rounded-sm border border-kh-border bg-kh-bg-subtle px-1">[[</kbd> to link a page. Select text to format it.</>}
              </p>
              <Input aria-label="Title" autoFocus={!notes[index]} required maxLength={MAX_TITLE} value={draft.title}
                placeholder="Untitled" autoComplete="off"
                className="mb-4 !h-auto !border-transparent !bg-transparent !px-0 !text-heading !font-semibold min-[370px]:!text-display sm:!text-page-title"
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
                  event.preventDefault();
                  if (source) field.current?.focus();
                  else editor?.focusStart();
                }} />
              {!source && !editor && (
                <div role="status">
                  <span className="sr-only">Loading block editor…</span>
                  <Skeleton className="h-4 w-3/4" /><Skeleton className="mt-3 h-4" />
                </div>
              )}
              {!failed && (
                <div hidden={source || !editor}>
                  <RenderedEditor localTargets={targets} markdown={draft.body} editable
                    onReady={(instance, markdown) => { openedWith.current = markdown; setEditor(instance); }}
                    onFail={showFallback}
                    onImageRejected={() => setError(noUploads)}
                    onUserEdit={() => setChanged(true)} />
                </div>
              )}
              <textarea ref={field} aria-label="Markdown" hidden={!source} spellCheck={false} autoCapitalize="off" autoCorrect="off"
                className={MARKDOWN_SOURCE_FIELD} value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
            </div>
          </div>
        </div>
      </form>
      <ConfirmDialog open={discard} onOpenChange={setDiscard} title="Discard changes?"
        description="Your unsaved changes will be lost." cancelLabel="Keep editing" confirmLabel="Discard" onConfirm={onClose} />
    </main>
  );
}
