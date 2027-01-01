"use client";
import { ArrowDown, ArrowUp, MoreHorizontal } from "lucide-react";
import { memo, useState } from "react";
import Link from "next/link";
import { ActionMenuItems, readingRowOpener } from "@/components/actions/action-menu";
import { useReadingActions, useReadingActionsEnabled } from "@/components/actions/document-actions";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { ContextMenuContent, ContextMenuRoot, ContextMenuTrigger, createMenuHandle, MenuContent, MenuRoot, MenuTrigger } from "@/components/ui/menu";
import { DocumentRowLink } from "./document-row-link";
import { graphDocument, graphTargetGroups, matchesQuery, type GraphViewData, type GraphViewNode } from "./graph-model";

/**
 * The graph as a table: the same nodes, with what a drawing can only suggest —
 * exactly how many documents link in and out. It is the complete alternative
 * for a reader who cannot use the drawing (a screen reader, a keyboard, a
 * phone), not a secondary view: everything the graph offers is here.
 */
export function GraphList({ data, query }: { data: GraphViewData; query: string }) {
  const [sort, setSort] = useState<{key: "title" | "inDegree" | "outDegree"; ascending: boolean}>({key:"title",ascending:true});
  function order(key: typeof sort.key) { setSort(current => ({key, ascending:current.key === key ? !current.ascending : key === "title"})); }
  const heading = (key: typeof sort.key, label: string, short?: string) => (
    <button type="button" aria-label={label} className="kh-focus-ring inline-flex items-center gap-1 rounded-md" onClick={() => order(key)}>
      {short ? <><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span></> : label}
      {sort.key === key ? (sort.ascending ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
    </button>
  );
  const rows = data.nodes.filter((node) => matchesQuery(node, query)).sort((a,b) => {
    const delta = sort.key === "title" ? a.title.localeCompare(b.title) : a[sort.key] - b[sort.key];
    return (sort.ascending ? delta : -delta) || a.id.localeCompare(b.id);
  });
  if (rows.length === 0) {
    return <p className="px-3 py-6 text-body text-kh-text-muted">{query.trim() === "" ? "No documents to list." : "No document matches."}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-body-sm">
        <caption className="sr-only">Documents and how many links come in and go out</caption>
        <thead>
          <tr className="text-left text-caption text-kh-text-muted">
            <th scope="col" aria-sort={sort.key === "title" ? (sort.ascending ? "ascending" : "descending") : "none"} className="sticky top-0 border-b border-kh-border bg-kh-bg-subtle px-3 py-2 font-medium">{heading("title", "Document")}</th>
            <th scope="col" className="sticky top-0 hidden border-b border-kh-border bg-kh-bg-subtle px-3 py-2 font-medium sm:table-cell">Source</th>
            <th scope="col" aria-sort={sort.key === "inDegree" ? (sort.ascending ? "ascending" : "descending") : "none"} className="sticky top-0 w-14 border-b border-kh-border bg-kh-bg-subtle px-2 py-2 text-right font-medium sm:w-auto sm:px-3">{heading("inDegree", "Links in", "In")}</th>
            <th scope="col" aria-sort={sort.key === "outDegree" ? (sort.ascending ? "ascending" : "descending") : "none"} className="sticky top-0 w-14 border-b border-kh-border bg-kh-bg-subtle px-2 py-2 text-right font-medium sm:w-auto sm:px-3">{heading("outDegree", "Links out", "Out")}</th>
          </tr>
        </thead>
        <GraphRows rows={rows} />
      </table>
    </div>
  );
}

type ButtonMenu = ReturnType<typeof createMenuHandle>;

/** The graph may contain thousands of rows. Share a pair of menus across
 * the table and only resolve favorite state for the document being acted on. */
function GraphRows({ rows }: { rows: GraphViewNode[] }) {
  const enabled = useReadingActionsEnabled();
  const [buttons] = useState(() => createMenuHandle());
  type Opening = "button" | "context";
  const [active, setActive] = useState<{ kind: Opening; id: string; opener?: HTMLElement } | null>(null);
  const node = active ? rows.find(row => row.id === active.id) : undefined;
  const menu = useReadingActions(graphDocument(node));
  // A pending filter can finish after a menu opens. Closing both surfaces
  // prevents an action on a hidden row, even if that row later reappears.
  if (active && !menu) setActive(null);
  if (!enabled) return <tbody>{rows.map(node => <GraphRow key={node.id} node={node} />)}</tbody>;

  function control(kind: Opening) {
    return {
      open: !!menu && active?.kind === kind,
      onOpenChange(open: boolean, details: { event: Event; trigger?: Element }) {
        if (!open) {
          setActive(current => current?.kind === kind ? null : current);
          return;
        }
        const target = kind === "button" ? details.trigger ?? details.event.target : details.event.target;
        const id = target instanceof Element ? target.closest<HTMLElement>("[data-graph-document]")?.dataset.graphDocument : undefined;
        if (id) setActive({ kind, id, opener: readingRowOpener(target) });
      },
    };
  }
  const items = menu && <ActionMenuItems actions={menu.actions} onRun={action => menu.onRun(action, active?.opener)} />;
  return <>
    <ContextMenuRoot {...control("context")}>
      {graphTargetGroups(rows).map(({ resolved, nodes, start }) => resolved ? (
        <ContextMenuTrigger key={start} render={<tbody />}>
          {nodes.map(node => <GraphRow key={node.id} node={node} buttons={buttons} />)}
        </ContextMenuTrigger>
      ) : (
        <tbody key={start}>{nodes.map(node => <GraphRow key={node.id} node={node} />)}</tbody>
      ))}
      <ContextMenuContent>{items}</ContextMenuContent>
    </ContextMenuRoot>
    <MenuRoot handle={buttons} {...control("button")}>
      <MenuContent align="end" className="w-56">{items}</MenuContent>
    </MenuRoot>
  </>;
}

const GraphRow = memo(function GraphRow({ node, buttons }: { node: GraphViewNode; buttons?: ButtonMenu }) {
  return <tr data-graph-document={buttons ? node.id : undefined} data-peek-row={buttons ? "" : undefined}
    className="group border-b border-kh-border hover:bg-kh-bg-hover">
    <th scope="row" className="max-w-[0px] px-3 py-2 text-left font-normal">
      <div className="flex items-center gap-1">
        {node.href ? (
          <DocumentRowLink href={node.href} className="block min-w-0 flex-1 truncate rounded-md text-kh-link hover:underline kh-focus-ring">
            {node.title}
          </DocumentRowLink>
        ) : (
          <span className="flex items-center gap-2 text-kh-text-secondary">
            <span className="truncate">{node.title}</span>
            <Badge variant="outline">Unresolved</Badge>
            {node.createHref ? (
              <Link
                href={node.createHref}
                prefetch={false}
                data-create-link
                aria-label={`Create a document for “${node.title}”`}
                className="shrink-0 rounded-md px-1 text-caption text-kh-link underline underline-offset-2 kh-focus-ring"
              >
                Create
              </Link>
            ) : null}
          </span>
        )}
        {buttons && <MenuTrigger
          handle={buttons} aria-label={`Actions for ${node.title}`}
          className={buttonClasses({ variant: "ghost", icon: true, size: "sm", className: "kh-row-action shrink-0" })}
        >
          <MoreHorizontal size={15} aria-hidden="true" />
        </MenuTrigger>}
      </div>
      <span className="block truncate text-caption text-kh-text-muted sm:hidden">{node.sourceName ?? "—"}</span>
    </th>
    <td className="hidden px-3 py-2 text-kh-text-muted sm:table-cell">{node.sourceName ?? "—"}</td>
    <td className="px-2 py-2 text-right tabular-nums text-kh-text sm:px-3">{node.inDegree}</td>
    <td className="px-2 py-2 text-right tabular-nums text-kh-text sm:px-3">{node.outDegree}</td>
  </tr>;
});
