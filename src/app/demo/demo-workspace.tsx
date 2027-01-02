"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ArrowUpRight, BookOpen, ChevronRight, FileText, Folder, LogOut, Menu, Network, Pencil, Plus } from "lucide-react";
import { GraphCanvas } from "@/components/knowledge/graph-canvas";
import { MarkdownBase } from "@/components/knowledge/markdown-base";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { remarkCallouts } from "@/shared/markdown/remark-callouts";
import { remarkHtmlSubset } from "@/shared/markdown/remark-html-subset";
import { connections } from "./connections";
import { DemoEditor } from "./demo-editor";
import { folders, MAX_DOCUMENTS, newWorkspace, restoreWorkspace, STORAGE_KEY, type Note, type Workspace } from "./workspace";

function leaveDemo() {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* Memory-only demo. */ }
  window.location.replace("/login");
}

// setItem replaces the snapshot atomically. A failed save must leave the last good copy intact.
function persist(workspace: Workspace) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    return true;
  } catch {
    return false;
  }
}

function searchSnippet(body: string, search: string) {
  if (!search) return null;
  const start = body.toLowerCase().indexOf(search);
  if (start < 0) return null;
  const end = start + search.length;
  return (
    <span aria-hidden="true" className="mt-1 line-clamp-2 break-words text-caption text-kh-text-muted">
      {start > 14 && "…"}{body.slice(Math.max(start - 14, 0), start)}
      <mark className="bg-kh-highlight text-kh-text">{body.slice(start, end)}</mark>
      {body.slice(end, end + 40)}{body.length > end + 40 && "…"}
    </span>
  );
}

export function DemoWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);

  useEffect(() => {
    const now = Date.now();
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      const restored = restoreWorkspace(raw, now);
      if (restored) {
        setWorkspace(restored);
        return;
      }
      if (raw !== null) sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      setMemoryOnly(true);
      setWorkspace(newWorkspace(now));
      return;
    }
    const initial = newWorkspace(now);
    setMemoryOnly(!persist(initial));
    setWorkspace(initial);
  }, []);

  const expiresAt = workspace?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    // Background tabs may pause timers. Check again on wake, including a history restore.
    const checkExpiry = () => {
      if (Date.now() >= expiresAt) leaveDemo();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      // A cached page may predate an explicit exit. Re-read this tab's current storage.
      if (event.persisted) window.location.reload();
      else checkExpiry();
    };
    const timer = window.setTimeout(leaveDemo, Math.max(0, expiresAt - Date.now()));
    document.addEventListener("visibilitychange", checkExpiry);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiry);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [expiresAt]);

  if (!workspace) return (
    <main className="kh-reading-column py-6">
      <Skeleton className="h-8 w-60" />
      <Skeleton className="mt-5 h-36" />
      <span role="status" className="sr-only">Opening demo…</span>
      <noscript>Enable JavaScript to try the demo.</noscript>
    </main>
  );

  return (
    <TooltipProvider>
      <Explorer workspace={workspace} memoryOnly={memoryOnly} onChange={(notes) => {
        if (Date.now() >= workspace.expiresAt) return leaveDemo();
        const updated = { ...workspace, notes };
        setMemoryOnly(!persist(updated));
        setWorkspace(updated);
      }} />
    </TooltipProvider>
  );
}

