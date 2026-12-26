"use client";

import { workspaceBase } from "@/lib/hub-paths";
import { Bot, Database, Orbit, Share2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type MouseEvent } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import type { WorkspaceAccessView } from "@/server/workspace-access";

export type Destination = {
  name: string;
  href: string;
  Icon: LucideIcon;
  /** Further pages that are inside this one: on them it is the location (2026-12-24-navigation-findability-design.md §2). */
  within?: readonly string[];
};

export function knowledgeDestinations(workspaceId: string, access: WorkspaceAccessView): readonly Destination[] {
  const prefix = workspaceBase(workspaceId);
  return [
    // Orbit, not Network: an org chart, read alongside Share2 (2026-12-24-navigation-findability-design.md §3).
    { name: "Graph", href: `${prefix}/graph`, Icon: Orbit },
    ...(access.actions.canInspectSources ? [{ name: "Sources", href: `${prefix}/sources`, Icon: Database }] : []),
    ...(access.workspace.type === "PERSONAL" && access.actions.canSearch
      ? [{ name: "Shares", href: `${prefix}/shares`, Icon: Share2 },
        { name: "Agents", href: `${prefix}/agents`, Icon: Bot, within: [`${prefix}/tasks`, `${prefix}/agent-context`] }] : []),
  ];
}

const at = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** `page` on the destination itself, `location` below it or on a page it holds (`within`); `/tasks-extra` is not `/tasks`. */
export function currentness(pathname: string, { href, within = [] }: Pick<Destination, "href" | "within">): "page" | "location" | undefined {
  // An existing personal bookmark can be open while the server emits scoped links.
  const matchPath = (path: string) => pathname.startsWith("/w/") ? path : path.replace(/^\/w\/[^/]+(?=\/)/, "");
  if (pathname === matchPath(href)) return "page";
  return at(pathname, matchPath(href)) || within.some(page => at(pathname, matchPath(page))) ? "location" : undefined;
}

/**
 * The expanded sidebar's page switch: Home, Graph, Sources, Shares and Agents in one track under Search. The page the
 * reader is on is a raised item with its icon and name; the others are icons, named by tooltip and accessible
 * name. They are links, so on a page that is none of them (a document, Inbox, Settings) nothing is raised
 * (2026-11-23-knowledge-destination-icons-design.md); Agents is raised on the pages it holds, Task results and
 * Copy for Agent (2026-12-24-navigation-findability-design.md §2).
 */
export function PageSwitch({ items, pathname }: { items: readonly Destination[]; pathname: string }) {
  // The raised item moves on click, not when the route commits: a dynamic page can take a server round trip,
  // and until then the switch would sit still. aria-current stays on the real page. The raise is dropped as
  // soon as the route changes (so Back to the page it left does not bring it back), and a click on the page
  // already showing takes it back there.
  // ponytail: a navigation that fails without changing the route leaves the raise until the next route change.
  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  if (pending && pending.from !== pathname) setPending(null);
  const target = pending?.from === pathname ? pending.href : null;
  const choose = (href: string) => (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    setPending(href === pathname ? null : { href, from: pathname });
  };
  return (
    <div className="flex min-w-0 items-center gap-0.5 rounded-lg bg-kh-switch-track p-0.5">
      {items.map(({ name, href, Icon, within }) => {
        const current = currentness(pathname, { href, within });
        const raised = target ? href === target : Boolean(current);
        // One element per item whatever the page: the thumb and label animate in place instead of remounting.
        return (
          <Tooltip key={href} label={name}>
            <Link
              href={href}
              aria-label={name}
              aria-current={current}
              onClick={choose(href)}
              style={{ flexGrow: raised ? 3 : 1 }}
              className={`kh-control kh-focus-ring flex h-7 min-w-0 basis-0 items-center justify-center rounded-md px-1.5 text-body-sm font-medium transition-[flex-grow,background-color,color] duration-160 ease-out ${
                raised ? "bg-kh-switch-thumb text-kh-text" : "text-kh-text-muted hover:text-kh-text"
              }`}
            >
              <Icon size={15} className="shrink-0" aria-hidden="true" />
              <span
                aria-hidden="true"
                style={{ gridTemplateColumns: raised ? "1fr" : "0fr", marginLeft: raised ? 6 : 0, opacity: raised ? 1 : 0 }}
                className="grid min-w-0 transition-[grid-template-columns,margin-left,opacity] duration-160 ease-out"
              >
                <span className="truncate">{name}</span>
              </span>
            </Link>
          </Tooltip>
        );
      })}
    </div>
  );
}
