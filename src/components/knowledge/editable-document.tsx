"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { documentViewPath } from "@/lib/hub-paths";
import { oneLineTitle, readTitleField } from "@/lib/one-line-title";
import { requestPageLock } from "./page-lock-request";
import { useRefusedFiles } from "./use-refused-files";
import { useImageLibrary } from "./use-image-library";
import { useImageUpload } from "./use-image-upload";
import { useToast } from "@/components/ui/toast";
import { RenameImpact } from "./rename-impact";
import { rememberReplacement, wasReplaced } from "./replaced-revisions";
import { offerTitleLinks } from "./title-link-update";
import { scrollToDocumentHash } from "./use-scroll-to-hash";
import { useTabTitle } from "./use-tab-title";
import { LinkEditingContext } from "./link-editing";
import { DocumentDetailClient } from "./document-inspector";
import { OwnerReviewPanel } from "./owner-review-panel";
import type { ReviewArrival } from "@/modules/knowledge/domain/document-review";
import { AutosaveIndicator } from "./autosave-indicator";
import { EditingNotice, useOffline } from "./editing-notice";
import { ReadRevisionMarker } from "./read-revision-marker";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";
import { governanceFailure, governanceRequest, GovernanceError, GovernanceRequestError, isSignInExpired, transientSaveFailure, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { DocumentAutosave, type DocumentContent, type SavedRevision } from "@/lib/document-autosave";
import { mergeSelection } from "./editor/merge-selection";
import { mentionsUpload } from "@/lib/image-sizes";
import { mergeText } from "@/lib/merge-text";
import { onDemand } from "@/lib/on-demand";
import { NoteTemplates } from "./note-templates";
import { focusArrival } from "./arrival-focus";
import { ImportMarkdown, canImportInto, type MarkdownFile } from "./import-markdown";
import { ArchiveEmptyNote } from "./archive-empty-note";
import { DocumentSkeleton } from "./knowledge-skeletons";
import { DocumentPosition, readPosition } from "./document-position";
import { hasMatch } from "../search/search-arrival";
import { Skeleton } from "@/components/ui/skeleton";
import { hasNewNoteDraft, takeNewNote } from "./new-note-starter";
import { browserDraftStorage, clearDraft, readDraft, syncDraft, type DraftKey } from "@/lib/document-draft";
import { PersistentDraft } from "@/lib/persistent-draft";
import { caretOnLastLine } from "@/lib/title-keys";
import { isListKey } from "@/lib/form-keys";
import { moveTitle, resolveAuthoredTitle, titleFieldValue } from "@/lib/authored-title";
import { UNTITLED } from "@/lib/untitled";
import { markdownOpensWithHeading } from "@/lib/markdown-title";
import { MARKDOWN_SOURCE_FIELD, pasteImageAddress } from "./markdown-source";
import { downloadMarkdown } from "@/lib/download-markdown";
import { buildRecoveryMarkdown } from "@/lib/recovery-markdown";
import { countWords } from "@/shared/markdown/word-count";
import { analyze, savedLinks } from "./editor/document-analysis";
import type { RenderedLinks } from "./rendered-links";
import type { MarkdownEditor } from "./editor/editor-core";
import { renameInSourceTrees } from "./source-tree-cache";
import { DOCUMENT_FLUSH_EVENT, saveEverything, type DocumentFlushRequest } from "./document-flush";
import type { RenderedEditorProps } from "./editor/rendered-editor";
import { useCodeRendering } from "./editor/use-code-rendering";
import type { CaptureReviewAnchor, PreparedReviewComment } from "./inline-review-context";

const RecoveryComparison = onDemand(() => import("./recovery-comparison").then(module => module.RecoveryComparison));

type DetailProps = Omit<ComponentProps<typeof DocumentDetailClient>, "children" | "titleControl" | "editorActions">;

let editorLoaded = false;

function hasTitle(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}

function resolveEditorTitle(value: DocumentContent, metadataTitle: unknown) {
  return hasTitle(metadataTitle)
    ? { title: value.title.trim(), source: "METADATA" as const }
    : resolveAuthoredTitle({ metadataTitle, markdown: value.markdown, typedTitle: value.title });
}

type EditableDocumentProps = {
  detail: DetailProps;
  markdown: string;
  metadata: Record<string, unknown>;
  revisionId: string;
  userId: string;
  personal: boolean;
  standIn: ReactNode;
  partialStandIn?: boolean;
  backlinks: ReactNode;
  links?: RenderedLinks;
  reviewArrival?: ReviewArrival;
};

export function EditableDocument(props: EditableDocumentProps) {
  const router = useRouter();
  // Check only when entering a document. An active writer owns newer edits
  // than its initial props and must keep its selection, draft and undo stack.
  const [stale] = useState(() => wasReplaced(props.revisionId) ? props.revisionId : null);
  const waiting = stale === props.revisionId;
  useEffect(() => {
    if (waiting) router.refresh();
  }, [waiting, router]);
  return waiting ? <DocumentSkeleton /> : <CurrentDocument {...props} />;
}

/** The reader's frame stays mounted while its article edits and saves in place. */
function CurrentDocument({ detail, markdown, metadata, revisionId, userId, personal, standIn, partialStandIn, backlinks, links, reviewArrival }: EditableDocumentProps) {
  const router = useRouter();
  const showToast = useToast();
  const titleEvents = useRefusedFiles((message) => showToast({ message, tone: "danger" }));
  const { confirmed, access } = useWorkspaceAuthorization();
  const currentMetadata = useRef(metadata);
  const metadataTitle = currentMetadata.current.title;
  const hasMetadataTitle = () => hasTitle(currentMetadata.current.title);
  // The field's text, not the stored title: empty while the page is named by its H1, or by nobody (`titleFieldValue`).
  const initialTitle = useMemo(() => titleFieldValue({
    title: hasTitle(metadataTitle) ? metadataTitle : detail.title, markdown, metadataTitle,
  }), [detail.title, markdown, metadataTitle]);
  const [content, setContent] = useState<DocumentContent>({ title: initialTitle, markdown });
  /** The title a deleted H1 left in the field, until somebody types there (`moveTitle`). */
  const carriedTitle = useRef<string | null>(null);
  /** The field stays while it has the caret, also when it is emptied above an H1, which then names the page. */
  const [titleFocused, setTitleFocused] = useState(false);
  const [savedRevision, setSavedRevision] = useState(revisionId);
  /** Versions saved while writing are not read, and neither is an empty page. */
  const [openedToRead] = useState(() => markdown.trim() ? revisionId : null);
  const [headingAliases, setHeadingAliases] = useState(detail.inspectorData.headingAliases);
  const [savedTitle, setSavedTitle] = useState(detail.title);
  /** The title links to this page may still have: its title when it was opened, or when `RenameImpact` was last answered. */
  const [linkedTitle, setLinkedTitle] = useState(detail.title);
  const linkedTitleRef = useRef(linkedTitle);
  linkedTitleRef.current = linkedTitle;
  /** What the server calls this page, as far as is known here. */
  const knownTitle = useRef(detail.title);
  /** What the rest of the Hub calls it: its title when that was last rendered (`refreshMetadata`). */
  const shownTitle = useRef(detail.title);
  /** Links are asked about where the page was renamed. A rename made here and not answered for is still open. */
  function renamedElsewhere(title: string) {
    if (linkedTitleRef.current === knownTitle.current) setLinkedTitle(title);
    knownTitle.current = title;
    setSavedTitle(title);
  }
  const [savedAt, setSavedAt] = useState(detail.updatedAt);
  const [localRevisions, setLocalRevisions] = useState<DetailProps["inspectorData"]["revisions"]>([]);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const metadataDirty = useRef(false);
  const refreshMetadata = useCallback(() => {
    if (!metadataDirty.current) return;
    clearTimeout(refreshTimer.current);
    refreshTimer.current = undefined;
    metadataDirty.current = false;
    shownTitle.current = knownTitle.current;
    window.dispatchEvent(new Event("kh:workspace-mutation"));
    router.refresh();
  }, [router]);
  const [outline, setOutline] = useState(detail.outline);
  const [words, setWords] = useState(() => countWords(markdown));
  const measured = useRef(markdown);
  const measuredHeadings = useRef<string | undefined>(undefined);
  const editorSnapshot = useRef<{ markdown: string; headings: string } | null>(null);
  const [ready, setReady] = useState(false);
  // A partial stand-in only covers the top. Avoid a flash of an unrelated
  // passage when navigating back to a scrolled note or following a search.
  const [resume] = useState(() => partialStandIn && typeof window !== "undefined" &&
    (window.location.hash || hasMatch(detail.inspectorData.documentId) ||
      readPosition("kh:reading:" + userId + ":" + detail.inspectorData.documentId) > 0));
  // A press on the stand-in finishes on the stand-in. Swapping the editor in between its down and up
  // splits them across two elements, and the browser then clicks neither: a link pressed as the page
  // settles would not open. So the editor waits for the release, and for the click it dispatches.
  const standInPressed = useRef(false);
  const revealAfterPress = useRef(false);
  // A press that began before hydration reached no handler of ours; the browser still marks what it holds `:active`.
  const pressArea = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState(false);
  const [failed, setFailed] = useState(false);
  const wasSource = useRef(false);
  const returningCaret = useRef<number | null>(null);
  // One owner for the source toggle: the header button, the editor's captured key and the
  // page-level key all go through this, so none can run a second updater over the same press.
  const toggleSource = useRef<(flush?: boolean) => void>(() => {});
  const sourceTextarea = useRef<HTMLTextAreaElement>(null);
  const sourceSelection = useRef<{ start: number; end: number; direction: "forward" | "backward" | "none" } | null>(null);
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const earlyParse = useRef<RenderedEditorProps["takeOpening"]>(undefined);
  const [Editor, setEditor] = useState<ComponentType<RenderedEditorProps>>();
  // Only a draft written over an older version waits for a decision: one over the current version
  // goes on saving as it opens (inline-editing spec, "Leaving and failures").
  const [recovery, setRecovery] = useState<"stale" | null>(null);
  const [recoveryMetadata, setRecoveryMetadata] = useState<"ready" | "loading" | "unavailable">("ready");
  const [comparison, setComparison] = useState<DocumentContent | null>(null);
  const comparing = useRef(false);
  const [discarding, setDiscarding] = useState(false);
  /** A file is being saved into this empty note: nothing is typed until it is here. */
  const [importing, setImporting] = useState(false);
  /** The import on its way. The autosave writer knows nothing of it, so leaving and locking ask here too. */
  const importFlight = useRef<Promise<void> | null>(null);
  const focusImported = useRef(false);
  const [, render] = useState(0);
  const editor = useRef<MarkdownEditor | null>(null);
  const queue = useRef<DocumentAutosave | null>(null);
  const receivedRevision = useRef(revisionId);
  const acknowledgedRevisionNo = useRef(detail.inspectorData.selectedRevisionNo);
  const persistent = useRef<PersistentDraft | null>(null);
  const staleDraftBase = useRef<{ revisionId: string | null } | null>(null);
  const pending = useRef(false);
  const snapshotTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const snapshotDeadline = useRef(0);
  const composing = useRef(false);
  /** A conflict met during composition is merged once it ends: replacing the document under an IME loses the candidate. */
  const settleRef = useRef<() => void>(undefined);
  const alive = useRef(false);
  const discardingRef = useRef(false);
  const sourceRef = useRef(false);
  const authorization = useRef(false);
  authorization.current = confirmed && access.actions.canWrite && access.workspace.lifecycleState !== "ARCHIVED";
  const draftKey: DraftKey = { kind: "edit", userId, documentId: detail.inspectorData.documentId };
  const keyRef = useRef(draftKey);
  const resolved = useMemo(() => resolveEditorTitle(content, metadataTitle), [content, metadataTitle]);
  /** What a version of this page is, or would be, stored as. */
  const storedTitle = (value: DocumentContent) => resolveEditorTitle(value, currentMetadata.current.title).title || UNTITLED;
  /** The same page with new text: its title follows the opening H1 only while nobody typed one. */
  function withMarkdown(previous: DocumentContent, next: string): DocumentContent {
    if (hasMetadataTitle()) return { title: previous.title, markdown: next };
    const moved = moveTitle(previous, next, carriedTitle.current);
    carriedTitle.current = moved.carried;
    return { title: moved.title, markdown: next };
  }

  function keepRecovery() {
    const writer = queue.current;
    if (!writer || discardingRef.current) return;
    const draft = writer.dirty ? { ...writer.current, baseRevisionId: staleDraftBase.current ? staleDraftBase.current.revisionId : writer.revisionId } : null;
    // A tab-local copy also protects personal drafts while the account request is in flight.
    if (draft) syncDraft(browserDraftStorage(), keyRef.current, draft, { title: "\0", markdown: "\0" });
    else clearDraft(browserDraftStorage(), keyRef.current);
    persistent.current?.change(draft, writer.status === "error");
  }
  function change(next: DocumentContent) {
    const writer = queue.current;
    if (!writer) return;
    setContent(next);
    writer.change(next);
    keepRecovery();
  }
  // A passive refresh and a conflict merge both replace the editor's document.
  function applyExternalText(markdown: string) {
    invalidateUpload();
    const field = sourceTextarea.current;
    if (field && field.value !== markdown) {
      const range = mergeSelection(field.value, markdown, field.selectionStart, field.selectionEnd);
      if (range) sourceSelection.current = { start: range.anchor, end: range.head, direction: field.selectionDirection };
    } else if (!field && editor.current && !sourceRef.current && editor.current.getMarkdown() !== markdown) {
      try { editor.current.replaceMarkdown(markdown, { preserveSelection: true }); } catch { setFailed(true); }
    }
  }

  /** A saved title names the page in the sidebar at once, not on the next 30-second refresh, and without a refetch. */
  function recordTitle(title: string) {
    renameInSourceTrees(detail.inspectorData.documentId, title);
    knownTitle.current = title;
    metadataDirty.current = true;
  }
  /**
   * Once the page is left, nobody waits for its next refresh: Home and the pages kept for the browser's Back would go
   * on with the old title. Only for a title, so that leaving after writing stays free of page traffic.
   */
  async function refreshTitleElsewhere() {
    if (knownTitle.current === shownTitle.current) return;
    // The save clears the page's recovery draft as it ends, and Home lists a page that has one under Drafts only.
    await persistent.current?.flush();
    refreshMetadata();
  }

  /** What the page shows of a revision this editor just saved, by typing or by importing a file. */
  function recordSaved(title: string, revision: SavedRevision) {
    acknowledgedRevisionNo.current = revision.revisionNo;
    setSavedRevision(revision.revisionId);
    if (revision.headingAliases) setHeadingAliases(revision.headingAliases);
    recordTitle(title);
    setSavedTitle(title);
    const createdAt = new Date();
    setSavedAt(createdAt);
    setLocalRevisions(previous => {
      const preserved = revision.preservedRevision;
      const retained = previous.filter(item => item.history?.state !== "WORKING" && item.id !== revision.revisionId && item.id !== preserved?.id);
      if (preserved) retained.push({ ...preserved, createdAt: new Date(preserved.createdAt), history: preserved.history ? { ...preserved.history, windowStartedAt: preserved.history.windowStartedAt ? new Date(preserved.history.windowStartedAt) : null } : undefined });
      return [...retained, { id: revision.revisionId, revisionNo: revision.revisionNo, createdAt, history: revision.history ? { ...revision.history, windowStartedAt: revision.history.windowStartedAt ? new Date(revision.history.windowStartedAt) : null } : undefined }];
    });
    savesRef.current?.postMessage({ documentId: detail.inspectorData.documentId, revisionId: revision.revisionId });
  }

  function flushEditor() {
    clearTimeout(snapshotTimer.current);
    if (!pending.current || !editor.current || sourceRef.current || discardingRef.current || failed) return;
    const next = editor.current.getMarkdown();
    editorSnapshot.current = { markdown: next, headings: editor.current.headingKey() };
    pending.current = false;
    applyMarkdown(next);
  }
  function applyMarkdown(next: string) {
    change(withMarkdown(queue.current!.current, next));
  }
  toggleSource.current = (flush = true) => {
    // The offer, and the reason a file was refused, are in the rendered view.
    if (importing || uploadFlight.current) return;
    if (flush) flushEditor();
    const field = sourceTextarea.current;
    if (field) returningCaret.current = field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd;
    setSource(value => {
      // sourceRef is not the view state: it stays true after leaving so the editor can take the
      // edited Markdown once, then the effect at the bottom clears it.
      if (!value) sourceRef.current = true;
      return !value;
    });
  };
  function prepareComment(capture: CaptureReviewAnchor): PreparedReviewComment {
    flushEditor();
    const writer = queue.current;
    if (!writer || !editable || recovery || source || failed || !ready || composing.current || uploadFlight.current) throw new Error("Finish editing or recovering the document before commenting.");
    const snapshot = writer.current;
    const anchor = capture(snapshot.markdown);
    if (!anchor) throw new Error("Select text within one paragraph to comment.");
    return { anchor, markdown: snapshot.markdown, save: async () => {
      if (writer.error) await writer.retry();
      const revision = await writer.saveCurrent();
      if (writer.current.markdown !== snapshot.markdown || writer.saved.markdown !== snapshot.markdown) throw new Error("The selected text changed. Cancel this comment and select the passage again.");
      return revision;
    } };
  }
  /**
   * Fills this empty note with a file (`2026-12-22-import-markdown-into-new-note-design.md`). The server
   * reads the title and properties out of it, so the page takes over what was stored, not what was sent.
   */
  function importFile(file: MarkdownFile): Promise<void> {
    const flight = fillWithFile(file).finally(() => { if (importFlight.current === flight) importFlight.current = null; });
    importFlight.current = flight;
    return flight;
  }
  async function fillWithFile(file: MarkdownFile) {
    flushEditor();
    const writer = queue.current;
    if (!writer || !editable || recovery || composing.current || uploadFlight.current || !canImportInto(writer.current)) {
      throw new GovernanceRequestError({ code: "NOT_EMPTY", message: "Only an empty document can take a file. Create a new document to import it." });
    }
    setImporting(true);
    try {
      // A cleared title may still be on its way.
      const expected = await writer.saveCurrent();
      const saved = await governanceRequest<SavedRevision & DocumentContent & { metadata: Record<string, unknown> }>(
        `/api/documents/${detail.inspectorData.documentId}`, "PATCH", { ...file, ...(writer.saved.title.trim() ? { title: writer.saved.title } : {}), expectedCurrentRevisionId: expected }, { notifyMutation: false });
      rememberReplacement(expected, saved.revisionId);
      if (!alive.current) {
        recordTitle(saved.title);
        void refreshTitleElsewhere();
        return;
      }
      const next = { title: titleFieldValue({ ...saved, metadataTitle: saved.metadata.title }), markdown: saved.markdown };
      // The answer can come after a version saved elsewhere since, which this page already shows.
      if (acknowledgedRevisionNo.current > saved.revisionNo || !writer.adopt(next, saved.revisionId)) {
        router.refresh();
        return;
      }
      currentMetadata.current = saved.metadata;
      setContent(next);
      keepRecovery();
      try { editor.current?.replaceMarkdown(next.markdown); } catch { setFailed(true); }
      recordSaved(saved.title, saved);
      refreshMetadata();
      focusImported.current = true;
    } catch (error) {
      if (!alive.current) {
        // The writer went elsewhere in the Hub, and the button that would say it is gone.
        showToast({ message: `${file.filename} was not imported. ${governanceFailure(error).message}`, tone: "danger" });
      } else if (governanceFailure(error).code === "REVISION_CONFLICT") {
        // The other text replaces this empty note, and the offer goes with it: say why somewhere that stays.
        showToast({ message: "This document was changed somewhere else, so the file was not imported.", tone: "danger" });
        router.refresh();
      }
      throw error;
    } finally {
      if (alive.current) setImporting(false);
    }
  }
  const savesRef = useRef<BroadcastChannel | null>(null);
  const flushRef = useRef(flushEditor);
  flushRef.current = flushEditor;

  useEffect(() => {
    alive.current = true;
    let live = true;
    const analysis = new AbortController();
    // Start the first parse alongside the editor chunk. A recovered draft may
    // supersede the server text, and remark transforms consume a tree once.
    if (!editorLoaded && markdown.length >= 12000) {
      const pending = import("./editor/prepare-markdown")
        .then(({ prepareMarkdown }) => prepareMarkdown(markdown, analysis.signal))
        .catch(() => undefined);
      earlyParse.current = () => {
        earlyParse.current = undefined;
        return { markdown, pending };
      };
    }
    // Link comparisons are only needed after a successful save.
    let targets: Promise<string> | undefined;
    let previousStatus: string | undefined;
    const writer = new DocumentAutosave({ title: initialTitle, markdown }, revisionId, {
      write: async (snapshot, expectedRevisionId, options) => {
        if (!authorization.current) throw new Error("Editing is unavailable.");
        // A page without a title saves as "Untitled", as Notion's does; the field goes on showing that as its placeholder.
        const title = storedTitle(snapshot);
        const saved = await governanceRequest<SavedRevision>(`/api/documents/${detail.inspectorData.documentId}`, "PATCH", {
          title, markdown: snapshot.markdown, expectedCurrentRevisionId: expectedRevisionId, autosave: true,
          ...(hasMetadataTitle() ? { updateMetadataTitle: true } : {}),
        }, { notifyMutation: false, keepalive: options?.keepalive });
        // Also record writes that finish after the editor has unmounted.
        rememberReplacement(expectedRevisionId, saved.revisionId);
        return saved;
      },
      retryable: transientSaveFailure,
      change: () => {
        if (live) render(value => value + 1);
        // A failed document write gets an account recovery copy; normal saves only use local storage.
        if (writer.status === "error" && previousStatus !== "error") {
          void persistent.current?.flush();
          if (governanceFailure(writer.error).code === "REVISION_CONFLICT") settling = settleConflict();
        }
        previousStatus = writer.status;
      },
      saved: (snapshot, revision) => {
        keepRecovery();
        // Clear remote recovery only after all current text has reached the document.
        if (!writer.dirty) void persistent.current?.flush();
        if (!live) {
          recordTitle(storedTitle(snapshot));
          return;
        }
        recordSaved(storedTitle(snapshot), revision);
        const previous = targets ?? savedLinks(markdown, analysis.signal);
        targets = savedLinks(snapshot.markdown, analysis.signal);
        void Promise.all([previous, targets]).then(([before, after]) => {
          if (!live) return;
          if (before !== after) refreshMetadata();
          else refreshTimer.current ??= setTimeout(refreshMetadata, 30_000);
        });
      },
    });
    let settling: Promise<void> | undefined;
    // A conflict whose two sides changed different lines is merged and goes on saving, as Notion's
    // does; changes to the same lines still stop for the writer to decide (inline editing spec).
    const settleConflict = async () => {
      if (composing.current || !writer.error || governanceFailure(writer.error).code !== "REVISION_CONFLICT") return;
      const expected = writer.revisionId;
      let theirs: { title: string; metadataTitle?: string; markdown: string; revisionId: string };
      try {
        theirs = await governanceRequest(`/api/documents/${detail.inspectorData.documentId}/peek?brief`);
      } catch { return; }
      if (!live || comparing.current || composing.current || !writer.error || writer.revisionId !== expected || theirs.revisionId === expected) return;
      flushRef.current();
      const base = writer.saved, mine = writer.current;
      const markdown = mergeText(base.markdown, mine.markdown, theirs.markdown);
      // The field holds what was typed. Their title is no change of it when the base's field, over their text, gives
      // the same one; else it is read as this page reads its own when it opens.
      const theirsTitle = oneLineTitle(storedTitle({ title: base.title, markdown: theirs.markdown })) === oneLineTitle(theirs.title).trim()
        ? base.title : titleFieldValue({ ...theirs, metadataTitle: theirs.metadataTitle });
      const title = mine.title === base.title ? theirsTitle : theirsTitle === base.title || theirsTitle === mine.title ? mine.title : null;
      if (markdown === null || title === null) return;
      if (!writer.rebase({ title: theirsTitle, markdown: theirs.markdown }, theirs.revisionId, { title, markdown })) return;
      renamedElsewhere(theirs.title);
      applyExternalText(markdown);
      setContent(writer.current);
      keepRecovery();
    };
    settleRef.current = () => { settling = settleConflict(); };
    writer.pause(true);
    queue.current = writer;
    const remote = personal ? new PersistentDraft(`/api/workspaces/${detail.inspectorData.workspaceId}/personal`, `draft:${detail.inspectorData.documentId}`, () => {}, { autoSync: false, delay: 15_000 }) : null;
    persistent.current = remote;
    void (async () => {
      const local = readDraft(browserDraftStorage(), keyRef.current);
      const account = await remote?.load();
      if (!live) return;
      const kept = local ?? account;
      // Kept by a version that wrote the stored title into the field, or by this one: read the same way.
      const draft = kept && { ...kept, title: titleFieldValue({ ...kept, metadataTitle }) };
      if (draft && (draft.title !== initialTitle || draft.markdown !== markdown)) {
        // Written over the current version, it is this writer's own unsaved text: it goes on saving,
        // as Notion's does. Over an older one, saving it would overwrite what was saved since.
        if (draft.baseRevisionId !== revisionId) staleDraftBase.current = { revisionId: draft.baseRevisionId };
        writer.change({ title: draft.title, markdown: draft.markdown });
        setContent(writer.current);
        if (draft.baseRevisionId === revisionId) writer.pause(!authorization.current);
        else {
          setRecovery("stale");
          const { revisions } = detail.inspectorData;
          const base = revisions.find(item => item.id === draft.baseRevisionId);
          if (!base) setRecoveryMetadata("unavailable");
          else {
            setRecoveryMetadata("loading");
            void governanceRequest<{ revisionId: string; metadata: Record<string, unknown> }>(`/api/documents/${detail.inspectorData.documentId}/recovery-metadata?revision=${base.revisionNo}`).then(result => {
              if (!live || discardingRef.current) return;
              if (result.revisionId !== draft.baseRevisionId || !result.metadata || typeof result.metadata !== "object" || Array.isArray(result.metadata)) {
                setRecoveryMetadata("unavailable");
                return;
              }
              currentMetadata.current = result.metadata;
              setRecoveryMetadata("ready");
            }).catch(() => { if (live && !discardingRef.current) setRecoveryMetadata("unavailable"); });
          }
        }
      } else writer.pause(!authorization.current);
      setLoaded(true);
    })();
    const timer = setTimeout(() => { if (live && !editor.current) setFailed(true); }, 15_000);
    void import("./editor/rendered-editor").then(module => {
      editorLoaded = true;
      if (live) setEditor(() => module.RenderedEditor);
    }).catch(() => { if (live) setFailed(true); });
    const persist = () => {
      try { flushRef.current(); } catch { /* Last serialized recovery copy survives editor teardown. */ }
      keepRecovery();
    };
    const pressEnded = () => {
      standInPressed.current = false;
      if (!revealAfterPress.current) return;
      revealAfterPress.current = false;
      // A mouse release dispatches pointerup, mouseup and click in one task; the next task is after them.
      setTimeout(() => { if (live) setReady(true); }, 0);
    };
    // The page may be going (a closed tab, a reload, a phone putting it away): what is unsaved is sent
    // now, with a request that outlives the page. The recovery copy stays until the save is acknowledged.
    const sendNow = () => {
      persist();
      void writer.flush({ keepalive: true });
    };
    // A tab left open while the document was saved elsewhere (another tab, another device) shows the
    // newer revision when it comes back, so the next keystroke does not start from an old one. Only
    // while nothing here is unsaved: the refresh is adopted by the effect below, never over input.
    const catchUp = () => {
      if (live && !pending.current && !writer.dirty && !writer.error) router.refresh();
    };
    const saves = typeof BroadcastChannel === "function" ? new BroadcastChannel("kh:document-saved") : null;
    savesRef.current = saves;
    if (saves) saves.onmessage = ({ data }: MessageEvent<{ documentId?: string; revisionId?: string }>) => {
      if (data?.documentId === detail.inspectorData.documentId && data.revisionId !== writer.revisionId) catchUp();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") sendNow();
      else { signedInAgain(); writer.retryNow(); catchUp(); }
    };
    // Signing in again happens in another tab or window, so coming back to this one is when to try again.
    const signedInAgain = () => { if (writer.error && isSignInExpired(governanceFailure(writer.error))) void writer.retry(); };
    const online = () => writer.retryNow();
    // Until no word is being composed: at once, or after the end of it has been handled here. A page left meanwhile
    // has no more words to wait for.
    let left!: () => void;
    const leaving = new Promise<void>(resolve => { left = resolve; });
    const composed = async () => {
      while (live && composing.current) {
        await Promise.race([leaving, new Promise(resolve => window.addEventListener("compositionend", () => setTimeout(resolve, 0), { once: true }))]);
      }
    };
    // An action on this page from a menu or the palette: what is unsaved goes first, and the action waits for it
    // (`document-flush`), also when the reader leaves meanwhile and the save goes with them.
    const flushForAction = (event: Event) => {
      const request = (event as CustomEvent<DocumentFlushRequest>).detail;
      if (!request || (request.documentId !== undefined && request.documentId !== detail.inspectorData.documentId)) return;
      const save = () => saveEverything(writer, {
        once: request.once,
        composed,
        // Once the editor goes, its last words are already with the writer.
        collect: () => { if (live) persist(); },
        recover: async (failure) => {
          if (governanceFailure(failure).code !== "REVISION_CONFLICT") return writer.retry();
          // A merge waits for the composing to end, too.
          await composed();
          await settling;
        },
      });
      // Image insertion and Markdown import are mutually exclusive. Wait for the file
      // before collecting the editor's snapshot. A refused file leaves nothing to save.
      const file = uploadFlight.current ?? importFlight.current?.catch(() => {});
      request.wait(file ? file.then(save) : save());
    };
    window.addEventListener(DOCUMENT_FLUSH_EVENT, flushForAction);
    const unload = (event: BeforeUnloadEvent) => {
      persist();
      // Asked only when what is unsaved cannot go with the page: too large for that request, a failed
      // or paused save (composing, recovering), or a save still in flight.
      // An import on its way is such a save too.
      if (importFlight.current || (writer.dirty && !discardingRef.current && !writer.canSendOnLeave())) event.preventDefault();
    };
    window.addEventListener("pagehide", sendNow);
    window.addEventListener("beforeunload", unload);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", signedInAgain);
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, pressEnded, true);
    // Not captured: a captured blur is any element's, and a press moves focus.
    window.addEventListener("blur", pressEnded);
    return () => {
      persist();
      live = false;
      left();
      analysis.abort();
      earlyParse.current = undefined;
      alive.current = false;
      clearTimeout(timer);
      clearTimeout(refreshTimer.current);
      // Navigation inside the app: what is unsaved goes with it, as the page would on a reload.
      writer.leave();
      const lastSave = writer.saveCurrent({ afterLeaving: true });
      // Also when it fails: a save before it may have had the title.
      void lastSave.then(refreshTitleElsewhere, refreshTitleElsewhere);
      // A rename nobody answered for: once its last save is in, the next page asks (rename updates links design, part 1).
      const linked = linkedTitleRef.current;
      if (!discardingRef.current && (writer.dirty ? storedTitle(writer.current) : knownTitle.current) !== linked) {
        void lastSave.then(() => offerTitleLinks(showToast, detail.inspectorData.documentId, linked), () => {});
      }
      remote?.dispose();
      saves?.close();
      window.removeEventListener("pagehide", sendNow);
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("online", online);
      window.removeEventListener(DOCUMENT_FLUSH_EVENT, flushForAction);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", signedInAgain);
      for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, pressEnded, true);
      window.removeEventListener("blur", pressEnded);
    };
    // A document identity mounts a new component; server refreshes must not reset edits or history.
  }, []);

  useEffect(() => {
    queue.current?.pause(!loaded || !authorization.current || !!recovery || composing.current);
  }, [loaded, confirmed, access.actions.canWrite, access.workspace.lifecycleState, recovery]);
  useEffect(() => {
    // The server already supplied the initial outline. Coalesce source edits too.
    if (content.markdown === measured.current) return;
    const timer = setTimeout(() => {
      // Compare with the last committed outline. The editor may already contain
      // a later edit, and source or remote changes have no matching snapshot.
      const snapshot = editorSnapshot.current;
      const headings = snapshot?.markdown === content.markdown ? snapshot.headings : undefined;
      if (headings !== undefined && headings === measuredHeadings.current) {
        measured.current = content.markdown;
        setWords(countWords(content.markdown));
        return;
      }
      void analyze("outline", content.markdown, controller.signal).then(async outline => {
        if (controller.signal.aborted) return;
        outline ??= (await import("@/shared/markdown/outline")).extractOutline(content.markdown);
        if (controller.signal.aborted) return;
        measured.current = content.markdown;
        setWords(countWords(content.markdown));
        measuredHeadings.current = headings;
        setOutline(outline);
      });
    }, 300);
    const controller = new AbortController();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [content.markdown]);
  // Ordinary autosaves never replace the editor DOM.
  useEffect(() => {
    if (ready && !source && editor.current && sourceRef.current) {
      try {
        editor.current.replaceMarkdown(content.markdown, { returningFromSource: true });
        sourceRef.current = false;
        if (returningCaret.current !== null) {
          editor.current.restoreSourceCaret(content.markdown, returningCaret.current);
          returningCaret.current = null;
        }
      }
      catch { setFailed(true); }
    }
  }, [source, ready, content.markdown]);

  useEffect(() => {
    if (!loaded || !queue.current || receivedRevision.current === revisionId) return;
    receivedRevision.current = revisionId;
    if (detail.inspectorData.selectedRevisionNo <= acknowledgedRevisionNo.current) return;
    const writer = queue.current;
    if (!loaded || !writer || writer.revisionId === revisionId || pending.current || composing.current || recovery) return;
    const next = { title: titleFieldValue({ title: detail.title, markdown, metadataTitle: metadata.title }), markdown };
    if (!writer.adopt(next, revisionId)) return;
    currentMetadata.current = metadata;
    carriedTitle.current = null;
    applyExternalText(markdown);
    setContent(next);
    renamedElsewhere(detail.title);
    setHeadingAliases(detail.inspectorData.headingAliases);
    setSavedAt(detail.updatedAt);
    acknowledgedRevisionNo.current = detail.inspectorData.selectedRevisionNo;
    setSavedRevision(revisionId);
  }, [loaded, revisionId, detail.title, detail.updatedAt, detail.inspectorData.selectedRevisionNo, markdown, metadata, recovery]);
  const { renderCode, renderCorner, colourCode } = useCodeRendering(content.markdown);
  useLayoutEffect(() => {
    if (!ready || source || failed || !window.location.hash) return;
    scrollToDocumentHash(headingAliases);
  }, [ready, source, failed]);
  // Source is a peer view, not a fallback: entering it puts the caret in the field, leaving it returns to the text.
  useLayoutEffect(() => {
    if (!source && !failed) return;
    const textarea = sourceTextarea.current;
    if (!textarea) return;
    const offset = !failed && editor.current ? editor.current.sourceOffset(textarea.value) : textarea.value.length;
    textarea.setSelectionRange(offset, offset);
    textarea.focus();
  }, [source, failed]);
  useLayoutEffect(() => {
    const leaving = wasSource.current && !source;
    wasSource.current = source;
    if (!leaving || failed || !ready) return;
    // The source field is removed in this commit; return the caret after the browser has settled the
    // focus that its removal leaves on <body>.
    const frame = requestAnimationFrame(() => editor.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [source, failed, ready]);
  // ⌘/ works from the page too: a click can leave focus on <body>, where the editor's own handler cannot run.
  useEffect(() => {
    if (!loaded || failed || recovery) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || composing.current) return;
      // Same rule as the editor's own handler: a list key on the layouts where Shift-7 types "/" is
      // the editor's, not this one. (A target outside the editor is never a list key.)
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key !== "/" || event.isComposing || event.keyCode === 229) return;
      if (event.shiftKey && isListKey(event)) return;
      const target = event.target;
      // The editor and the source field handle their own keys; a field elsewhere is not ours.
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      event.preventDefault();
      // One owner: stop the press-area capture listener from toggling the same press back.
      event.stopPropagation();
      toggleSource.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [loaded, failed, recovery]);
  useEffect(() => {
    const textarea = sourceTextarea.current;
    if (!textarea) return;
    const selection = sourceSelection.current;
    if (selection) {
      sourceSelection.current = null;
      textarea.setSelectionRange(selection.start, selection.end, selection.direction);
    }
    // `scrollHeight` includes padding but not the field's border: a border-box height of it alone
    // would leave the last two pixels of text behind the border.
    const fit = () => { textarea.style.height = "auto"; textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`; };
    fit();
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      fit();
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [source, failed, content.markdown]);
  const writer = queue.current;
  const failure = writer?.error ? governanceFailure(writer.error) : null;
  // Coming back to the window tries the save again, and the press that did it may be on "Sign in again": that message
  // stays until the save goes through or is refused for something else.
  const signInFailure = useRef<GovernanceFailure | null>(null);
  if (failure) signInFailure.current = isSignInExpired(failure) ? failure : null;
  else if (writer?.status === "saved" || writer?.status === "pending") signInFailure.current = null;
  const error = failure ?? signInFailure.current;
  // A failed save that is being tried again says so once, and goes on saying it through each attempt rather than
  // leaving and returning every few seconds (2026-12-28-ui-review-third-round-design.md, part 5).
  const offline = useOffline();
  const heldWaiting = useRef(false);
  if (writer?.error) heldWaiting.current = writer.retrying;
  else if (writer?.status === "saved" || writer?.status === "pending") heldWaiting.current = false;
  const waiting = heldWaiting.current;
  const conflict = error?.code === "REVISION_CONFLICT";
  // The page was locked while this editor was open (page lock design): its next save was refused. The text stays
  // here and in the drafts, and the editor stops taking more of it, since none of it could be saved.
  const lockedOut = error?.code === "DOCUMENT_LOCKED";
  // The same for a page archived meanwhile (operation gaps design, part 2).
  const archivedOut = error?.code === "DOCUMENT_ARCHIVED";
  const signedOut = isSignInExpired(error);
  // Why the page could not be unlocked or restored, until its save goes through.
  const [reopening, setReopening] = useState(false);
  const [notReopened, setNotReopened] = useState<GovernanceFailure | null>(null);
  const [reopened, setReopened] = useState<"unlocked" | "restored" | null>(null);
  useEffect(() => { if (!error) { setNotReopened(null); setReopened(null); } }, [!error]);
  const dirty = !!writer?.dirty || pending.current;
  const writable = loaded && authorization.current;
  const editable = writable && !lockedOut && !archivedOut && !importing;
  const imagesEnabled = editable && (ready || source || failed) && !recovery && !discarding && !comparison;
  const images = useImageUpload({
    workspaceId: detail.inspectorData.workspaceId,
    documentId: detail.inspectorData.documentId,
    enabled: imagesEnabled,
    source: source || failed,
    editor,
    textarea: sourceTextarea,
    onSourceChange: applyMarkdown,
  });
  const library = useImageLibrary({
    workspaceId: detail.inspectorData.workspaceId,
    documentId: detail.inspectorData.documentId,
    disabled: !imagesEnabled || images.uploading,
    prepareInsertion: images.prepareInsertion,
  });
  const { uploadFlight, invalidateUpload } = images;
  const titleHandoffPending = !ready && !source && !failed && hasNewNoteDraft(detail.inspectorData.documentId);
  const status = !loaded ? "loading" : recovery ? "recovery" : error ? "error" : writer?.status === "saving" ? "saving" : dirty ? "pending" : "saved";
  // The page below already explains the recovery in full; the header's slot stays one short word.
  const attention = recovery ? "Recovered" : error ? "Not saved" : undefined;
  // The page is the editor: a first visit says so once, then the hint stays out of the way.
  const [showEditHint, setShowEditHint] = useState(false);
  useEffect(() => {
    if (editable && !readStored("local", "kh:edit-hint-seen")) setShowEditHint(true);
  }, [editable]);
  const dismissEditHint = useCallback(() => {
    setShowEditHint(false);
    writeStored("local", "kh:edit-hint-seen", "1");
  }, []);
  // Older browsers need a fallback for CSS field-sizing.
  const resizeTitle = useCallback(() => {
    const element = titleInput.current;
    if (!element || CSS.supports("field-sizing", "content")) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, []);
  useLayoutEffect(resizeTitle, [content.title, resolved.source, titleFocused, resizeTitle]);
  useEffect(() => {
    window.addEventListener("resize", resizeTitle);
    return () => window.removeEventListener("resize", resizeTitle);
  }, [resizeTitle]);
  const serverRevisions = detail.inspectorData.revisions;
  const revisions = [...serverRevisions.filter(item => !localRevisions.some(local => local.id === item.id)), ...localRevisions]
    .filter(item => item.history?.state !== "WORKING" || item.id === savedRevision);
  async function keepVersion(name: string) {
    if (uploadFlight.current) await uploadFlight.current;
    flushRef.current();
    const currentWriter = queue.current;
    if (!currentWriter || !editable || recovery || composing.current) throw new Error("Finish editing or recovering the document before keeping a version.");
    const expectedCurrentRevisionId = await currentWriter.saveCurrent();
    const revision = await governanceRequest<SavedRevision>(`/api/documents/${detail.inspectorData.documentId}/checkpoint`, "POST", { expectedCurrentRevisionId, name }, { notifyMutation: false });
    const history = revision.history;
    setLocalRevisions(previous => [...previous.filter(item => item.id !== revision.revisionId), {
      id: revision.revisionId, revisionNo: revision.revisionNo, createdAt: revisions.find(item => item.id === revision.revisionId)?.createdAt ?? savedAt,
      history: history ? { ...history, windowStartedAt: history.windowStartedAt ? new Date(history.windowStartedAt) : null } : undefined,
    }]);
    metadataDirty.current = true;
    refreshMetadata();
  }
  const displayTitle = dirty || recovery ? storedTitle(content) : savedTitle;
  // The browser tab names the page as it is being written, as Notion's does; the app's name when it goes.
  useTabTitle(displayTitle);
  // After the commit that makes the editor writable again: a read-only one takes no focus.
  // A fast import can commit the new content without ever rendering importing=true.
  useEffect(() => {
    if (importing || !focusImported.current) return;
    focusImported.current = false;
    editor.current?.focusStart();
  }, [importing, content]);
  /** Enter, or ArrowDown on the last line, in the title: on to the start of the content (never a line break in the title). */
  function leaveTitle() {
    if (source || failed) {
      const textarea = sourceTextarea.current;
      textarea?.focus();
      textarea?.setSelectionRange(0, 0);
    } else editor.current?.focusStart();
  }
  const focusDraftMarkdown = useRef(false);
  useLayoutEffect(() => {
    if (!editable || (!ready && !source && !failed)) return;
    const arrived = takeNewNote(detail.inspectorData.documentId);
    if (arrived === null) return;
    const previous = queue.current!.current;
    const next = { title: arrived.text || previous.title, markdown: arrived.body || previous.markdown };
    if (next.title !== previous.title || next.markdown !== previous.markdown) change(next);
    if (arrived.body && !source && !failed) {
      try { editor.current?.replaceMarkdown(next.markdown, { preserveTrailingInput: true }); }
      catch {
        focusDraftMarkdown.current = arrived.entered;
        setFailed(true);
      }
    }
    if (arrived.entered) {
      if (source || failed) focusDraftMarkdown.current = true;
      else if (!focusDraftMarkdown.current) focusArrival(() => editor.current?.focusEnd(false));
      return;
    }
    const input = titleInput.current;
    if (!input) return;
    // Update before focusing, so the selection is in the handed-over value in this frame.
    if (arrived.text) input.value = arrived.text;
    focusArrival(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, [editable, ready, source, failed]);
  useLayoutEffect(() => {
    const input = sourceTextarea.current;
    if (!input || !focusDraftMarkdown.current) return;
    focusDraftMarkdown.current = false;
    input.value = queue.current!.current.markdown;
    focusArrival(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, [ready, source, failed, content.markdown]);
  // ArrowUp on the content's first line, or Backspace in its empty first paragraph, leads to the title,
  // at its end (keys spec, decision 3). The editor fires `kh:editor-exit-top` (notion-keys' EXIT_TOP; the
  // editor is loaded lazily, so the name is spelled here rather than imported) and goes on only if claimed.
  useEffect(() => {
    const area = pressArea.current;
    if (!area) return;
    const claim = (event: Event) => {
      const input = titleInput.current;
      if (!input || input.disabled) return;
      event.preventDefault();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    area.addEventListener("kh:editor-exit-top", claim);
    return () => area.removeEventListener("kh:editor-exit-top", claim);
  }, []);
  /** A caret in an item that is a to-do, or in a toggle's title: where Mod-Enter belongs to the editor too. */
  function caretInTodo() {
    const at = window.getSelection()?.anchorNode;
    const element = at instanceof Element ? at : at?.parentElement;
    if (!element?.closest(".ProseMirror")) return false;
    return element.closest("li")?.getAttribute("data-item-type") === "task" || !!element.closest("summary");
  }
  /** A press below the text puts the caret at its end, in a new empty paragraph (keys spec, decision 1). */
  function pressBelow(event: React.MouseEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.target !== event.currentTarget || !editable || source || failed || !ready) return;
    const content = pressArea.current?.querySelector(".ProseMirror");
    if (!content || event.clientY <= content.getBoundingClientRect().bottom) return;
    event.preventDefault();
    editor.current?.focusEnd();
  }
  const Article = "article";
  // The page's own actions live in the pinned line rather than on a row above the title.
  // The title is edited where it is read, so there is no Rename control: a button for it
  // only repeats what the title (or the opening H1) already does.
  const markdownSource = {
    shown: source || failed,
    disabled: !loaded || failed || importing || images.uploading,
    reason: !loaded ? "Markdown source is available once the editor loads" : failed ? "Rendered editing is unavailable; the Markdown source stays open" : undefined,
    toggle: () => toggleSource.current(),
  };
  function loadSavedVersion() {
    if (!alive.current) return;
    discardingRef.current = true;
    queue.current?.dispose();
    clearDraft(browserDraftStorage(), keyRef.current);
    const { workspaceId, sourceId, documentId } = detail.inspectorData;
    // An archived page is read where archived pages are shown; its own address would only lead there.
    const load = () => {
      if (archivedOut) window.location.assign(documentViewPath({ workspaceId, sourceId, documentId, includeArchived: true }));
      else window.location.reload();
    };
    void persistent.current?.clear().then(() => { if (alive.current) load(); });
    if (!persistent.current) load();
  }

  /** The page was locked or archived while it was open: puts that right, then saves what waits here. */
  async function reopenAndSave() {
    const { documentId } = detail.inspectorData;
    setReopening(true);
    setNotReopened(null);
    try {
      if (archivedOut) await governanceRequest(`/api/documents/${documentId}/restore`, "POST");
      else await requestPageLock(documentId, false);
      await queue.current?.retry();
      if (!alive.current) return;
      // What had stood in the way is gone, and the save may still have met something else.
      if (queue.current?.error) setReopened(archivedOut ? "restored" : "unlocked");
      router.refresh();
    } catch (failure) {
      if (alive.current) setNotReopened(governanceFailure(failure));
    } finally {
      if (alive.current) setReopening(false);
    }
  }

  function compareChanges() {
    if (!writer || composing.current) return;
    flushEditor();
    comparing.current = true;
    const mine = writer.current;
    setComparison({ title: storedTitle(mine), markdown: mine.markdown });
  }

  const downloadChanges = (
    <Button variant="link" disabled={recovery === "stale" && recoveryMetadata === "loading"} onClick={async () => {
      flushEditor();
      const value = queue.current!.current;
      const output = await buildRecoveryMarkdown({ title: storedTitle(value), markdown: value.markdown, metadata: currentMetadata.current });
      downloadMarkdown(output.title, output.markdown, { recovery: output.recovery });
    }}>Download my changes</Button>
  );

  const article = <>
    {images.feedback}
    <RenameImpact documentId={detail.inspectorData.documentId} previous={linkedTitle} title={displayTitle} saved={savedTitle}
      onAnswered={title => {
        setLinkedTitle(title);
        // What links here is listed below and in the Links tab.
        metadataDirty.current = true;
        refreshMetadata();
      }} />
    {editable && <EditingNotice userId={userId} documentId={detail.inspectorData.documentId} offline={offline} willSave={!recovery && (!error || waiting)} />}
    {recovery && <p role="status" className="mb-3 text-body-sm">
      This document changed while you were away. Saving is paused. Preview the draft to restore it or save a copy.{" "}
      <Button variant="link" onClick={() => setDiscarding(true)}>Discard recovered changes</Button>
    </p>}
    {recovery === "stale" && recoveryMetadata === "loading" ? <p role="status" className="mb-3 text-body-sm">Loading the draft's original metadata…</p> : null}
    {recovery === "stale" && recoveryMetadata === "unavailable" ? <p role="status" className="mb-3 text-body-sm">The draft's original metadata is unavailable; the download uses metadata from the latest saved version.</p> : null}
    {/* Offline, the notice above has said it all: only the download is left to offer. */}
    {waiting && <div className="mb-3">
      {!offline && <p role="alert" className="mb-1 text-body-sm">Couldn&apos;t save just now. Your text is kept here. Trying again automatically.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!offline && <>
          <Button variant="link" disabled={!writable} onClick={() => void writer?.retry()}>Retry save</Button>
          <Button variant="link" disabled={images.uploading} onClick={() => setDiscarding(true)}>Load latest version</Button>
        </>}
        {downloadChanges}
      </div>
    </div>}
    {error && !waiting && <div className="mb-3">
      {/* A conflict is said once, in the reader's words; the server's wording would say it again. */}
      <GovernanceError error={conflict ? { ...error, message: "Someone updated this document." }
        : archivedOut ? { ...error, message: "This page was archived while you were editing." }
        : lockedOut ? { ...error, message: "This page was locked while you were editing." } : error} />
      {conflict ? <p className="text-body-sm">Your text is still here. Compare the two versions before saving.</p> : null}
      {lockedOut || archivedOut ? <p className="text-body-sm">Your text is still here and has not been saved. {lockedOut ? "Unlock" : "Restore"} the page to save it, or download your changes.</p> : null}
      {reopened && !lockedOut && !archivedOut ? <p className="text-body-sm">The page is {reopened} now, but your text has not been saved.</p> : null}
      {signedOut ? <p className="text-body-sm">Your text is kept here. Saving goes on when you come back to this tab.</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {(lockedOut || archivedOut) && <Button variant="secondary" disabled={!writable || reopening} onClick={() => void reopenAndSave()}>{lockedOut ? "Unlock and save" : "Restore and save"}</Button>}
        {!conflict && <Button variant="link" disabled={!writable || reopening} onClick={() => void writer?.retry()}>Retry save</Button>}
        {/* Signed out, there is no latest version to load: only the text would be lost. */}
        {!signedOut && <Button variant="link" disabled={reopening || images.uploading} onClick={() => setDiscarding(true)}>{archivedOut ? "Open archived page" : "Load latest version"}</Button>}
      </div>
      <GovernanceError error={notReopened} />
    </div>}
    {((error && !waiting) || recovery) && <div className="flex flex-wrap items-center gap-2">
      {(conflict || recovery) && <Button variant="secondary" disabled={images.uploading || recoveryMetadata === "loading"} onClick={compareChanges}>
        {recovery ? "Preview draft" : "Compare changes"}
      </Button>}
      {downloadChanges}
    </div>}
    {((error && !waiting) || recovery) && resolved.title ? <p className="mb-3 text-caption text-kh-text-muted">Keep the .kh-recovery.md filename ending when uploading this draft to restore it accurately.</p> : null}
    {failed && <p role="status" className="mb-3 text-body-sm">Rendered editing is unavailable. You can continue in Markdown.</p>}
    <div ref={pressArea} data-tab-stays="" {...images.events} onPointerDownCapture={() => { dismissEditHint(); if (!ready) standInPressed.current = true; }} onFocusCapture={dismissEditHint} onCompositionStart={event => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      composing.current = true;
      writer?.pause(true);
    }} onCompositionEnd={event => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      composing.current = false;
      flushEditor();
      writer?.pause(!writable || !!recovery);
      settleRef.current?.();
    }} onBlur={() => flushEditor()} onKeyDownCapture={event => {
      // The image dialog is a React descendant through a portal. Its fields
      // own their shortcuts and composition, independently of the document.
      if (!event.currentTarget.contains(event.target as Node)) return;
      // The page-level listener may have taken this key already; its preventDefault alone would not
      // stop this React capture listener.
      if (event.defaultPrevented || composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if ((event.metaKey || event.ctrlKey) && event.key === "/" && !isListKey(event) && !failed) {
        event.preventDefault();
        toggleSource.current();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && (event.key === "s" || event.key === "Enter")) {
        // In a to-do, and in a toggle's title, Mod-Enter is also the editor's (it ticks the item, or opens and closes
        // the toggle: keys spec decision 4, small-keys spec decision 1): a key already prevented never reaches
        // ProseMirror's keymap, so only the save happens here.
        if (!(event.key === "Enter" && caretInTodo())) event.preventDefault();
        flushEditor(); void writer?.flush();
      }
    }}>
      {!source && !failed && <DocumentPosition ready={ready} partial={partialStandIn} userId={userId} documentId={detail.inspectorData.documentId} />}
      {!ready && !source && !failed && !recovery && (resume ? (
        <div className="space-y-3" role="status">
          <span className="sr-only">Restoring reading position</span>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : standIn)}
      <Article tabIndex={-1} data-review-document={ready && !source && !failed ? "" : undefined} hidden={source || failed || !ready}>
        {loaded && Editor && !failed && <Editor takeOpening={() => earlyParse.current?.()} caretKey={"kh:caret:" + userId + ":" + detail.inspectorData.documentId} titleMeta onNotice={(message) => showToast({ message, tone: "danger" })} snapshotPending={pending.current} reviewMarkdown={ready && !source && !recovery ? content.markdown : undefined} renderCode={renderCode} renderCorner={renderCorner} colourCode={colourCode} links={links} workspaceId={detail.inspectorData.workspaceId} documentId={detail.inspectorData.documentId} writtenTitle={resolved.title || "Untitled"}
          onImageRejected={images.onImageRejected}
          onReplaceImage={images.replace}
          onInsertImage={images.choose}
          transfer={{
            notify: showToast,
            sourceCurrent: id => !!writer && alive.current && authorization.current && !sourceRef.current &&
              !composing.current && !uploadFlight.current && !pending.current && !writer.dirty && !writer.error && writer.revisionId === id,
            saveSource: async expected => {
              // Restoring the pre-move editor state bypasses the edit listener.
              if (editor.current?.getMarkdown() !== expected || queue.current !== writer) throw new Error("The original page changed.");
              pending.current = true;
              flushRef.current();
              if (!writer || writer.current.markdown !== expected) throw new Error("The original page changed.");
              const id = await writer.saveCurrent();
              if (writer.saved.markdown !== expected) throw new Error("The original page changed.");
              return id;
            },
          }}
          markdown={content.markdown} editable={editable && !source} onReady={(instance, openedWith) => {
            editor.current = instance;
            if (openedWith !== queue.current!.current.markdown) instance.replaceMarkdown(queue.current!.current.markdown);
            if (measured.current === queue.current!.current.markdown) measuredHeadings.current = instance.headingKey();
            if (standInPressed.current || pressArea.current?.querySelector(":active")) revealAfterPress.current = true;
            else setReady(true);
          }} onFail={() => setFailed(true)} onUserEdit={() => {
            // Signal dirty immediately, serialize once after a burst. Continuous
            // typing still updates recovery and feeds the autosave queue. Allow
            // more time for long notes where a single full serialization can
            // span multiple keystrokes. Leave a second for the autosave delay.
            const large = content.markdown.length >= 100_000;
            if (!pending.current) {
              pending.current = true;
              snapshotDeadline.current = performance.now() + (large ? 4000 : 1000);
              queueMicrotask(() => { if (alive.current && pending.current) render(value => value + 1); });
            }
            clearTimeout(snapshotTimer.current);
            const timer = setTimeout(async () => {
              const current = () => alive.current && pending.current && !composing.current && timer === snapshotTimer.current;
              if (!current()) return;
              if (!document.hidden && performance.now() < snapshotDeadline.current) {
                await editor.current?.prepareSnapshot?.(() => current() && performance.now() < snapshotDeadline.current);
              }
              if (current()) flushRef.current();
            }, Math.max(0, Math.min(large ? 500 : 200, snapshotDeadline.current - performance.now())));
            snapshotTimer.current = timer;
          }} />}
      </Article>
      {(source || failed) && <textarea ref={sourceTextarea} aria-label="Markdown" value={content.markdown} disabled={!editable}
        spellCheck={false} autoCapitalize="off" autoCorrect="off" placeholder="Write in Markdown. Start with # to name the document."
        onChange={event => applyMarkdown(event.target.value)} onPaste={pasteImageAddress} className={MARKDOWN_SOURCE_FIELD} />}
    </div>
    {ready && !recovery && !failed && !source && !images.uploading && (importing || (editable && !content.markdown)) && (
      // One quiet list under the prompt. Pulled out by the buttons' padding, so their icons stand on the text's edge.
      <div data-note-start="" className="-ml-3 flex flex-col items-start">
        {(importing || canImportInto(content)) && <ImportMarkdown onImport={importFile} />}
        {editable && !content.markdown && <NoteTemplates key={detail.inspectorData.documentId} userId={userId}
          workspaceId={detail.inspectorData.workspaceId} getEditor={() => editor.current} onApplied={name => {
            const { current } = queue.current!;
            if (current.title.trim()) return;
            // Not typed there, so an opening H1 written later still names the page.
            carriedTitle.current = name;
            change({ ...current, title: name });
          }} />}
        {editable && !detail.pageIcon && !content.markdown &&
          <ArchiveEmptyNote offer ready={status === "saved"} workspaceId={detail.inspectorData.workspaceId} documentId={detail.inspectorData.documentId}
            sourceId={detail.inspectorData.sourceId} revisionId={savedRevision} title={displayTitle} />}
      </div>
    )}
  </>;
  function replaceLinks(expected: string, markdown: string) {
    if (!editable || !authorization.current || recovery || composing.current || discardingRef.current) return false;
    flushEditor();
    const previous = queue.current?.current;
    if (!previous || previous.markdown !== expected) return false;
    applyExternalText(markdown);
    change(withMarkdown(previous, markdown));
    return true;
  }
  const ownsTitle = resolved.source === "METADATA" ? markdownOpensWithHeading(content.markdown) : resolved.source === "H1";
  const linkEditing = editable && !recovery && (ready || source || failed)
    ? { markdown: content.markdown, replace: replaceLinks } : null;
  return <LinkEditingContext.Provider value={linkEditing}><DocumentDetailClient {...detail} title={displayTitle} updatedAt={savedAt} onInspect={refreshMetadata} onKeepVersion={editable && !recovery ? keepVersion : undefined}
    inspectorData={{ ...detail.inspectorData, headingAliases, revisions, showsImages: mentionsUpload(content.markdown), selectedRevisionNo: revisions.find(item => item.id === savedRevision)?.revisionNo ?? detail.inspectorData.selectedRevisionNo }}
    breadcrumb={[...detail.breadcrumb.slice(0, -1), { label: displayTitle }]} outline={source || failed ? [] : outline}
    contentOwnsTitle={ownsTitle}
    metaInArticle={ownsTitle && !source && !failed}
    wordCount={words}
    editHint={showEditHint ? "Click anywhere in the text to edit." : undefined}
    editorActions={{ status: <AutosaveIndicator state={status} attention={attention} />, image: { button: images.button, menuItem: <>{images.menuItem}{library.menuItem}</> } }}
    markdownSource={markdownSource}
    titleControl={resolved.source !== "H1" || titleFocused ? <textarea ref={titleInput} name="title" aria-label="Title" placeholder="Untitled" spellCheck={false} value={content.title} disabled={!editable || titleHandoffPending} maxLength={512} rows={1}
      {...titleEvents}
      onFocus={() => setTitleFocused(true)} onBlur={() => setTitleFocused(false)}
      onChange={event => { carriedTitle.current = null; change({ ...queue.current!.current, title: composing.current ? event.target.value : readTitleField(event.target) }); }}
      onKeyDown={event => {
        if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) event.currentTarget.blur();
          else leaveTitle();
        } else if (event.key === "ArrowDown" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && caretOnLastLine(event.currentTarget)) { event.preventDefault(); leaveTitle(); }
      }}
      className="mt-2 block w-full min-h-[1lh] [field-sizing:content] resize-none overflow-hidden break-words border-0 bg-transparent p-0 text-page-title sm:text-document-title font-bold tracking-tight text-kh-text outline-none placeholder:text-kh-text-muted"
      onCompositionStart={() => { composing.current = true; writer?.pause(true); }}
      onCompositionEnd={() => { composing.current = false; writer?.pause(!writable || !!recovery); settleRef.current?.(); }} /> : undefined}>
    <div className="kh-reading-column py-6" data-press-below={editable && !source && !failed ? "" : undefined} onMouseDown={pressBelow}>
      {personal && <ReadRevisionMarker workspaceId={detail.inspectorData.workspaceId} documentId={detail.inspectorData.documentId} revisionId={savedRevision} opened={openedToRead} writing />}
      {personal ? <OwnerReviewPanel arrival={reviewArrival} documentId={detail.inspectorData.documentId} revisionId={savedRevision} markdown={content.markdown} sourceView={source || failed} prepareComment={prepareComment} commentAvailable={editable && ready && !recovery && !source && !failed && !images.uploading} contentPending={dirty || !!recovery || source || failed || !ready || images.uploading}>{article}</OwnerReviewPanel> : article}
      {backlinks}
    </div>
    {comparison && <RecoveryComparison documentId={detail.inspectorData.documentId} workspaceId={detail.inspectorData.workspaceId}
      draft={!!recovery} mine={comparison} metadata={currentMetadata.current} writable={writable} onSaved={loadSavedVersion}
      onClose={() => { comparing.current = false; setComparison(null); }} />}
    {library.dialog}
    <ConfirmDialog open={discarding} onOpenChange={setDiscarding} title="Discard your unsaved changes?"
      description="Download your changes first if you want to keep them. Loading the latest version will discard the text in this editor."
      confirmLabel="Discard and load latest" cancelLabel="Keep editing" onConfirm={loadSavedVersion} />
  </DocumentDetailClient></LinkEditingContext.Provider>;
}
