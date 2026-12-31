"use client";

import { TooltipGroup } from "@/components/ui/tooltip";
import { expandChoices, type ChoiceCatalog } from "@/lib/context-choices";
import type { ContextChoice } from "@/modules/knowledge/ports/tree-repository";
import { DocumentRowLink } from "./document-row-link";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type SetStateAction } from "react";
import { FileText, Search } from "lucide-react";
import { ROW_PEEK_SHORTCUT, sidePeekAction } from "@/components/actions/action-registry";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { documentPath } from "@/lib/hub-paths";
import { navigateListRows } from "@/lib/list-row-navigation";
import { isCompositionKey } from "@/lib/shortcut-keys";
import { Illustration } from "./illustration";
import { handleRowPreviewKey, RowPreviewButton } from "./row-preview-button";
import { WorkspaceContentActions } from "./workspace-content-actions";

function count(value: number, noun: string) {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

type ContextBundle = { markdown: string; bytes: number; documentCount: number; threadCount: number; commentCount: number; linkCount: number };
const locationOf = (doc: ContextChoice) => [doc.sourceName, doc.sourcePath].filter(Boolean).join(" · ");

// A selection normally changes just one row. At the limit the remaining
// checkboxes also need to update, so pass the actual disabled state per row.
const DocumentChoiceRow = memo(function DocumentChoiceRow({ workspaceId, doc, checked, disabled, onToggle }: {
  workspaceId: string;
  doc: ContextChoice;
  checked: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const location = locationOf(doc);
  return <li data-peek-row
    onKeyDown={event => handleRowPreviewKey(event, doc)}
    className={`group flex items-center gap-2 rounded-md px-2 py-1 ${checked ? "bg-kh-bg-selected" : "hover:bg-kh-bg-hover focus-within:bg-kh-bg-hover"}`}>
    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-body">
      <input type="checkbox" aria-keyshortcuts={ROW_PEEK_SHORTCUT} aria-label={`Select ${doc.title} · ${location}`} checked={checked}
        disabled={disabled} onChange={() => onToggle(doc.documentId)} />
      <span className="min-w-0">
        <span title={doc.title} className={`block truncate ${checked ? "font-medium text-kh-selected-text" : "text-kh-text"}`}>{doc.title}</span>
        <span title={location} className="block truncate text-caption text-kh-text-muted">{location}</span>
      </span>
    </label>
    <RowPreviewButton withShortcut actions={[sidePeekAction(doc)]} label={doc.title} className="kh-row-action hidden lg:flex" />
    <DocumentRowLink data-list-row aria-keyshortcuts={ROW_PEEK_SHORTCUT} aria-label={`Read ${doc.title} · ${location}`}
      className="kh-control kh-focus-ring inline-flex min-h-6 min-w-10 items-center justify-center rounded-md text-caption text-kh-link hover:underline"
      href={documentPath(workspaceId, doc.sourceId, doc.documentId)}>Read</DocumentRowLink>
  </li>;
});

type BuilderProps = {
  workspaceId: string;
  initialDocumentIds?: string[];
  nearby?: { selected: number; total: number };
};

export function AgentContextPicker({ catalog, ...props }: BuilderProps & { catalog: ChoiceCatalog }) {
  const documents = useMemo(() => expandChoices(catalog), [catalog]);
  return <AgentContextBuilder {...props} documents={documents} />;
}

export function AgentContextBuilder({ workspaceId, documents, initialDocumentIds = [], nearby }: BuilderProps & { documents: ContextChoice[] }) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const accessConfirmed = confirmed && access.workspace.id === workspaceId;
  const canAddDocuments = accessConfirmed && (access.actions.canImport || access.actions.canWrite);
  const readOnlyGuidance = access.workspace.lifecycleState === "ARCHIVED"
    ? "This workspace is archived. Ask a workspace owner to restore it before adding documents. Saved documents can still be used to prepare context."
    : "Ask a member with edit access to add documents. You can then select saved documents and prepare Markdown for your AI agent.";
  const byId = useMemo(() => new Map(documents.map(doc => [doc.documentId, doc])), [documents]);
  const [selected, setSelected] = useState(() => initialDocumentIds.filter(id => byId.has(id)));
  const [query, setQuery] = useState("");
  const [bundle, setBundle] = useState<ContextBundle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const selection = useRef<HTMLHeadingElement>(null);
  const prepare = useRef<HTMLButtonElement>(null);
  const preview = useRef<HTMLElement>(null);
  const toast = useToast();
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    // The preview follows a list of up to 100 documents. Reveal it on arrival
    // unless the reader already moved to another control while waiting.
    if (!bundle || (document.activeElement !== document.body && document.activeElement !== prepare.current)) return;
    preview.current?.querySelector("textarea")?.focus({ preventScroll: true });
    preview.current?.scrollIntoView?.({ block: "nearest" });
  }, [bundle]);

  const changeSelection = useCallback((ids: SetStateAction<string[]>) => {
    controller.current?.abort();
    setBusy(false);
    setBundle(null);
    setError(null);
    setSelected(ids);
  }, []);

  const toggle = useCallback((id: string) => {
    changeSelection(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  }, [changeSelection]);

  function viewSelection() {
    selection.current?.focus({ preventScroll: true });
    if (!filtering) selection.current?.scrollIntoView?.({ block: "start" });
  }

  function findDocuments() {
    field.current?.focus({ preventScroll: true });
    field.current?.scrollIntoView?.({ block: "start" });
  }

  async function generate() {
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setBundle(null);
    setError(null);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/agent-context`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentIds: selected }), signal: active.signal,
      });
      const data = await response.json();
      if (!active.signal.aborted) {
        if (response.ok) setBundle(data);
        else setError(data.error?.message ?? "Could not prepare context. Try again.");
      }
    } catch {
      if (!active.signal.aborted) setError("Could not prepare context. Try again.");
    } finally {
      if (controller.current === active) setBusy(false);
    }
  }

  async function copy() {
    if (!bundle) return;
    try {
      await navigator.clipboard.writeText(bundle.markdown);
      setError(null);
      toast({ message: "Context copied." });
    } catch {
      const text = preview.current?.querySelector("textarea");
      if (!text) return;
      text.focus();
      text.select();
      setError("Clipboard access is unavailable. The preview is selected, so you can copy it manually.");
    }
  }

  const normalized = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => normalized
    ? documents.filter(d => [d.title, d.sourceName, d.sourcePath].some(value => value?.toLocaleLowerCase().includes(normalized)))
    : documents, [normalized, documents]);
  const requested = useMemo(() => matches.slice(0, 100), [matches]);
  // Replacing 100 rows can take several frames. Let the field paint first.
  // Keep the list interactive if the same documents are still visible.
  const visible = useDeferredValue(requested);
  const filtering = visible.length !== requested.length || visible.some((doc, index) => doc !== requested[index]);
  const list = useRef<HTMLUListElement>(null);
  const enterResults = useRef(false);
  useEffect(() => {
    if (filtering) return;
    // The empty state can push the selection below the phone viewport.
    // Scroll once the list settles, unless the reader has moved on.
    const heading = selection.current;
    if (heading && document.activeElement === heading) heading.scrollIntoView?.({ block: "start" });
    if (!enterResults.current) return;
    enterResults.current = false;
    if (document.activeElement === field.current) {
      list.current?.querySelector<HTMLInputElement>("input[type=checkbox]:enabled")?.focus();
    }
  }, [filtering]);

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.target === field.current && !event.defaultPrevented && !isCompositionKey(event.nativeEvent)
      && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === "Escape" && query) {
        event.preventDefault();
        enterResults.current = false;
        setQuery("");
        return;
      }
      if (event.key === "ArrowDown" && filtering) {
        event.preventDefault();
        enterResults.current = true;
        return;
      }
    }
    navigateListRows(event, field.current);
  }

  if (!documents.length) return (
    <EmptyState icon={FileText} illustration={<Illustration kind="context" />}
      title={canAddDocuments ? "Add documents to prepare AI context" : "No documents available for AI context"}
      description={!accessConfirmed ? "Checking workspace access…" : canAddDocuments ? "Turn selected documents into Markdown for your AI agent." : readOnlyGuidance}
      action={canAddDocuments ? <WorkspaceContentActions workspaceId={workspaceId} /> : undefined} />
  );

  return <div className="space-y-4">
    <p className="text-body text-kh-text-secondary">Select documents to include their saved content and all visible discussions, both open and resolved. Review the Markdown before copying to your agent.</p>
    {nearby && nearby.selected > 1 ? <p className="text-body-sm text-kh-text-secondary">{nearby.total > nearby.selected ? `Started with ${nearby.selected} of ${nearby.total} nearby documents.` : `Started with ${nearby.selected} nearby documents.`}</p> : null}
    <div className="grid grid-cols-1 items-start gap-6 pane-md:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-label="Available documents" className="min-w-0 space-y-3" onKeyDown={navigate}>
        <Label htmlFor="context-search">Find documents
          <Input ref={field} id="context-search" type="search" value={query} onChange={e => { enterResults.current = false; setQuery(e.target.value); }}
            placeholder="Title, source or path" className="mt-1 scroll-mt-10" />
        </Label>
        <div className="flex min-h-10 items-center justify-between gap-2 pane-md:min-h-6">
          <p role="status" className="text-caption text-kh-text-muted">
            {count(matches.length, "matching document")}{matches.length > 100 ? " · showing the first 100. Narrow your search." : ""}
          </p>
          <Button variant="quiet" size="sm" disabled={!selected.length} onClick={viewSelection}
            className="pane-md:[&:not(:focus)]:sr-only">View selected ({selected.length})</Button>
          <span className="hidden shrink-0 items-center gap-1.5 text-caption text-kh-text-muted pane-lg:flex">
            <Kbd>↑ ↓</Kbd> Move <Kbd>Space</Kbd> Select
          </span>
        </div>
        <TooltipGroup>
          <ul ref={list} aria-label="Documents for Agent" aria-busy={filtering || undefined} inert={filtering} className="max-h-[28rem] space-y-0.5 overflow-y-auto pane-md:max-h-[clamp(16rem,calc(100dvh-21rem),42rem)] pane-md:overscroll-contain">
            {visible.map(doc => {
              const checked = selected.includes(doc.documentId);
              return (
                <DocumentChoiceRow key={doc.documentId} workspaceId={workspaceId} doc={doc} checked={checked}
                  disabled={busy || (!checked && selected.length >= 20)} onToggle={toggle} />
              );
            })}
          </ul>
        </TooltipGroup>
        {!matches.length && !filtering ? <EmptyState icon={Search} title="No matching documents."
          description="Try another title, source or path. Clearing this search keeps your selected documents."
          action={<Button variant="secondary" onClick={() => { setQuery(""); findDocuments(); }}>Clear search</Button>} /> : null}
      </section>
      <aside aria-label="Selected documents" className="min-w-0 space-y-3 border-t border-kh-border pt-3 pane-md:sticky pane-md:top-4 pane-md:border-t-0 pane-md:border-l pane-md:pl-4 pane-md:pt-0">
        <h2 ref={selection} tabIndex={-1} className="kh-focus-ring scroll-mt-4 rounded-md text-body font-medium">Selected documents <span className="text-kh-text-muted">{selected.length} / 20</span></h2>
        {!selected.length ? <p className="text-caption text-kh-text-muted">Select documents from the list.</p> : (
          <ul className="max-h-[20rem] divide-y divide-kh-border overflow-y-auto" onKeyDown={navigateListRows}>
            {selected.map(id => {
              const doc = byId.get(id);
              const title = doc?.title ?? "Unavailable document";
              const location = doc ? locationOf(doc) : "";
              return <li key={id} className="flex items-start gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm" title={title}>{title}</p>
                  <p className="truncate text-caption text-kh-text-muted" title={location}>{location}</p>
                  {(!doc || !visible.includes(doc)) ? <span className="text-micro text-kh-text-muted">Outside current results</span> : null}
                </div>
                <Button data-list-row variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${title} from selection`}
                  onClick={event => {
                    const row = event.currentTarget.closest("li");
                    const next = row?.nextElementSibling ?? row?.previousElementSibling;
                    toggle(id);
                    if (next) next.querySelector("button")?.focus();
                    else viewSelection();
                  }}>Remove</Button>
              </li>;
            })}
          </ul>
        )}
        <p className="text-caption text-kh-text-muted">{selected.length === 20 ? "Remove a document to select another." : "Up to 20 documents · Maximum 256 KiB"}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button ref={prepare} variant={bundle ? "secondary" : "primary"} onClick={() => void generate()} disabled={busy || !selected.length}>{busy ? "Preparing…" : "Prepare context"}</Button>
          <Button variant="ghost" size="sm" disabled={busy || !selected.length} onClick={() => { changeSelection([]); findDocuments(); }}>Clear selection</Button>
        </div>
        {!bundle && error && <p role="alert" className="text-body text-kh-danger">{error}</p>}
      </aside>
    </div>
    {bundle && <section ref={preview} aria-label="Context preview" className="scroll-mb-6 space-y-2 border-t border-kh-border pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Label htmlFor="agent-context-preview">Markdown preview</Label>
        <p id="context-size" className="text-caption text-kh-text-muted">{count(bundle.documentCount, "document")} · {count(bundle.threadCount, "discussion")} · {count(bundle.commentCount, "comment")} · {count(bundle.linkCount, "link")} · {bundle.bytes.toLocaleString()} bytes</p>
      </div>
      <Textarea id="agent-context-preview" aria-describedby="context-size" className="block max-h-[55dvh] font-mono" value={bundle.markdown} readOnly rows={16} />
      {error && <p role="alert" className="text-body text-kh-danger">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button onClick={() => void copy()}>Copy for Agent</Button>
        <Button variant="ghost" onClick={findDocuments}>Back to documents</Button>
      </div>
    </section>}
  </div>;
}
