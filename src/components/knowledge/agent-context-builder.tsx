"use client";

import { documentPath } from "@/lib/hub-paths";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { Illustration } from "@/components/knowledge/illustration";
import { FileText, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkspaceContentActions } from "./workspace-content-actions";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { navigateListRows } from "@/lib/list-row-navigation";
import { Label } from "@/components/ui/label";

function count(value: number, noun: string) {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

export type ContextChoice = { documentId: string; sourceId: string; title: string; sourceName: string; sourcePath: string | null };
export function AgentContextBuilder({ workspaceId, documents, initialDocumentIds = [], nearby }: { workspaceId: string; documents: ContextChoice[]; initialDocumentIds?: string[]; nearby?: { selected: number; total: number } }) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const accessConfirmed = confirmed && access.workspace.id === workspaceId;
  const canAddDocuments = accessConfirmed && (access.actions.canImport || access.actions.canWrite);
  const readOnlyGuidance = access.workspace.lifecycleState === "ARCHIVED"
    ? "This workspace is archived. Ask a workspace owner to restore it before adding documents. Saved documents can still be used to prepare context."
    : "Ask a member with edit access to add documents. You can then select saved documents and prepare Markdown for your AI agent.";
  const [selected, setSelected] = useState<string[]>(() => initialDocumentIds.filter(id => documents.some(d => d.documentId === id)));
  const [query, setQuery] = useState("");
  const [bundle, setBundle] = useState<{ markdown: string; bytes: number; documentCount: number; threadCount: number; commentCount: number; linkCount: number } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const selection = useRef<HTMLHeadingElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const toast = useToast();
  useEffect(() => () => controller.current?.abort(), []);
  function clearSelection() {
    controller.current?.abort(); setBusy(false); setSelected([]); setBundle(null); setError(null);
  }
  function toggle(id: string) {
    controller.current?.abort(); setBusy(false); setBundle(null); setError(null);
    setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }
  async function generate() {
    controller.current?.abort(); const active = new AbortController(); controller.current = active;
    setBusy(true); setBundle(null); setError(null);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/agent-context`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentIds: selected }), signal: active.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Could not prepare context.");
      if (!active.signal.aborted) setBundle(data);
    } catch (e) { if (!active.signal.aborted) setError(e instanceof Error ? e.message : "Could not prepare context."); }
    finally { if (controller.current === active) setBusy(false); }
  }
  async function copy() {
    if (!bundle) return;
    try { await navigator.clipboard.writeText(bundle.markdown); setError(null); toast({ message: "Context copied." }); }
    catch { const field = preview.current?.querySelector("textarea"); field?.focus(); field?.select(); setError("Clipboard access is unavailable. The preview is selected; copy it manually."); }
  }
  const normalized = query.trim().toLocaleLowerCase();
  const matches = documents.filter(d => [d.title, d.sourceName, d.sourcePath].some(value => value?.toLocaleLowerCase().includes(normalized)));
  const visible = matches.slice(0, 100);
  if (!documents.length) return <EmptyState icon={FileText} illustration={<Illustration kind="context" />} title={canAddDocuments ? "Add documents to prepare AI context" : "No documents available for AI context"} description={!accessConfirmed ? "Checking workspace access…" : canAddDocuments ? "Turn selected documents into Markdown for your AI agent." : readOnlyGuidance} action={canAddDocuments ? <WorkspaceContentActions workspaceId={workspaceId} /> : undefined} />;
  return <div className="space-y-4">
    <p className="text-body text-kh-text-secondary">Select documents to include their saved content and all visible discussions, both open and resolved. Review the Markdown before copying to your agent.</p>
    {nearby && nearby.selected > 1 ? <p className="text-body-sm text-kh-text-secondary">{nearby.total > nearby.selected ? `Started with ${nearby.selected} of ${nearby.total} nearby documents.` : `Started with ${nearby.selected} nearby documents.`}</p> : null}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <section aria-label="Available documents" className="min-w-0 space-y-3">
    <Label htmlFor="context-search">Find documents<Input id="context-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Title, source or path" className="mt-1" /></Label>
    <div className="flex min-h-10 items-center justify-between gap-2 lg:min-h-0">
      <p role="status" className="text-caption text-kh-text-muted">
        <span className="hidden lg:inline">{selected.length} selected · </span>
        {count(matches.length, "matching document")}{matches.length > 100 ? " · showing the first 100; narrow your search" : ""}
      </p>
      <Button variant="quiet" className="lg:hidden" disabled={!selected.length} onClick={() => {
        selection.current?.focus({ preventScroll: true });
        selection.current?.scrollIntoView({ block: "start" });
      }}>View selected ({selected.length})</Button>
    </div>

    <ul aria-label="Documents for Agent" className="max-h-[28rem] space-y-0.5 overflow-y-auto lg:overscroll-contain" onKeyDown={navigateListRows}>
      {visible.map(d => <li key={d.documentId} className="flex items-center gap-3 rounded-md px-3 py-0.5 hover:bg-kh-bg-hover">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-body">
          <input type="checkbox" aria-label={`Select ${d.title} · ${d.sourceName}${d.sourcePath ? ` · ${d.sourcePath}` : ""}`} checked={selected.includes(d.documentId)} disabled={busy || (!selected.includes(d.documentId) && selected.length >= 20)} onChange={() => toggle(d.documentId)} />
          <span className="min-w-0"><span className="block truncate text-kh-text">{d.title}</span><span className="block truncate text-caption text-kh-text-muted">{[d.sourceName, d.sourcePath].filter(Boolean).join(" · ")}</span></span>
        </label>
        <Link data-list-row aria-label={`Read ${d.title} · ${d.sourceName}`} className="kh-control kh-focus-ring inline-flex min-h-6 min-w-10 items-center justify-center rounded-md text-caption text-kh-link hover:underline" href={documentPath(workspaceId, d.sourceId, d.documentId)}>Read</Link>
      </li>)}
    </ul>
    {!matches.length ? <EmptyState icon={Search} title="No matching documents." description="Try another title, source or path. Clearing this search keeps your selected documents." action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} /> : null}
    </section>
    <aside aria-label="Selected documents" className="min-w-0 space-y-3 border-t border-kh-border pt-3 lg:sticky lg:top-4 lg:border-t-0 lg:border-l lg:pl-4 lg:pt-0">
      <h2 ref={selection} tabIndex={-1} className="kh-focus-ring scroll-mt-4 rounded-md text-body font-medium">Selected documents <span className="text-kh-text-muted">{selected.length} / 20</span></h2>
      {!selected.length ? <p className="text-caption text-kh-text-muted">Select documents from the list.</p> : <ul className="max-h-[20rem] divide-y divide-kh-border overflow-y-auto">{selected.map(id => { const d = documents.find(d => d.documentId === id) ?? {title:"Unavailable document",sourceName:"",sourcePath:null}; return <li key={id} className="flex items-start gap-2 py-2"><div className="min-w-0 flex-1"><p className="truncate text-body-sm" title={d.title}>{d.title}</p><p className="truncate text-caption text-kh-text-muted" title={[d.sourceName,d.sourcePath].filter(Boolean).join(" · ")}>{[d.sourceName,d.sourcePath].filter(Boolean).join(" · ")}</p>{!visible.some(row => row.documentId === id) ? <span className="text-micro text-kh-text-muted">Outside current results</span> : null}</div><Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${d.title} from selection`} onClick={() => toggle(id)}>Remove</Button></li>; })}</ul>}
      <p className="text-caption text-kh-text-muted">Up to 20 documents · Maximum 256 KiB</p>
      <div className="flex flex-wrap items-center gap-2"><Button onClick={() => void generate()} disabled={busy || !selected.length}>{busy ? "Preparing…" : "Prepare context"}</Button><Button variant="ghost" size="sm" disabled={busy || !selected.length} onClick={clearSelection}>Clear selection</Button>{bundle ? <Button variant="secondary" onClick={() => void copy()}>Copy for Agent</Button> : null}</div>
    </aside>
    </div>
    {error ? <p role="alert" className="text-body text-kh-danger">{error}</p> : null}
    {bundle ? <section aria-label="Context preview" className="space-y-2"><p className="text-caption text-kh-text-muted">{count(bundle.documentCount, "document")} · {count(bundle.threadCount, "discussion")} · {count(bundle.commentCount, "comment")} · {count(bundle.linkCount, "link")} · {bundle.bytes.toLocaleString()} bytes</p><Label htmlFor="agent-context-preview">Markdown preview</Label><div ref={preview}><Textarea id="agent-context-preview" className="font-mono" value={bundle.markdown} readOnly rows={16} /></div></section> : null}
  </div>;
}
