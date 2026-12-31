"use client";

import { documentPath } from "@/lib/hub-paths";
import { UNTITLED } from "@/lib/untitled";
import { readTitleField } from "@/lib/one-line-title";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useRefusedFiles } from "./use-refused-files";
import { DocumentPane } from "./document-pane";
import { fetchDocumentEditor } from "./document-scripts";
import { folderRefused } from "./folder-refused";
import { InspectorContext } from "./inspector-context";
import { refreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { GovernanceError, governanceFailure, governanceRequest, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { browserDraftStorage, readDraft, syncDraft, type DraftKey } from "@/lib/document-draft";
import { focusArrival } from "./arrival-focus";
import { bufferTyping, finishTyping, takeTyped, type NewNoteDraft } from "./typing-ahead";

type Created = { documentId: string; sourceId: string };
/** The same ten seconds the typing buffer keeps: past it, an arrival never reached its editor. */
const ARRIVAL_TTL_MS = 10_000;
let arriving: { documentId: string; draft: NewNoteDraft; at: number } | null = null;

function arrivalFor(documentId: string) {
  if (!arriving || arriving.documentId !== documentId) return null;
  if (Date.now() - arriving.at > ARRIVAL_TTL_MS) { arriving = null; return null; }
  return arriving;
}

export function hasNewNoteDraft(documentId: string): boolean {
  return arrivalFor(documentId) !== null;
}

/** The editor consumes its own draft once, including keystrokes during the route change. */
export function takeNewNote(documentId: string): NewNoteDraft | null {
  const arrival = arrivalFor(documentId);
  if (!arrival) return null;
  arriving = null;
  finishTyping(arrival.draft);
  return arrival.draft;
}

/** The document whose broken link a new one was made for, so that archiving the new one can go back to it. */
const origins = new Map<string, string>();
export function newDocumentOrigin(documentId: string): string | null {
  return origins.get(documentId) ?? null;
}

/**
 * A note asked for by a visit that ended before the answer: Create, then Back on a slow connection. The next Create in
 * the same place waits for that one instead of leaving it empty beside a second (operation gaps design, part 4). Not
 * once it was made, when it may have been archived, moved or written in, nor when nothing was heard for ten seconds.
 */
type Asked = { place: string; note: Promise<Created>; at: number };
let left: Asked | null = null;

function focusAtEnd(field: HTMLTextAreaElement | null) {
  if (!field) return;
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
}

/** Create at once and replace this route in history when the document is ready for autosave. */
export function NewNoteStarter({ workspaceId, userId, folderId: requestedFolder, seedTitle, composeHref, originHref = null }: {
  workspaceId: string;
  userId: string;
  folderId: string | null;
  seedTitle: string | null;
  /** The form with a Create button, kept for uploading a file and for drafts written there before. */
  composeHref: string;
  /** Where the broken link is that this document is made for. Already checked by the page. */
  originHref?: string | null;
}) {
  const router = useRouter();
  const showToast = useToast();
  const fieldEvents = useRefusedFiles(message => showToast({ message, tone: "danger", survivesNavigation: true }));
  const inspector = useContext(InspectorContext);
  /** The folder was refused: asking for it again could only be refused again. */
  const [folderGone, setFolderGone] = useState(false);
  const folderId = folderGone ? null : requestedFolder;
  const active = useRef(false);
  const initialized = useRef(false);
  const started = useRef(false);
  const requested = useRef(false);
  const asked = useRef<Asked | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [failure, setFailure] = useState<{ error: GovernanceFailure; recoveryId: string } | null>(null);
  const [transferFailed, setTransferFailed] = useState(false);
  const [title, setTitle] = useState(seedTitle ?? "");
  const [body, setBody] = useState("");
  const titleField = useRef<HTMLTextAreaElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const entered = useRef(false);
  const carry = useRef<NewNoteDraft | null>(null);
  const [composing, setComposing] = useState(false);
  const composingField = useRef<{ input: HTMLTextAreaElement; key: "text" | "body" } | null>(null);
  const compositionFrame = useRef(0);

  useLayoutEffect(() => {
    active.current = true;
    if (left === asked.current) left = null;
    if (!initialized.current) {
      initialized.current = true;
      const typed = takeTyped();
      // A note that is named already starts in its text, and so does what was typed before it opened.
      const early = seedTitle === null ? typed : { text: seedTitle, body: [typed.text, typed.body].filter(Boolean).join("\n"), entered: true };
      entered.current = early.entered;
      setTitle(early.text);
      setBody(early.body);
      const field = early.entered ? bodyField.current : titleField.current;
      if (field) field.value = early.entered ? early.body : early.text;
      focusArrival(() => focusAtEnd(field));
    }
    return () => {
      active.current = false;
      if (asked.current) left = asked.current;
      cancelAnimationFrame(compositionFrame.current);
      // A composition that began while navigation was already in flight can still have visible preedit text.
      if (carry.current && composingField.current) {
        const { input, key } = composingField.current;
        carry.current[key] = input.value;
      }
    };
  }, []);

  const create = useCallback(async () => {
    if (requested.current) return;
    requested.current = true;
    setFailure(null);
    setTransferFailed(false);
    try {
      const place = JSON.stringify([workspaceId, folderId, seedTitle]);
      const waiting = left?.place === place && Date.now() - left.at <= ARRIVAL_TTL_MS ? left : null;
      const request: Asked = waiting ?? { place, at: Date.now(), note: governanceRequest<Created>(`/api/workspaces/${workspaceId}/documents`, "POST", {
        title: seedTitle ?? UNTITLED, markdown: "", ...(folderId ? { parentId: folderId } : {}),
      }) };
      left = null;
      asked.current = request;
      const result = await request.note.finally(() => { if (left === request) left = null; });
      asked.current = null;
      if (active.current) setCreated(result);
    } catch (error) {
      asked.current = null;
      requested.current = false;
      if (!active.current) return;
      const refused = governanceFailure(error);
      if (folderId && folderRefused(refused)) setFolderGone(true);
      setFailure({ error: refused, recoveryId: crypto.randomUUID() });
    }
  }, [workspaceId, folderId, seedTitle]);

  useEffect(() => {
    // One POST for this visit, including React's development effect replay. A new visit gets its own.
    if (started.current) return;
    started.current = true;
    void create();
    fetchDocumentEditor();
  }, [create]);

  useEffect(() => {
    if (!created || composing || composingField.current || carry.current) return;
    const draft = bufferTyping({ text: titleField.current?.value, body: bodyField.current?.value, entered: entered.current, keepFocus: true });
    carry.current = draft;
    arriving = { documentId: created.documentId, draft, at: Date.now() };
    const href = documentPath(workspaceId, created.sourceId, created.documentId);
    if (originHref) origins.set(created.documentId, originHref);
    refreshOnArrival(href);
    router.replace(href);
  }, [created, composing, router, workspaceId, originHref]);

  const formHref = new URL(`${composeHref}&recovery=${failure?.recoveryId ?? ""}`, "http://hub.invalid");
  if (folderGone) formHref.searchParams.delete("folder");
  // The document page's own frame, line by line (`DocumentHeader`), so nothing moves when the editor takes over.
  return (
    <div className="contents" onCompositionStart={event => {
      if (!(event.target instanceof HTMLTextAreaElement)) return;
      cancelAnimationFrame(compositionFrame.current);
      composingField.current = { input: event.target, key: event.target === titleField.current ? "text" : "body" };
      setComposing(true);
    }} onCompositionEnd={() => {
      // The browser can dispatch the final input after compositionend.
      compositionFrame.current = requestAnimationFrame(() => {
        composingField.current = null;
        setComposing(false);
      });
    }}>
      <DocumentPane inspectorOpen={inspector?.open}>
        <div className="kh-reading-column kh-document-toolbar flex min-h-12 items-center py-2">
          {failure ? null : <p role="status" className="text-body text-kh-text-muted">{created ? "Opening the document…" : "Creating the document…"}</p>}
        </div>
        <div className="kh-reading-column pb-3">
          <div className="h-8" />
          <textarea ref={titleField} {...fieldEvents} aria-label="Title" spellCheck={false} placeholder={UNTITLED} value={title} rows={1} maxLength={512}
            onFocus={() => { entered.current = false; if (carry.current) carry.current.entered = false; }}
            onChange={event => {
              const next = composing ? event.target.value : readTitleField(event.target);
              setTitle(next);
              if (carry.current) carry.current.text = next;
            }}
            onKeyDown={event => {
              if (event.key !== "Enter" || composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) focusAtEnd(bodyField.current);
            }}
            className="mt-2 block w-full min-h-[1lh] [field-sizing:content] resize-none overflow-hidden break-words border-0 bg-transparent p-0 text-page-title sm:text-document-title font-bold tracking-tight text-kh-text outline-none placeholder:text-kh-text-muted" />
          <div className="mt-1.5 h-4" />
        </div>
        <div className="kh-reading-column py-6">
          <textarea ref={bodyField} {...fieldEvents} aria-label="Content" spellCheck={false} placeholder="Write, or press / for commands" value={body} rows={4}
            onFocus={() => { entered.current = true; if (carry.current) carry.current.entered = true; }}
            onChange={event => {
              setBody(event.target.value);
              if (carry.current) carry.current.body = event.target.value;
            }}
            className="block w-full resize-y border-0 bg-transparent p-0 text-reading text-kh-text outline-none placeholder:text-kh-text-muted" />
          {failure ? <>
            <GovernanceError error={failure.error} />
            <Button className="mt-3" onClick={() => { focusAtEnd(entered.current ? bodyField.current : titleField.current); void create(); }}>{folderGone ? "Create without a folder" : "Retry creation"}</Button>
            <p className="mt-3 text-body"><Link className="underline" href={`${formHref.pathname}${formHref.search}`} onClick={event => {
          const initial = { title: seedTitle ?? "", markdown: "" };
          const draft = { title: titleField.current?.value || initial.title, markdown: bodyField.current?.value ?? "", baseRevisionId: null };
          if (draft.title === initial.title && !draft.markdown) return;
          const key: DraftKey = { kind: "new", userId, workspaceId, recoveryId: failure.recoveryId };
          const storage = browserDraftStorage();
          syncDraft(storage, key, draft, initial);
          const saved = readDraft(storage, key);
          if (saved?.title === draft.title && saved.markdown === draft.markdown) return;
          event.preventDefault();
          setTransferFailed(true);
        }}>Write it in the new-document form instead</Link></p>
        {transferFailed && <p role="alert" className="mt-2 text-body text-kh-danger">This browser couldn’t open a recovery draft. Your text is still here.</p>}
          </> : null}
        </div>
      </DocumentPane>
    </div>
  );
}
