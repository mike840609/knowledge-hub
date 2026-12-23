"use client";
import { useEffect, useState } from "react";
import { Popover } from "@base-ui-components/react/popover";
import { Bookmark, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { savedSearchHref, type SavedSearch, type SavedSearchFilters } from "@/lib/saved-searches";
type State = { version: number; searches: SavedSearch[] };
const LIMIT = 20;

/** The reader's own saved searches, behind a button in the page header: most visits to the page use none. */
export function SavedSearches({ workspaceId }: { workspaceId: string }) {
  const params = useSearchParams();
  const [state, setState] = useState<State | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const endpoint = `/api/workspaces/${encodeURIComponent(workspaceId)}/saved-searches`;
  useEffect(() => {
    let active = true;
    setState(null); setError("");
    fetch(endpoint, { cache: "no-store" }).then(async r => {
      if (!r.ok) throw new Error("Unable to load saved searches.");
      const loaded = await r.json();
      if (active) setState(loaded);
    }).catch(() => { if(active) setError("Unable to load saved searches. Reload to try again."); });
    return () => { active = false; };
  }, [endpoint]);
  async function update(searches: SavedSearch[], message: string) {
    if (!state || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: state.version, searches }) });
      if (response.status === 409) {
        const latest = await fetch(endpoint, { cache: "no-store" });
        if (!latest.ok) throw new Error("Saved searches changed. Reload before trying again.");
        setState(await latest.json());
        throw new Error("Saved searches changed in another session. Latest searches loaded; review and try again.");
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to save searches.");
      setState(body); setName(""); setEditing(null); toast({ message });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save searches."); }
    finally { setBusy(false); }
  }
  function save() {
    if (!state) return;
    if (!name.trim() || name.length > 80) { setError("Enter a name of up to 80 characters."); return; }
    if(editing) { void update(state.searches.map(s => s.id === editing ? {...s, name: name.trim()} : s), "Saved search renamed."); return; }
    const filters: SavedSearchFilters = { q: params.get("q") ?? "", scope: params.get("scope") === "all" ? "all" : "workspace", source: params.get("scope") === "all" ? "" : params.get("source") ?? "", path: params.get("path") ?? "", from: params.get("from") ?? "", to: params.get("to") ?? "", offset: params.get("offset") ?? "0", sort: params.get("sort") ?? "relevance", archived: params.get("archived") === "1" };
    void update([...state.searches, { id: crypto.randomUUID(), name: name.trim(), filters }], "Search saved.");
  }
  // A rename left half done does not wait behind a closed popover: the next name typed would rename that search.
  function show(next: boolean) {
    setOpen(next);
    if (next || busy) return;
    if (editing) { setEditing(null); setName(""); }
    if (state) setError("");
  }
  const full = !editing && (state?.searches.length ?? 0) >= LIMIT;
  return <Popover.Root open={open} onOpenChange={show}>
    <Popover.Trigger className={buttonClasses({ variant: "quiet" })}><Bookmark size={14} aria-hidden="true" />Saved searches</Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
        <Popover.Popup className="w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-kh-border bg-kh-bg p-3 shadow-popover outline-none transition-[opacity,transform] duration-120 ease-out data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0">
          <Popover.Title className="text-body-sm font-medium text-kh-text-secondary">Saved searches</Popover.Title>
          {state?.searches.length === 0 && <p className="mt-1 text-body-sm text-kh-text-muted">Save a query and its filters to reopen it here.</p>}
          {state && state.searches.length > 0 && <ul className="-mx-2 mt-1 max-h-64 overflow-y-auto">{state.searches.map(search => <li key={search.id} className="flex min-h-8 items-center gap-1 rounded-md px-2 hover:bg-kh-bg-hover">
            <Link href={savedSearchHref(workspaceId, search.filters)} onClick={() => show(false)} title={search.name} className="kh-focus-ring min-w-0 flex-1 truncate rounded-md text-body text-kh-text">{search.name}</Link>
            <Tooltip label="Rename"><Button variant="ghost" size="sm" icon disabled={busy} aria-label={`Rename ${search.name}`} onClick={() => {setEditing(search.id); setName(search.name);}}><Pencil size={14} aria-hidden="true" /></Button></Tooltip>
            <Tooltip label="Delete"><Button variant="ghost" size="sm" icon disabled={busy} aria-label={`Delete ${search.name}`} onClick={() => void update(state.searches.filter(s => s.id !== search.id), "Saved search deleted.")}><Trash2 size={14} aria-hidden="true" /></Button></Tooltip>
          </li>)}</ul>}
          {state && <form className="mt-3 space-y-2 border-t border-kh-border pt-3" onSubmit={event => { event.preventDefault(); save(); }}>
            <Input aria-label="Saved search name" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Name this search" autoComplete="off" disabled={busy || full} className="w-full" />
            {full && <p className="text-caption text-kh-text-muted">You have {LIMIT} saved searches, the most there can be. Delete one to save another.</p>}
            <div className="flex justify-end gap-2">
              {editing && <Button variant="ghost" disabled={busy} onClick={() => {setEditing(null); setName("");}}>Cancel</Button>}
              <Button type="submit" variant="secondary" disabled={busy || full}>{editing ? "Rename search" : "Save current search"}</Button>
            </div>
          </form>}
          {error && <p role="alert" className="mt-2 text-body-sm text-kh-danger">{error}</p>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
