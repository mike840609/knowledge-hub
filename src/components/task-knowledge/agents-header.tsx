import { workspaceBase, workspacePath } from "@/lib/hub-paths";
import type { ReactNode } from "react";
import { NavTabs } from "@/components/shell/nav-tabs";
import { PageHeader } from "@/components/shell/page-header";

export const AGENTS_DESCRIPTION = "Let your AI agent search and read My Space, save finished tasks to it, and push documents for review.";

/**
 * Agents and Task results are one place under two addresses: one header and two tabs that are links, as Settings'
 * are, since each owns its URL (2026-12-24-page-merges-design.md §1).
 */
export function AgentsHeader({ workspaceId, actions }: { workspaceId: string; actions?: ReactNode }) {
  const base = workspaceBase(workspaceId);
  return (
    <>
      <PageHeader location="My Space" locationHref={workspacePath(workspaceId, "/home")} title="Agents" description={AGENTS_DESCRIPTION} actions={actions} />
      <div className="mt-4">
        <NavTabs label="Agents" tabs={[{ href: `${base}/agents`, label: "Overview" }, { href: `${base}/tasks`, label: "Task results" }]} />
      </div>
    </>
  );
}
