"use client";
import { useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui-components/react/popover";
import { Bookmark, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { navigateListRows } from "@/lib/list-row-navigation";
import { savedSearchHref, type SavedSearch, type SavedSearchFilters } from "@/lib/saved-searches";
type State = { version: number; searches: SavedSearch[] };
const LIMIT = 20;

/** The reader's own saved searches, behind a button in the page header: most visits to the page use none. */
export function SavedSearches({ workspaceId }: { workspaceId: string }) {
  return <SavedSearchMenu key={workspaceId} workspaceId={workspaceId} />;
}

function SavedSearchMenu({ workspaceId }: { workspaceId: string }) {
  const params = useSearchParams();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusAfterSave = useRef<number | null>(null);
  const renameTrigger = useRef<HTMLElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const endpoint = `/api/workspaces/${encodeURIComponent(workspaceId)}/saved-searches`;
  useEffect(() => {
    if (!open || state) return;
    const controller = new AbortController();
    setError("");
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const loaded = await response.json();
      if (!controller.signal.aborted) setState(loaded);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Unable to load saved searches.");
    });
    return () => controller.abort();
  }, [endpoint, open, state, attempt]);

  useEffect(() => {
    if (!editing) return;
    field.current?.focus();
    field.current?.select();
  }, [editing]);

  // A submit disables the focused field and a deletion removes its own
  // button. Return to the updated link, or its neighbour in the same slot.
  useEffect(() => {
    const index = focusAfterSave.current;
    if (index === null || busy) return;
    focusAfterSave.current = null;
    if (!open) return;
    const links = list.current?.querySelectorAll("a");
    const next = links?.length ? links[Math.min(index, links.length - 1)] : field.current;
    next?.focus();
  }, [busy, state, open]);

  function cancelRename() {
    setEditing(null);
    setName("");
    setError("");
    renameTrigger.current?.focus();
  }

  function put(version: number, searches: SavedSearch[]) {
    return fetch(endpoint, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version, searches }),
    });
  }

  async function update(searches: SavedSearch[], message: string, index: number) {
    if (!state || busy) return;
    setBusy(true); setError("");
    try {
      const response = await put(state.version, searches);
      if (response.status === 409) {
        const latest = await fetch(endpoint, { cache: "no-store" });
        if (!latest.ok) throw new Error("Saved searches changed. Reload before trying again.");
        const fresh: State = await latest.json();
        setState(fresh);
        // A removed search can no longer be renamed. Never report a no-op as a successful rename.
        if (editing && !fresh.searches.some(search => search.id === editing)) {
          setEditing(null);
          setName("");
          throw new Error("This saved search was deleted in another session. Latest searches loaded.");
        }
        throw new Error("Saved searches changed in another session. Latest searches loaded. Review and try again.");
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to save searches.");
      focusAfterSave.current = index;
      setState(body);
      setName("");
      setEditing(null);
      const previous = state.searches;
      toast({
        message,
        undo: searches.length < previous.length ? {
          // The server checks this exact version. Never replay a snapshot over a newer edit.
          run: async () => {
            setBusy(true);
            try {
              const restored = await put(body.version, previous);
              if (!restored.ok) {
                if (restored.status === 409) {
                  setEditing(null);
                  setState(null);
                }
                throw new Error("Unable to restore saved search.");
              }
              setState(await restored.json());
              return "Saved search restored.";
            } finally {
              setBusy(false);
            }
          },
          failureMessage: "Could not restore the search. Check Saved searches for the latest list.",
        } : undefined,
      });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save searches."); }
    finally { setBusy(false); }
  }
  function save() {
    if (!state) return;
    if (!name.trim() || name.length > 80) { setError("Enter a name of up to 80 characters."); return; }
    if (editing) {
      const index = state.searches.findIndex(s => s.id === editing);
      if (index >= 0) void update(state.searches.map(s => s.id === editing ? { ...s, name: name.trim() } : s), "Saved search renamed.", index);
      return;
    }
    const filters: SavedSearchFilters = { q: params.get("q") ?? "", scope: "workspace", source: params.get("source") ?? "", path: params.get("path") ?? "", from: params.get("from") ?? "", to: params.get("to") ?? "", offset: params.get("offset") ?? "0", sort: params.get("sort") ?? "relevance", archived: params.get("archived") === "1" };
    void update([...state.searches, { id: crypto.randomUUID(), name: name.trim(), filters }], "Search saved.", state.searches.length);
  }
  // A rename left half done does not wait behind a closed popover: the next name typed would rename that search.
  function show(next: boolean) {
    setOpen(next);
    if (next) return;
    if (editing) { setEditing(null); setName(""); }
    if (state) setError("");
  }
  const full = !editing && (state?.searches.length ?? 0) >= LIMIT;
  return <Popover.Root open={open} onOpenChange={show}>
    <Popover.Trigger className={buttonClasses({ variant: "quiet", className: "pane-compact:px-2" })}><Bookmark className="hidden pane-sm:block" size={14} aria-hidden="true" />Saved searches</Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
        <Popover.Popup className="flex max-h-[var(--available-height)] w-80 max-w-[calc(100vw-2rem)] flex-col overflow-y-auto overscroll-contain rounded-lg border border-kh-border bg-kh-bg p-3 shadow-popover outline-none transition-[opacity,transform] duration-120 ease-out data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0">
          <Popover.Title className="text-body-sm font-medium text-kh-text-secondary">Saved searches</Popover.Title>
          {!state && !error && <p role="status" className="mt-2 text-body-sm text-kh-text-muted">Loading saved searches…</p>}
          {state?.searches.length === 0 && <p className="mt-1 text-body-sm text-kh-text-muted">Save a query and its filters to reopen it here.</p>}
          {state && state.searches.length > 0 && <ul ref={list} onKeyDown={navigateListRows} className="-mx-2 mt-1 max-h-64 min-h-10 overflow-y-auto overscroll-contain">
            {state.searches.map((search, index) => <li key={search.id} className={`flex min-h-8 items-center gap-1 rounded-md px-2 ${editing === search.id ? "bg-kh-bg-selected" : "hover:bg-kh-bg-hover focus-within:bg-kh-bg-hover"}`}>
            <Link data-list-row href={savedSearchHref(workspaceId, search.filters)} onClick={() => show(false)} title={search.name} className="kh-control kh-focus-ring min-h-6 min-w-0 flex-1 content-center truncate rounded-md text-body text-kh-text">{search.name}</Link>
            <Tooltip label="Rename"><Button variant="ghost" size="sm" icon disabled={busy} aria-label={`Rename ${search.name}`} onClick={event => {
              renameTrigger.current = event.currentTarget;
              setEditing(search.id);
              setName(search.name);
              setError("");
            }}><Pencil size={14} aria-hidden="true" /></Button></Tooltip>
            <Tooltip label="Delete"><Button variant="ghost" size="sm" icon disabled={busy} aria-label={`Delete ${search.name}`} onClick={() => void update(state.searches.filter(s => s.id !== search.id), "Saved search deleted.", index)}><Trash2 size={14} aria-hidden="true" /></Button></Tooltip>
          </li>)}</ul>}
          {state && <form className="mt-3 space-y-2 border-t border-kh-border pt-3" onSubmit={event => { event.preventDefault(); save(); }}>
            <Input ref={field} aria-label="Saved search name" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Name this search" autoComplete="off" disabled={busy || full} className="w-full" />
            {full && <p className="text-caption text-kh-text-muted">You have {LIMIT} saved searches, the most there can be. Delete one to save another.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {editing && <Button type="button" variant="ghost" disabled={busy} onClick={cancelRename}>Cancel</Button>}
              <Button type="submit" variant="secondary" disabled={busy || full}>{editing ? "Rename search" : "Save current search"}</Button>
            </div>
          </form>}
          {error && <div className="mt-2 flex items-center justify-between gap-2">
            <p role="alert" className="text-body-sm text-kh-danger">{error}</p>
            {!state && <Button variant="secondary" onClick={() => setAttempt(n => n + 1)}>Retry</Button>}
          </div>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
