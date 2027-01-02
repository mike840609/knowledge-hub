"use client";

import { onDemand } from "@/lib/on-demand";
import { FileCode2, PanelRight } from "lucide-react";
import { PersistentDraft, type DraftStatus } from "@/lib/persistent-draft";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { DocumentPane } from "./document-pane";
import { DocumentActionsMenu } from "./document-actions-menu";
import { InspectorContext } from "./inspector-context";
import { OutlineDisclosure, OutlineRail } from "./document-outline";
import type { OutlineEntry } from "@/shared/markdown/outline";
import { useScrollRestoration } from "./use-scroll-restoration";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { readTitleField } from "@/lib/one-line-title";
import { useRefusedFiles } from "@/components/knowledge/use-refused-files";
import { useHydrated } from "@/components/shell/use-hydrated";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { refreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { GovernanceError, governanceFailure, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { moveTitle, resolveAuthoredTitle } from "@/lib/authored-title";
import { matchesInitial } from "@/lib/composer-output";
import { browserDraftStorage, clearDraft, readDraft, syncDraft, type DraftKey } from "@/lib/document-draft";
import { markdownOpensWithHeading } from "@/lib/markdown-title";
import { MARKDOWN_SOURCE_FIELD, pasteImageAddress } from "./markdown-source";
import { MAX_MARKDOWN_BYTES, markdownBytes } from "@/lib/markdown-limits";
import { downloadMarkdown } from "@/lib/download-markdown";
import { buildRecoveryMarkdown } from "@/lib/recovery-markdown";
import { DraftSizeHint } from "./draft-size-hint";
import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "./document-flush";
import { DocumentBreadcrumb, type DocumentBreadcrumbSegment } from "./document-breadcrumb";
import type { MarkdownEditor } from "./editor/editor-core";
import type { RenderedEditorProps } from "./editor/rendered-editor";
import { useImageLibrary } from "./use-image-library";
import { useImageUpload } from "./use-image-upload";
import { useFormKeys } from "./use-form-keys";
import { useCodeRendering } from "./editor/use-code-rendering";

// Its code failing to load (offline, or replaced by a deploy) is a failed editor, not a broken page.
function EditorUnavailable({ onFail }: RenderedEditorProps) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

/**
 * How long the editor chunk may take before the composer stops waiting. Webpack's own chunk
 * timeout is about two minutes, during which the Markdown textarea sits disabled; fifteen
 * seconds is a failed load by any measure that matters, and the source works as the fallback.
 */
const EDITOR_LOAD_TIMEOUT_MS = 15_000;

// Loaded on demand and never on the server: Milkdown and ProseMirror stay out of the first bundle.
// A fresh import per attempt — `onDemand` keeps what its loader gave, so retrying through the
// same loader would replay a transient failure until a full reload.
function importRenderedEditor(): Promise<ComponentType<RenderedEditorProps>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut: Promise<ComponentType<RenderedEditorProps>> = new Promise((resolve) => {
    timer = setTimeout(() => resolve(EditorUnavailable), EDITOR_LOAD_TIMEOUT_MS);
  });
  const loaded = import("./editor/rendered-editor").then(
    (module) => module.RenderedEditor,
    () => EditorUnavailable,
  );
  return Promise.race([loaded, timedOut]).finally(() => clearTimeout(timer));
}

type Mode = "rendered" | "source";
type Content = { markdown: string; title: string };

/** How long a successful save waits for the client navigation before a full load. */
const ARRIVAL_GRACE_MS = 3_000;

function fitHeight(textarea: HTMLTextAreaElement) {
  textarea.style.height = "auto";
  // `scrollHeight` includes padding but not the border; adding the border keeps the last line
  // from sitting under it.
  textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
}

export type ComposerSubmit = { title: string; markdown: string; expectedRevisionId: string | null };

const NO_OUTLINE: OutlineEntry[] = [];

/**
 * The composer's muted line: the facts it has to state, then the draft's own status. Split out so
 * the line can be read (and tested) without mounting the whole composer — the draft status is a
 * live region, and what is inside it is what gets announced.
 */
export function ComposerDraftMeta({ untitled, metadataTitle, renameTarget, durableDraft, draftStatus, onRetry }: {
  /** Nothing supplies a title yet, so the document cannot save. */
  untitled: boolean;
  /** The title comes from the uploaded file's frontmatter. */
  metadataTitle: boolean;
  /** The title saving will rename the document to, when that differs from the stored one. */
  renameTarget: string | null;
  durableDraft: boolean;
  draftStatus: DraftStatus;
  onRetry: () => void;
}) {
  // Every fact that can precede the draft status, in one list, so the separator cannot drift from
  // what actually renders before it.
  const hasFacts = untitled || metadataTitle || renameTarget !== null;
  return <>
    {/* Visible, not a `title`: a disabled button's reason must reach keyboard and touch users too (§10). */}
    {untitled ? <span id="composer-untitled-hint">Add a title, or start the document with a # heading, to save</span> : null}
    {metadataTitle ? <span>Title comes from the uploaded file’s frontmatter</span> : null}
    {renameTarget !== null ? <span>Saving will rename this document to “{renameTarget}”</span> : null}
    {/* The line is a row of separate facts: without a separator the sentence before the status runs
        straight into it. It sits outside `role="status"` on purpose — a live region is announced
        whole, so a dot or comma inside would prefix every announcement ("Saving draft…" included)
        and the status would stop reading as its own sentence. */}
    {durableDraft && hasFacts ? <>
      <span aria-hidden="true" className="text-kh-text-faint">·</span>
      <span className="sr-only">, </span>
    </> : null}
    {durableDraft ? <span role="status">
      {({ loading: "Loading draft…", saved: "Draft saved to your account", saving: "Saving draft…", local: "Draft kept on this device · syncing…", error: "Draft sync failed. Keep this page open and retry.", conflict: "Draft changed on another device. Your text is preserved here; copy it before loading another draft.", "too-large": "Draft is too large to save to your account. Download or copy it before leaving.", "too-large-unstored": "Draft is too large to save, and this browser could not keep a local copy. Download it before leaving." })[draftStatus]}
      {draftStatus === "error" && <Button type="button" variant="link" onClick={onRetry}>Retry draft save</Button>}
    </span> : null}
  </>;
}

/**
 * Writing a document, laid out like reading one (composer spec). The header row
 * is the reader's with the actions swapped; the column is the reader's with the
 * article swapped for an editor: the rendered document by default, its Markdown
 * source on request (spec §11). `markdown` is the only state either edits.
 * Everything that decides something lives in `lib/`: the title in
 * `authored-title`, the draft in `document-draft`, the keys in `form-keys`.
 */
export function DocumentComposer({
  workspaceId,
  parentId,
  draftKey,
  standIn,
  initialOutline = NO_OUTLINE,
  inspector,
  location,
  untitledLabel,
  metadataTitle,
  initialTitle,
  initialMarkdown,
  currentRevisionId,
  submitLabel,
  busyLabel,
  cancelHref,
  onSubmit,
  conflictHref,
  blocked,
  footer,
}: {
  /** Where `[[` looks for documents to link to. */
  workspaceId: string;
  /** A new note's images belong to the same Hub source as its destination folder. */
  parentId?: string;
  draftKey: DraftKey;
  /**
   * What stands in for the rendered editor while it loads, rendered on the
   * server by the page: the composer is a client component, so a static import
   * of the Markdown stack here would ship react-markdown to /edit and /new.
   * It is frozen at what the composer opened with — a restored draft replaces
   * it with a skeleton until the editor arrives, rather than a stale article.
   */
  standIn: ReactNode;
  /** The reader's outline of `initialMarkdown`, worked out on the server for the same reason as `standIn`. */
  initialOutline?: OutlineEntry[];
  /** The reader's Details panel for the document being edited; none for a new one. */
  inspector?: ReactNode;
  /** Breadcrumb up to, not including, the document; the resolved title is appended. */
  location: DocumentBreadcrumbSegment[];
  /** The last breadcrumb segment while nothing supplies a title. */
  untitledLabel: string;
  metadataTitle: unknown;
  initialTitle: string;
  initialMarkdown: string;
  /** The revision this editor opened on; null when creating. */
  currentRevisionId: string | null;
  submitLabel: string;
  /** The submit's in-flight label, e.g. "Creating…" for a create, "Saving…" for an edit. */
  busyLabel: string;
  cancelHref: string;
  /** Sends the document and returns where it now lives; throws on refusal. */
  onSubmit: (input: ComposerSubmit) => Promise<string>;
  /** Where "load the latest version" goes after a conflict; null when creating. */
  conflictHref: string | null;
  /** Another operation owns the page, e.g. an upload; nothing here may start. */
  blocked?: boolean;
  footer?: (state: { busy: boolean; clearDrafts: () => Promise<void> }) => ReactNode;
}) {
  const showToast = useToast();
  const titleEvents = useRefusedFiles((message) => showToast({ message, tone: "danger" }));
  const router = useRouter();
  const pathname = usePathname();
  const paneRef = useRef<HTMLDivElement>(null);
  useScrollRestoration(paneRef, pathname);
  // Whether the document has scrolled under the pinned command line, whose lower edge then fades it in.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const onScroll = () => setScrolled(pane.scrollTop > 0);
    onScroll();
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, []);
  const { confirmed, access } = useWorkspaceAuthorization();
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [draftStatus, setDraftStatus] = useState<DraftStatus>("loading");
  const persistent = useRef<PersistentDraft | null>(null);
  // Broken-link seeds and recovered creates keep their own tab drafts. The account has one draft:new per workspace.
  const separateDraft = draftKey.kind === "new" && (draftKey.title !== undefined || draftKey.recoveryId !== undefined);
  const durableDraft = !separateDraft;
  // Everything waits for hydration; see `use-hydrated` for what a native submit costs.
  const hydrated = useHydrated();
  const [title, setTitle] = useState(initialTitle);
  const [markdown, setMarkdown] = useState(initialMarkdown);
  // The same code block as the document page's, loaded once the draft holds a fence (live code block spec, decision 9).
  const { renderCode, renderCorner, colourCode } = useCodeRendering(markdown);
  const [draftBytes, setDraftBytes] = useState(() => markdownBytes(initialMarkdown));
  useEffect(() => {
    const timer = setTimeout(() => setDraftBytes(markdownBytes(markdown)), 300);
    return () => clearTimeout(timer);
  }, [markdown]);
  const [baseRevisionId, setBaseRevisionId] = useState(currentRevisionId);
  const [restored, setRestored] = useState<"current" | "stale" | null>(null);
  const [restoreChecked, setRestoreChecked] = useState(false);
  const [mode, setMode] = useState<Mode>("rendered");
  // A change made in the rendered editor. Counts as a modification at once, before its output arrives.
  const [touched, setTouched] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [editorFailed, setEditorFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // A new loader per attempt: the failed load must not be replayed from the cache.
  const RenderedEditor = useMemo(() => onDemand(importRenderedEditor), [loadAttempt]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GovernanceFailure | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  /** The title a deleted H1 left in the field, until somebody types there (`moveTitle`). */
  const carriedTitle = useRef<string | null>(null);
  /** The field stays while it has the caret, also when it is emptied above an H1, which then names the document. */
  const [titleFocused, setTitleFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<MarkdownEditor | null>(null);
  // The Markdown the rendered editor last showed or produced; if `markdown` differs, the editor is out of date.
  const syncedRef = useRef(initialMarkdown);
  // Typed into the editor and not yet delivered as Markdown (its output is debounced).
  const pendingRef = useRef(false);
  // `markdown` and `title` as last set, ahead of the render that shows them: the editor's output is
  // set from a timer and rendered a task later, and a Save handled in between runs the old closures.
  const latestRef = useRef<Content>({ markdown: initialMarkdown, title: initialTitle });
  const restoreTried = useRef(false);
  // The surface focus was last given to (null until the first focus), and whether a focus had to wait for its surface.
  const focusedMode = useRef<Mode | null>(null);
  const returningCaret = useRef<number | null>(null);
  const focusWaited = useRef(false);
  const leaving = useRef(false);
  const arrivalGuard = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(arrivalGuard.current), []);

  // A failed editor leaves the Markdown source, which always works.
  const showing: Mode = editorFailed ? "source" : mode;
  const resolved = resolveAuthoredTitle({ metadataTitle, markdown, typedTitle: title });
  // Whether Details is open is the layout's, shared with the reader (`knowledge-layout.tsx`).
  const details = useContext(InspectorContext);
  // The reader's outline of the text being written: the rail beside it or the disclosure above it. The
  // server's opens the page; the Markdown stack that follows edits comes on demand, as the editor does.
  const [outline, setOutline] = useState(initialOutline);
  useEffect(() => {
    if (markdown === initialMarkdown) { setOutline(initialOutline); return; }
    // The source view changes `markdown` per keystroke and a long document takes a visible while to
    // parse, so a burst of typing is parsed once, after it.
    let current = true;
    const timer = window.setTimeout(() => {
      void import("@/shared/markdown/outline").then(({ extractOutline }) => { if (current) setOutline(extractOutline(markdown)); });
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [markdown, initialMarkdown, initialOutline]);
  const dirty = title !== initialTitle || markdown !== initialMarkdown || touched;
  // Fields wait for the restore check too: enabling them the instant
  // hydration commits, before sessionStorage has been read, lets a keystroke
  // land in the gap and then be overwritten by a draft arriving a tick later.
  const interactive = hydrated && restoreChecked && !busy && !blocked;
  // Rendered editing also waits for its editor: a title field that is editable
  // before Save can act would let ⌘Enter do nothing.
  const ready = interactive && (showing === "source" || editorReady);
  // The Markdown text takes typing once the editor has loaded, or failed and left the source in charge (spec §11.5).
  const sourceReady = editorReady || editorFailed;
  const imagesEnabled = ready && sourceReady && confirmed && access.actions.canWrite && access.workspace.lifecycleState !== "ARCHIVED" && !confirmingDiscard;
  const images = useImageUpload({
    workspaceId,
    documentId: draftKey.kind === "edit" ? draftKey.documentId : undefined,
    parentId: draftKey.kind === "new" ? parentId : undefined,
    enabled: imagesEnabled,
    source: showing === "source",
    editor: editorRef,
    textarea: textareaRef,
    onSourceChange: applyMarkdown,
  });
  const library = useImageLibrary({
    workspaceId,
    documentId: draftKey.kind === "edit" ? draftKey.documentId : undefined,
    parentId: draftKey.kind === "new" ? parentId : undefined,
    disabled: !imagesEnabled || images.uploading,
    prepareInsertion: images.prepareInsertion,
  });
  const { uploadFlight } = images;
  const mountEditor = hydrated && restoreChecked && !editorFailed;
  const initial = { title: initialTitle, markdown: initialMarkdown };

  // Once, after hydration: the server has no sessionStorage, and anything set
  // before hydration commits is overwritten by the server's values.
  useEffect(() => {
    if (!hydrated || restoreTried.current) return;
    restoreTried.current = true;
    const remote = durableDraft
      ? new PersistentDraft(`/api/workspaces/${access.workspace.id}/personal`, draftKey.kind === "new" ? "draft:new" : `draft:${draftKey.documentId}`, setDraftStatus)
      : null;
    persistent.current = remote;
    let live = true;
    const restore = async () => {
      const draft = remote ? await remote.load() : readDraft(browserDraftStorage(), draftKey);
      if (!live) return;
      if (draft) {
        setContent({ markdown: draft.markdown, title: draft.title });
        setBaseRevisionId(draft.baseRevisionId);
        setRestored(draft.baseRevisionId === currentRevisionId ? "current" : "stale");
      }
      setRestoreChecked(true);
    };
    void restore();
    return () => { live = false; restoreTried.current = false; remote?.dispose(); };
  }, [hydrated, currentRevisionId, access.workspace.id]);

  // Warn until the draft reaches durable account storage.
  useEffect(() => {
    if (!dirty || (persistent.current && draftStatus === "saved")) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      // A revert inside the output debounce emits nothing, so `dirty` may
      // still hold a stale `touched`: compare the flushed content before
      // prompting (spec §11.2, #65).
      if (matchesInitial(flushRef.current(), { title: initialTitle, markdown: initialMarkdown })) return;
      // `draftStatus` is as of the last render; the draft itself knows whether it is in the account by now.
      if (persistent.current && !persistent.current.unsaved) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, draftStatus, initialTitle, initialMarkdown]);

  // Sign out asks whatever page is open to save first (`document-flush`): here, the draft. A named document is not this one.
  useEffect(() => {
    const flushForAction = (event: Event) => {
      const request = (event as CustomEvent<DocumentFlushRequest>).detail;
      const draft = persistent.current;
      if (request.documentId !== undefined || leaving.current || (!draft && !uploadFlight.current)) return;
      const save = async () => {
        if (uploadFlight.current) await uploadFlight.current;
        flushRef.current();
        await draft?.flush();
        if (draft?.unsaved) throw new Error("The draft is not in the account.");
      };
      request.wait(save());
    };
    window.addEventListener(DOCUMENT_FLUSH_EVENT, flushForAction);
    return () => window.removeEventListener(DOCUMENT_FLUSH_EVENT, flushForAction);
  }, [uploadFlight]);

  // First focus: an empty title field when one is shown, else the start of the
  // text. Later: the surface a mode switch shows. Each waits until its surface can
  // take it (an editor still loading, a Markdown text not yet enabled). A focus
  // that had to wait is dropped if the person has meanwhile put the caret in a
  // field themselves: the editor arriving must not take it from them.
  useEffect(() => {
    if (!hydrated || !restoreChecked || focusedMode.current === showing) return;
    const rendered = showing === "rendered";
    if (rendered ? !editorReady : !sourceReady) {
      focusWaited.current = true;
      return;
    }
    const first = focusedMode.current === null;
    focusedMode.current = showing;
    const active = document.activeElement;
    const movedOn = focusWaited.current && active instanceof HTMLElement && (active.matches("input, textarea") || active.isContentEditable);
    focusWaited.current = false;
    if (movedOn) return;
    if (first && titleRef.current && !titleRef.current.value) {
      titleRef.current.focus();
      return;
    }
    if (rendered) {
      if (first) editorRef.current?.focusStart();
      else editorRef.current?.focus();
      return;
    }
    const textarea = textareaRef.current;
    if (textarea && !editorFailed) {
      const offset = first ? 0 : editorRef.current?.sourceOffset(textarea.value) ?? 0;
      textarea.setSelectionRange(offset, offset);
    }
    textarea?.focus();
  }, [hydrated, restoreChecked, showing, editorReady, sourceReady, editorFailed]);

  // The Markdown text grows with its content, so the page scrolls, not a box inside it.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (textarea && showing === "source") fitHeight(textarea);
  }, [markdown, showing]);

  // Rewrapping changes the height too — a narrower window, a web font that
  // arrives after first layout. The textarea hides its overflow, so without
  // this the lines past the old height are clipped until the next keystroke.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || showing !== "source") return;
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      fitHeight(textarea);
    });
    observer.observe(textarea);
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) fitHeight(textarea);
    });
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [showing]);

  // Anything that changed `markdown` from outside the rendered editor (a
  // discarded draft landing while the editor was still loading, or an edit made
  // in the source) reaches the editor here. Not while the person has
  // typed something the editor has not delivered yet. Markdown the editor makes
  // nothing of leaves the source in charge, as it does on opening (spec §11.5).
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !editorReady || showing !== "rendered" || pendingRef.current) return;
    try {
      if (markdown !== syncedRef.current) {
        editor.replaceMarkdown(markdown);
        syncedRef.current = markdown;
      }
      if (returningCaret.current !== null) {
        editor.restoreSourceCaret(markdown, returningCaret.current);
        returningCaret.current = null;
      }
    } catch {
      handleEditorFail();
    }
  }, [markdown, showing, editorReady]);

  function keep(nextTitle: string, nextMarkdown: string) {
    // Cancel and load-latest leave the fields editable while the page navigates; a keystroke there must not write back the draft they just cleared.
    if (leaving.current) return;
    if (persistent.current) {
      persistent.current.change(nextTitle === initialTitle && nextMarkdown === initialMarkdown ? null : { title: nextTitle, markdown: nextMarkdown, baseRevisionId });
    } else syncDraft(browserDraftStorage(), draftKey, { title: nextTitle, markdown: nextMarkdown, baseRevisionId }, initial);
  }

  function setContent(next: Content) {
    latestRef.current = next;
    setMarkdown(next.markdown);
    setTitle(next.title);
  }

  function applyMarkdown(next: string): Content {
    const current = latestRef.current;
    const moved = moveTitle(current, next, carriedTitle.current);
    carriedTitle.current = moved.carried;
    const content = { markdown: next, title: moved.title };
    setContent(content);
    keep(content.title, content.markdown);
    // Source edits never pass through `adopt`, and a revert inside the output
    // debounce emits no output at all: release `touched` here too when the
    // content is back at the initial one (spec §11.2, #65).
    if (matchesInitial(content, initial)) setTouched(false);
    return content;
  }

  function changeTitle(next: string) {
    carriedTitle.current = null;
    setContent({ ...latestRef.current, title: next });
    keep(next, latestRef.current.markdown);
  }

  // The rendered editor's output becomes `markdown`.
  function adopt(next: string): Content {
    syncedRef.current = next;
    pendingRef.current = false;
    if (next === initialMarkdown) setTouched(false);
    return next === latestRef.current.markdown ? latestRef.current : applyMarkdown(next);
  }

  // Brings `markdown` up to date with what was typed, now rather than after the debounce.
  function flush(): Content {
    const editor = editorRef.current;
    if (leaving.current || !editor || !pendingRef.current) return latestRef.current;
    return adopt(editor.getMarkdown());
  }

  // `openedWith` is what the editor shows. If `markdown` moved on while it was
  // loading, the effect above sees the difference and brings it up to date.
  function handleEditorReady(editor: MarkdownEditor, openedWith: string) {
    editorRef.current = editor;
    syncedRef.current = openedWith;
    setEditorReady(true);
  }

  function handleEditorFail() {
    editorRef.current = null;
    pendingRef.current = false;
    setEditorReady(false);
    setEditorFailed(true);
  }

  // Trying rendered editing again mounts a new loader, so a transient chunk failure gets a fresh
  // import (and a build failure a rebuild) instead of staying failed until a full reload.
  function retryRenderedEditor() {
    setEditorFailed(false);
    setLoadAttempt((attempt) => attempt + 1);
  }

  function handleUserEdit() {
    pendingRef.current = true;
    setTouched(true);
  }

  // The editor's output only means something while the rendered view is the one
  // being edited. After a mode switch everything typed was already delivered by
  // `flush`, and a debounce firing late would overwrite what is being typed in
  // the source. Once leaving has begun (Cancel, load the latest version) the
  // draft is already cleared, and a late emission would write it back.
  function handleEditorMarkdown(next: string) {
    if (leaving.current || showing !== "rendered") return;
    adopt(next);
  }

  /** For a document made another way from this page: what was kept here, in the browser and the account, is not offered again. */
  async function clearDrafts() {
    leaving.current = true;
    clearDraft(browserDraftStorage(), draftKey);
    await persistent.current?.clear();
  }

  function discardDraft() {
    void persistent.current?.clear();
    clearDraft(browserDraftStorage(), draftKey);
    pendingRef.current = false;
    setTouched(false);
    setContent({ markdown: initialMarkdown, title: initialTitle });
    setBaseRevisionId(currentRevisionId);
    setRestored(null);
  }

  function cancel() {
    // A revert inside the output debounce emits nothing, so `touched` may
    // still be set on an unchanged document: compare the flushed content
    // instead of trusting it (spec §11.2, #65).
    if (!matchesInitial(flush(), initial)) {
      setConfirmingDiscard(true);
      return;
    }
    leaveDiscarding();
  }

  // Cancel, once it is settled that there is nothing to keep (or that the reader said so).
  function leaveDiscarding() {
    pendingRef.current = false;
    void persistent.current?.clear();
    clearDraft(browserDraftStorage(), draftKey);
    leaving.current = true;
    leave(cancelHref);
  }

  // The router now and then drops a client navigation from `/edit` back to
  // its document after the response has arrived — measured on main as well,
  // with the old editor (composer verification record). Leaving is already
  // decided when this runs (saved, or discarded), so if this component is
  // still mounted after a grace period, finish with a full load instead of
  // leaving a stranded editor behind. Unmounting on arrival cancels it.
  function leave(href: string) {
    router.push(href);
    arrivalGuard.current = window.setTimeout(() => window.location.assign(href), ARRIVAL_GRACE_MS);
  }

  function loadLatest() {
    if (!conflictHref) return;
    void persistent.current?.clear();
    clearDraft(browserDraftStorage(), draftKey);
    leaving.current = true;
    window.location.assign(conflictHref);
  }

  async function save() {
    if (busy || images.uploading || !confirmed || !ready) return;
    // What was typed a moment ago has not reached `markdown` yet; save what is there.
    const snapshot = flush();
    const final = resolveAuthoredTitle({ metadataTitle, markdown: snapshot.markdown, typedTitle: snapshot.title });
    if (!final.title) return;
    setBusy(true);
    setError(null);
    try {
      const href = await onSubmit({ title: final.title, markdown: snapshot.markdown, expectedRevisionId: baseRevisionId });
      await persistent.current?.clear();
      clearDraft(browserDraftStorage(), draftKey);
      leaving.current = true;
      // Push only, then refresh on arrival: a refresh fired beside the push
      // discards it (keyboard-shortcuts spec §9, #49).
      refreshOnArrival(href);
      leave(href);
    } catch (failure) {
      setError(governanceFailure(failure));
      setBusy(false);
    }
    // No finally: on success the page is navigating away, and re-enabling
    // the fields would let a keystroke land between the PATCH and the
    // navigation, rewriting the draft against a base revision already
    // superseded by the save that just happened.
  }

  function toggleMode() {
    if (editorFailed || images.uploading) return;
    // Going to the source: what is in the editor becomes `markdown` first.
    // Coming back, the effect above brings the editor up to date.
    if (showing === "rendered") flush();
    else {
      const field = textareaRef.current;
      if (field) returningCaret.current = field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd;
    }
    setMode(showing === "rendered" ? "source" : "rendered");
  }

  // Typed text is kept as a draft even if the tab is hidden or closed within the
  // debounce. The editor may already be gone when this runs on unmount.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const persist = () => {
      try {
        flushRef.current();
      } catch {
        // The editor was destroyed first; its last delivered output was already kept.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onVisibility);
      persist();
    };
  }, []);

  const formKeys = useFormKeys({ dirty, busy: busy || images.uploading, onCancel: cancel, mode: { toggle: toggleMode } });

  // Esc on a document reverted inside the output debounce: the form keys read
  // a stale `touched` and stay silent. Flush-compare first; when the flushed
  // content matches the initial one, cancel directly (spec §11.2, #65).
  // Anything else keeps the form keys' answer.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (
      event.key === "Escape" &&
      !busy && !images.uploading &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229 &&
      matchesInitial(flush(), initial)
    ) {
      event.preventDefault();
      cancel();
      return;
    }
    formKeys(event);
  }

  // Plain Enter in a single-line title field would otherwise submit the form
  // natively; ⌘/Ctrl Enter still reaches useFormKeys's save handling above.
  function onTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" && event.key !== "ArrowDown") return;
    if (event.key === "Enter" ? event.metaKey || event.ctrlKey : event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (showing === "rendered") editorRef.current?.focusStart();
    else textareaRef.current?.focus();
  }
  const conflict = error?.code === "REVISION_CONFLICT";
  const untitled = !resolved.title;
  // Issue #72: the title follows the H1 (composer spec §4), so opening a
  // document whose stored title differs from its H1 already shows the new
  // name in the breadcrumb. Say so, or saving renames it without a word.
  const renamesOnSave =
    resolved.source === "H1" && !untitled && resolved.title !== initialTitle;

  return (
    <DocumentPane contentRef={paneRef} outline={outline.length ? <OutlineRail entries={outline} activeSlug={null} /> : null} inspector={inspector} inspectorOpen={Boolean(inspector) && details?.open === true}>
      <form
        onBlur={() => {
          // Leaving a field flushes pending rendered output, so a revert
          // inside the debounce compares clean before Esc, Cancel, or unload
          // reads `touched` (spec §11.2, #65). Without pending edits this
          // returns the current content untouched: an unedited document is
          // never rewritten in normalized form.
          flush();
        }}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); void save(); }}
      >
        {/* The reader's page, line for line (`document-header.tsx`): the path line, then the title and one
            muted line under it, then the article. What the composer has to say takes the reader's
            "Updated" line, so nothing moves between reading and editing. */}
        <div data-pinned={scrolled || undefined} className="kh-fade-below sticky top-0 z-10 bg-kh-bg">
          <div className="kh-reading-column flex min-h-12 min-w-0 items-center justify-between gap-3 py-2 max-sm:flex-col max-sm:items-stretch max-sm:gap-1">
            <DocumentBreadcrumb segments={[...location, { label: resolved.title || untitledLabel }]} />
            <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
              {/* A disabled button shows no tooltip; the failed-editor notice below says why instead. */}
              <Tooltip label="Show Markdown source" shortcut="Meta+/ Control+/">
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={showing === "source"}
                  aria-keyshortcuts="Meta+/ Control+/"
                  className="aria-pressed:bg-kh-bg-selected aria-pressed:text-kh-text"
                  disabled={!hydrated || editorFailed || images.uploading}
                  onClick={toggleMode}
                >
                  <FileCode2 className="h-4 w-4 sm:hidden" aria-hidden="true" />
                  <span className="max-sm:sr-only">Markdown</span>
                </Button>
              </Tooltip>
              <Tooltip label="Cancel" keys="Esc">
                <Button type="button" variant="secondary" disabled={busy || blocked || images.uploading} onClick={cancel}>
                  Cancel
                </Button>
              </Tooltip>
              <Tooltip label={submitLabel} shortcut="Meta+Enter Control+Enter">
                <Button
                  type="submit"
                  aria-describedby={untitled ? "composer-untitled-hint" : undefined}
                  aria-label={busy ? busyLabel : submitLabel}
                  disabled={!ready || !confirmed || untitled || images.uploading}
                >
                  {busy ? busyLabel : draftKey.kind === "new" ? (
                    <><span className="sm:hidden">Create</span><span className="max-sm:hidden">{submitLabel}</span></>
                  ) : submitLabel}
                </Button>
              </Tooltip>
              {/* The reader's Details, in the reader's place. No ⌘I here: in the editor it is italic. */}
              {inspector && details ? (
                <Tooltip label="Details">
                  <Button type="button" variant="ghost" icon aria-label="Details" aria-expanded={details.open} onClick={() => details.setOpen(!details.open)}>
                    <PanelRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Tooltip>
              ) : null}
              <DocumentActionsMenu>{images.menuItem}{library.menuItem}</DocumentActionsMenu>
            </div>
          </div>
        </div>
        <header className="kh-reading-column pb-3">
          {resolved.source === "TYPED" || (resolved.source === "H1" && titleFocused) ? (
            <input
              ref={titleRef}
              {...titleEvents}
              name="title"
              aria-label="Title"
              spellCheck={false}
              placeholder="Title"
              value={title}
              maxLength={512}
              disabled={!ready}
              onChange={(event) => changeTitle((event.nativeEvent as InputEvent).isComposing ? event.target.value : readTitleField(event.target))}
              onKeyDown={onTitleKeyDown}
              onFocus={() => setTitleFocused(true)}
              onBlur={() => setTitleFocused(false)}
              className="mt-2 block w-full border-0 bg-transparent p-0 text-page-title sm:text-document-title font-bold tracking-tight text-kh-text outline-none placeholder:text-kh-text-muted"
            />
          ) : null}
          {/* The reader's rule: a title above the content unless the content opens with its own heading.
              TYPED has the title field above; METADATA has neither. */}
          {showing === "rendered" && resolved.source === "METADATA" && !markdownOpensWithHeading(markdown) ? (
            <h1 className="mt-2 truncate text-page-title sm:text-document-title font-bold tracking-tight text-kh-text" title={resolved.title}>{resolved.title}</h1>
          ) : null}
          {/* Always one line tall, as the reader's is, even with nothing to say. */}
          <div className="mt-1.5 flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-kh-text-muted">
            <ComposerDraftMeta untitled={untitled} metadataTitle={resolved.source === "METADATA"}
              renameTarget={renamesOnSave ? resolved.title : null} durableDraft={durableDraft}
              draftStatus={draftStatus} onRetry={() => void persistent.current?.retry()} />
            <DraftSizeHint bytes={draftBytes} />
            {(draftStatus === "too-large" || draftStatus === "too-large-unstored" || draftBytes > MAX_MARKDOWN_BYTES) && (
              <><Button type="button" variant="link" onClick={async () => {
                const output = await buildRecoveryMarkdown({ title: resolved.title || title, markdown, metadata: metadataTitle === undefined ? {} : { title: metadataTitle } });
                downloadMarkdown(output.title, output.markdown, { recovery: output.recovery });
              }}>Download draft</Button>{resolved.title ? <span>Keep the .kh-recovery.md filename ending when uploading this draft.</span> : null}</>
            )}
          </div>
        </header>
        <OutlineDisclosure entries={outline} activeSlug={null} />
        <div className="kh-reading-column py-6 [--kh-pinned:5.5rem] sm:[--kh-pinned:3rem]" {...images.events}>
          {images.feedback}
          {/* The live region stays mounted while empty: a region created together with its text is
              often not announced. Empty it is `sr-only` — still in the accessibility tree, but with
              no footprint. The restore effect fills it a commit after hydration, so the announcement fires. */}
          <p role="status" className={restored ? "mb-4 flex flex-wrap items-center gap-2 rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-2 text-body text-kh-text" : "sr-only"}>
            {restored ? (
              <>
                {restored === "stale" ? "The document changed while you were away. Your unsaved changes were restored." : "Your unsaved changes were restored."}
                <Button type="button" variant="link" disabled={images.uploading} onClick={discardDraft}>Discard draft</Button>
              </>
            ) : null}
          </p>
          {editorFailed ? (
            <p role="status" className="mb-4 rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-2 text-body text-kh-text">
              Rendered editing is unavailable for this document. Your text is available in Markdown mode.
              <Button type="button" variant="link" className="ml-2" disabled={images.uploading} onClick={retryRenderedEditor}>Retry rendered editing</Button>
            </p>
          ) : null}
          {conflict ? (
            <div role="alert" className="mb-4 rounded-md border border-kh-warning-border bg-kh-warning-bg px-3 py-2 text-body text-kh-text">
              Someone updated this document. Your changes are still here.
              <Button type="button" variant="link" className="ml-2" disabled={images.uploading} onClick={loadLatest}>Load latest version (discard your changes)</Button>
            </div>
          ) : (
            <div className="mb-4 empty:hidden"><GovernanceError error={error} /></div>
          )}
          {/* Until the editor is ready the server's rendering stands in for it, so nothing flashes.
              It is what the composer opened with: restored text waits for the editor behind a
              skeleton rather than wearing the old revision as its face. */}
          {showing === "rendered" && !editorReady ? (
            markdown === initial.markdown ? (
              standIn
            ) : (
              <div aria-hidden="true" className="animate-pulse space-y-3 py-2">
                <div className="h-4 w-3/4 rounded-md bg-kh-bg-hover" />
                <div className="h-4 w-full rounded-md bg-kh-bg-hover" />
                <div className="h-4 w-2/3 rounded-md bg-kh-bg-hover" />
              </div>
            )
          ) : null}
          {mountEditor ? (
            <div hidden={showing !== "rendered" || !editorReady}>
              <RenderedEditor
                workspaceId={workspaceId}
                documentId={draftKey.kind === "edit" ? draftKey.documentId : undefined}
                writtenTitle={resolved.title}
                markdown={markdown}
                editable={interactive}
                onReady={handleEditorReady}
                onFail={handleEditorFail}
                onUserEdit={handleUserEdit}
                onNotice={(message) => showToast({ message, tone: "danger" })}
                onImageRejected={images.onImageRejected}
                onReplaceImage={images.replace}
                onInsertImage={images.choose}
                onMarkdown={handleEditorMarkdown}
                renderCode={renderCode}
                renderCorner={renderCorner}
                colourCode={colourCode}
              />
            </div>
          ) : null}
          {/* No display utility here: it would override [hidden]. */}
          <textarea
            ref={textareaRef}
            aria-label="Markdown"
            placeholder="Write in Markdown. Start with # to name the document."
            value={markdown}
            disabled={!interactive || !sourceReady}
            hidden={showing !== "source"}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(event) => applyMarkdown(event.target.value)}
            onPaste={pasteImageAddress}
            className={MARKDOWN_SOURCE_FIELD}
          />
        </div>
      </form>
      {/* Outside the form: a portal's events bubble to the component that rendered it, and the form's keys are not the dialog's. */}
      {library.dialog}
      <ConfirmDialog
        open={confirmingDiscard}
        onOpenChange={setConfirmingDiscard}
        title="Discard changes?"
        description="What you have typed here has not been saved, and will be lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={leaveDiscarding}
      />
      {footer ? <div className="kh-reading-column pb-6">{footer({ busy: busy || images.uploading, clearDrafts })}</div> : null}
    </DocumentPane>
  );
}