function Explorer({ workspace, memoryOnly, onChange }: {
  workspace: Workspace;
  memoryOnly: boolean;
  onChange: (notes: Note[]) => void;
}) {
  const { notes, expiresAt } = workspace;
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [exit, setExit] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [hash, setHash] = useState(() => window.location.hash);
  const heading = useRef<HTMLHeadingElement>(null);
  const { links, graph, preview, backlinks } = useMemo(() => connections(notes), [notes]);
  const showingGraph = hash === "#graph";
  const [, id, fragment] = /^#doc-(\d+)(?:#(.*))?$/.exec(hash) ?? [];
  const index = notes[Number(id)] ? Number(id) : 0;
  const note = notes[index];

  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  useEffect(() => {
    if (editing !== null) return;
    heading.current?.focus({ preventScroll: true });
    if (!fragment) return;
    try { document.getElementById(decodeURIComponent(fragment))?.scrollIntoView(); } catch { /* Invalid fragment. */ }
  }, [hash, fragment, editing]);

  function navigate(to: string) {
    setDrawer(false);
    setQuery("");
    window.location.hash = to;
    // A save also closes the editor. Don't focus the previous note while the browser queues hashchange.
    setHash(window.location.hash);
  }

  // Keep the reader and graph in this tab. Neither needs a Next route or a server request.
  function followLink(event: MouseEvent<HTMLElement>) {
    const target = (event.target as Element).closest("a")?.getAttribute("href");
    if (!target?.startsWith("#")) return;
    event.preventDefault();
    event.stopPropagation();
    navigate(target.startsWith("#doc-") || target === "#graph" ? target : `#doc-${index}${target}`);
  }

  function save(draft: Note) {
    if (editing === null) return;
    const updated = [...notes];
    updated[editing] = draft;
    onChange(updated);
    setEditing(null);
    navigate(`#doc-${editing}`);
  }

  const warning = memoryOnly && (
    <p role="alert" className="shrink-0 bg-kh-warning-bg px-4 py-2 text-body-sm text-kh-warning">
      Browser storage is unavailable. Reloading will lose your latest changes.
    </p>
  );
  if (editing !== null) return (
    <div className="flex h-dvh flex-col">
      {warning}
      <DemoEditor notes={notes} index={editing} expiresAt={expiresAt} onClose={() => setEditing(null)} onSave={save} />
    </div>
  );

  const search = query.trim().toLowerCase();
  // A wiki page is often mentioned by many others. Enter opens the first visible
  // result, with the page itself ahead of every note linking to it.
  const matches = notes.map((item, i) => {
    const title = item.title.toLowerCase();
    const rank = !search || title === search ? 0 : title.startsWith(search) ? 1 : title.includes(search) ? 2
      : item.folder.toLowerCase().includes(search) || item.body.toLowerCase().includes(search) ? 3 : -1;
    return { ...item, i, rank };
  }).filter(item => item.rank >= 0).sort((a, b) => a.rank - b.rank);
  const full = notes.length >= MAX_DOCUMENTS;
  const backlinkSection = (
    <section className="mt-6 border-t border-kh-border pt-4">
      <h2 className="mb-2 text-body-sm font-semibold">Backlinks</h2>
      {!backlinks[index].size && <p className="text-body-sm text-kh-text-muted">No other documents link here yet.</p>}
      {Array.from(backlinks[index], (i) => (
        <a key={i} href={`#doc-${i}`} className="kh-control kh-focus-ring flex items-center gap-2 rounded-md py-1 text-body-sm text-kh-link hover:underline">
          <FileText aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">{notes[i].title}</span>
        </a>
      ))}
    </section>
  );
  const noteButton = (item: typeof matches[number]) => (
    <button key={item.i} type="button" aria-current={!showingGraph && item.i === index ? "page" : undefined}
      onClick={() => navigate(`#doc-${item.i}`)}
      className={`kh-control kh-focus-ring flex min-h-8 w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-body-sm text-kh-text-secondary hover:bg-kh-bg-hover aria-[current]:bg-kh-bg-selected aria-[current]:text-kh-selected-text ${search ? "pl-2" : "pl-6"}`}>
      <FileText className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block truncate" title={item.title}>{item.title}</span>
        {searchSnippet(item.body, search)}
      </span>
    </button>
  );
  const navigation = (
    <nav aria-label="Demo workspace" className="flex flex-col gap-3">
      <Input type="search" aria-label="Search documents" placeholder="Search documents" value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches.length && !event.nativeEvent.isComposing) navigate(`#doc-${matches[0].i}`);
          if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); }
        }} />
      <Button disabled={full} onClick={() => { setDrawer(false); setEditing(notes.length); }}>
        <Plus aria-hidden="true" className="size-4" />New document
      </Button>
      {full && <p className="text-caption text-kh-text-muted">Demo limit reached. You can still edit these 30 documents.</p>}
      <button type="button" onClick={() => navigate("#graph")} aria-current={showingGraph ? "page" : undefined}
        className="kh-control kh-focus-ring flex h-8 items-center gap-2 rounded-md px-2 text-body font-medium hover:bg-kh-bg-hover aria-[current]:bg-kh-bg-selected aria-[current]:text-kh-selected-text">
        <Network aria-hidden="true" className="size-4" />Knowledge graph
      </button>
      <div className="border-t border-kh-border pt-3">
        <p className="mb-2 px-2 text-caption font-medium text-kh-text-muted" role="status">
          {search ? `${matches.length} result${matches.length === 1 ? "" : "s"}` : "Coastline wiki"}
        </p>
        {!matches.length && <p className="px-2 text-body-sm text-kh-text-muted">Try another title or keyword.</p>}
        {search ? matches.map(noteButton) : folders.map((folder) => {
          const items = matches.filter((item) => item.folder === folder);
          return items.length > 0 && (
            <details key={folder} open className="mb-2">
              <summary className="kh-control kh-focus-ring flex items-center gap-2 rounded-md px-2 py-1 text-body-sm font-medium text-kh-text-secondary hover:bg-kh-bg-hover">
                <Folder aria-hidden="true" className="size-4" />{folder}
              </summary>
              {items.map(noteButton)}
            </details>
          );
        })}
      </div>
    </nav>
  );

  return (
    <div className="flex h-dvh flex-col bg-kh-bg">
      <header className="flex min-h-12 shrink-0 items-center gap-1 border-b border-kh-border bg-kh-bg-raised px-2 sm:gap-2 sm:px-5">
        <Button icon variant="ghost" aria-label="Open menu" className="md:hidden" onClick={() => setDrawer(true)}>
          <Menu aria-hidden="true" className="size-4" />
        </Button>
        <button type="button" onClick={() => navigate("#doc-0")} aria-label="Demo home"
          className="kh-control kh-focus-ring flex min-w-0 items-center gap-2 rounded-md text-body font-semibold">
          <BookOpen className="size-5 shrink-0 text-kh-primary min-[370px]:hidden sm:block" aria-hidden="true" />
          <span className="hidden truncate min-[370px]:block">Knowledge Hub</span>
        </button>
        <span className="rounded-sm bg-kh-bg-selected px-1.5 py-0.5 text-caption font-medium text-kh-selected-text">Demo</span>
        <p className="ml-auto hidden text-caption text-kh-text-muted md:block">
          This tab only · 24 hours · Edits won’t transfer at sign-in
        </p>
        <a href="/login" target="_blank" rel="noopener noreferrer" aria-label="Sign in"
          title="Sign in to start a separate workspace in a new tab. Demo edits won’t transfer."
          className={buttonClasses({ variant: "soft", className: "ml-auto md:ml-0" })}>
          Sign in<ArrowUpRight className="size-4" aria-hidden="true" />
        </a>
        <Button variant="ghost" aria-label="Exit demo" onClick={() => setExit(true)}>
          <LogOut className="size-4" aria-hidden="true" /><span className="hidden sm:inline">Exit demo</span>
        </Button>
      </header>
      {warning}
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-r border-kh-border bg-kh-bg-explorer p-4 md:block">{navigation}</aside>
        <Drawer open={drawer} onOpenChange={setDrawer} side="left" title="Demo workspace"
          description="Only in this tab · 24-hour limit">
          {navigation}
        </Drawer>
        <main className="flex min-w-0 flex-1 flex-col" onClickCapture={followLink}>
          <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-kh-border px-4 text-body-sm text-kh-text-muted">
            {showingGraph ? <h1 ref={heading} tabIndex={-1} className="font-medium text-kh-text outline-none">Knowledge graph</h1> : (
              <>
                <span className="hidden shrink-0 md:block">{note.folder}</span>
                <ChevronRight aria-hidden="true" className="hidden size-4 shrink-0 md:block" />
                <span className="hidden truncate md:block">{note.title}</span>
                <span className="text-caption md:hidden">This tab only · 24 hours<br />Edits won’t transfer at sign-in.</span>
                <Button className="ml-auto" onClick={() => setEditing(index)}>
                  <Pencil aria-hidden="true" className="size-4" />Edit
                </Button>
              </>
            )}
          </div>
          {showingGraph ? (
            <div className="min-h-0 flex-1">
              <GraphCanvas data={graph} ariaLabel="Knowledge graph" />
            </div>
          ) : (
            <div key={index} className="min-h-0 flex-1 overflow-y-auto">
              <div className="kh-reading-column py-6">
                <div className="mx-auto max-w-measure break-words">
                  <h1 ref={heading} tabIndex={-1} className="mb-4 text-display font-semibold outline-none sm:text-page-title">{note.title}</h1>
                  <MarkdownBase markdown={note.body} links={links[index]} fragmentLinksOnly remarkPlugins={[remarkCallouts, remarkHtmlSubset]} />
                  <div className="xl:hidden">{backlinkSection}</div>
                </div>
              </div>
            </div>
          )}
        </main>
        {!showingGraph && (
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-kh-border bg-kh-bg-raised p-4 xl:block" onClickCapture={followLink}>
            <button type="button" onClick={() => navigate("#graph")}
              className="kh-focus-ring flex w-full items-center justify-between rounded-md text-body-sm font-medium hover:text-kh-link">
              Knowledge graph<ArrowUpRight className="size-4" aria-hidden="true" />
            </button>
            <div className="mt-3 h-52">
              <GraphCanvas data={preview} focusId={String(index)} interactive={false} ariaLabel="Document connections" />
            </div>
            <p className="text-center text-caption text-kh-text-muted">{notes.length} documents · {graph.edges.length} links</p>
            {backlinkSection}
          </aside>
        )}
      </div>
      <ConfirmDialog open={exit} onOpenChange={setExit} title="Exit demo?"
        description="This clears your demo documents and returns you to sign-in. Your changes won’t transfer to a Google account."
        confirmLabel="Exit demo" onConfirm={leaveDemo} />
    </div>
  );
}
