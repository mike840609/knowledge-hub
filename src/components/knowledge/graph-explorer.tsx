"use client";

import { workspacePath } from "@/lib/hub-paths";
import { Illustration } from "@/components/knowledge/illustration";
import { Orbit } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkspaceContentActions } from "./workspace-content-actions";
import { buttonClasses } from "@/components/ui/button";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useMemo, useOptimistic, useState, useTransition } from "react";
import { DisplayMenu } from "@/components/ui/display-menu";
import { Input } from "@/components/ui/input";
import { MenuCheckboxItem } from "@/components/ui/menu";
import { SelectMenu } from "@/components/ui/select-menu";
import { tabClasses } from "@/components/ui/tab";
import { GraphCanvas } from "./graph-canvas";
import { GraphList } from "./graph-list";
import { Button } from "@/components/ui/button";
import { matchesQuery, unpackGraph, type GraphViewData, type PackedGraph } from "./graph-model";
import { LinkIndexNote } from "./link-index-note";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";

export type GraphFilters = {
  sourceId: string | null;
  /** Documents nothing links to or from. Shown unless turned off. */
  orphans: boolean;
  /** Targets that name no document. Hidden unless turned on. */
  unresolved: boolean;
  view: "graph" | "list";
  focusId: string | null;
};

/** The URL that carries a set of filters, so a graph can be shared, bookmarked and stepped back through. */
export function graphQuery(filters: GraphFilters): string {
  const params = new URLSearchParams();
  if (filters.sourceId) params.set("source", filters.sourceId);
  if (!filters.orphans) params.set("orphans", "0");
  if (filters.unresolved) params.set("unresolved", "1");
  if (filters.view === "list") params.set("view", "list");
  if (filters.focusId) params.set("focus", filters.focusId);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * The graph page's interactive part: filters (which go in the URL and are
 * answered by the server, so the layout is always the server's), the find box
 * (which only highlights, and is answered here), and the choice of drawing or
 * table.
 */
export function GraphExplorer({
  workspaceId,
  data: packed,
  filters,
  sources,
  total,
  truncated,
  staleDocuments,
  agentContextHref = null,
}: {
  workspaceId: string;
  data: PackedGraph<GraphViewData>;
  filters: GraphFilters;
  sources: { id: string; name: string }[];
  total: { documents: number; edges: number };
  truncated: { shown: number; total: number } | null;
  staleDocuments: number;
  /** Copy for Agent with the focused document's neighbourhood preselected; null where it is not offered. */
  agentContextHref?: string | null;
}) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const accessConfirmed = confirmed && access.workspace.id === workspaceId;
  const canAddDocuments = accessConfirmed && (access.actions.canImport || access.actions.canWrite);
  const readOnlyGuidance = access.workspace.lifecycleState === "ARCHIVED"
    ? "This workspace is archived. Its documents and links remain read-only until a workspace owner restores it."
    : "You can explore this workspace. Ask a member with edit access to add documents or connect them with links.";
  const data = useMemo(() => unpackGraph(packed), [packed]);
  const router = useRouter();
  const pathname = usePathname();
  const findHelpId = useId();
  const [query, setQuery] = useState("");
  // A filter is answered by the server (it lays the graph out), which takes a
  // round trip; the control shows the reader's choice at once and settles on
  // the server's answer when it arrives, rather than sitting unchanged for the
  // length of the request as if the click had not landed.
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(filters, (current, next: Partial<GraphFilters>) => ({ ...current, ...next }));
  const change = (next: Partial<GraphFilters>) =>
    startTransition(() => {
      setShown(next);
      router.replace(`${pathname}${graphQuery({ ...filters, ...next })}`, { scroll: false });
    });
  const matches = data.nodes.filter(node => matchesQuery(node, query)).length;
  const links = data.edges.length;
  const hasFilters = Boolean(filters.sourceId || !filters.orphans || filters.unresolved);
  // No document anywhere in the workspace: the filters and totals describe nothing, so only the way to add one is shown.
  const noDocuments = total.documents === 0;
  const filteredOut = hasFilters && !noDocuments;
  const firstDocumentHref = data.nodes.find(node => node.kind === "DOCUMENT" && node.href)?.href;
  const summary = `Knowledge graph, ${data.nodes.length} ${data.nodes.length === 1 ? "node" : "nodes"}, ${links} ${links === 1 ? "link" : "links"}`;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/*
        One row: the two views as the shared tab look on the left, the filters
        and the totals on the right. The tabs are links (the view is in the URL),
        so they carry `aria-current` rather than the tab role, as `NavTabs` does.
      */}
      <div className="flex flex-wrap items-center gap-x-4 border-b border-kh-border">
        <nav aria-label="View" className="flex items-center gap-1">
          {(["graph", "list"] as const).map((view) => (
            <Link
              key={view}
              href={`${pathname}${graphQuery({ ...filters, view })}`}
              replace
              scroll={false}
              // A link to the page it is on: never prefetched (see LocalGraph).
              prefetch={false}
              aria-current={filters.view === view ? "page" : undefined}
              className={tabClasses(filters.view === view)}
            >
              {view === "graph" ? "Graph" : "List"}
            </Link>
          ))}
        </nav>
        {noDocuments ? null : <div className="ml-auto flex w-full min-w-0 flex-wrap items-center gap-2 py-2 sm:w-auto">
          {/* The width belongs to a wrapper; the field fills it (`Input` does by default, `Select` is told to below). */}
          <div className="w-full min-w-0 sm:w-56">
            <label className="sr-only" htmlFor="graph-find">Find a document</label>
            <Input
              id="graph-find"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={filters.view === "list" ? "Filter documents" : "Highlight documents"}
              aria-describedby={findHelpId}
            />
          </div>
          {sources.length > 1 ? (
            <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
              <label className="sr-only" htmlFor="graph-source">Source</label>
              <SelectMenu
                id="graph-source"
                className="w-full"
                value={shown.sourceId ?? ""}
                onValueChange={(sourceId) => change({ sourceId: sourceId || null })}
                options={[{ value: "", label: "All sources" }, ...sources.map((source) => ({ value: source.id, label: source.name }))]}
              />
            </div>
          ) : null}
          <DisplayMenu changed={!shown.orphans || shown.unresolved}>
            <MenuCheckboxItem checked={shown.orphans} onCheckedChange={(orphans) => change({ orphans })}>Unlinked documents</MenuCheckboxItem>
            <MenuCheckboxItem checked={shown.unresolved} onCheckedChange={(unresolved) => change({ unresolved })}>Unresolved links</MenuCheckboxItem>
          </DisplayMenu>
        </div>}
      </div>
      {noDocuments ? null : <>
      <div className="flex min-h-6 items-center justify-between gap-3" aria-label="Graph filter status">
          <p className="text-caption tabular-nums text-kh-text-muted" data-graph-summary>
            {total.documents} {total.documents === 1 ? "document" : "documents"} · {total.edges} {total.edges === 1 ? "link" : "links"}
            {/* What the box does is in its placeholder; the whole of it is for whoever hears the field. */}
            <span id={findHelpId} role="status">
              {query.trim() ? ` · ${matches} ${matches === 1 ? "match" : "matches"}` : ""}
              <span className="sr-only">{filters.view === "list" ? " Find filters the rows below." : " Find highlights matching nodes; other nodes remain visible."}</span>
            </span>
            {filters.view === "graph" && links > 0 ? (
              <span className="hidden [@media(hover:none)]:block">Touch and hold a document for actions.</span>
            ) : null}
          </p>
        <div className="flex shrink-0 items-center gap-2">
          {agentContextHref ? <Link href={agentContextHref} prefetch={false} aria-label="Copy for Agent with nearby documents" className={buttonClasses({ variant: "ghost", size: "sm" })}>Copy for Agent</Link> : null}
          {query ? <Button variant="ghost" size="sm" onClick={() => setQuery("")}>Clear find</Button> : null}
          {shown.sourceId || !shown.orphans || shown.unresolved ? <Button variant="ghost" size="sm" onClick={() => change({sourceId:null,orphans:true,unresolved:false,focusId:null})}>Reset</Button> : null}
        </div>
      </div>
      </>}
      <LinkIndexNote stale={staleDocuments} />
      {truncated ? (
        <p role="status" className="rounded-md border border-kh-border bg-kh-bg-subtle px-3 py-2 text-body-sm text-kh-text-secondary">
          Showing the {truncated.shown.toLocaleString("en-US")} best-connected of {truncated.total.toLocaleString("en-US")}. Filter by source to see the rest.
        </p>
      ) : null}
      <div
        aria-busy={pending}
        className={`${filters.view === "list" && data.nodes.length > 0 ? "flex min-h-0 flex-col" : "min-h-[24rem] flex-1"} overflow-hidden rounded-md border border-kh-border bg-kh-bg transition-opacity ${pending ? "opacity-60" : ""}`}
      >
        {data.nodes.length === 0 ? (
          <div data-graph-empty className="px-3">
            <EmptyState
              icon={Orbit}
              illustration={!filteredOut ? <Illustration kind="graph" /> : undefined}
              title={filteredOut ? "No documents match these filters" : canAddDocuments ? "Add documents to build your graph" : "No documents to show"}
              description={filteredOut ? "Reset the graph filters to include documents without links and other sources." : !accessConfirmed ? "Checking workspace access…" : canAddDocuments ? "Links between your documents appear here." : readOnlyGuidance}
              action={filteredOut ? <Button variant="secondary" onClick={() => change({ sourceId: null, orphans: true, unresolved: false, focusId: null })}>Show all documents</Button> : canAddDocuments ? <WorkspaceContentActions workspaceId={workspaceId} /> : undefined}
            />
          </div>
        ) : filters.view === "list" ? (
          <div className="min-h-0 overflow-y-auto">
            <GraphList data={data} query={query} />
          </div>
        ) : data.edges.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center" data-graph-empty>
            <p className="text-title font-semibold text-kh-text">No links between documents yet</p>
            <p className="mt-2 max-w-panel text-body text-kh-text-muted">
              {!accessConfirmed ? "Checking workspace access…" : canAddDocuments ? <>Connect two saved documents by writing <code className="rounded-md bg-kh-bg-subtle px-1 py-0.5 font-mono text-body-sm">[[Document title]]</code> in a document. Save the note, or reimport the edited folder, to see the relationship here.</> : readOnlyGuidance}
            </p>
            {firstDocumentHref ? <Link className={buttonClasses({ variant: "secondary", className: "mt-4" })} href={firstDocumentHref}>Open a document</Link> : null}
            {data.nodes.length > 0 ? (
              <Link href={workspacePath(workspaceId, `/graph${graphQuery({ ...filters, view: "list" })}`)} prefetch={false} className="mt-4 rounded-md text-body text-kh-link underline underline-offset-2 kh-focus-ring">
                See the {data.nodes.length} {data.nodes.length === 1 ? "document" : "documents"} as a list
              </Link>
            ) : null}
          </div>
        ) : (
          <GraphCanvas data={data} focusId={filters.focusId} query={query} ariaLabel={summary} />
        )}
      </div>
    </div>
  );
}
