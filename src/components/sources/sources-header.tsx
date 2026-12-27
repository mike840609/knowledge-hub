import type { ReactNode } from "react";
import { workspaceBase, workspacePath } from "@/lib/hub-paths";
import { NavTabs } from "@/components/shell/nav-tabs";
import { PageHeader } from "@/components/shell/page-header";

/** Sources and its folders' change feed are one place under two addresses, as Agents' pages are (2026-12-27-page-homes-design.md §1). */
export function SourcesHeader({ workspaceId, actions }: { workspaceId: string; actions?: ReactNode }) {
  const base = workspaceBase(workspaceId);
  return (
    <>
      <PageHeader location="My Space" locationHref={workspacePath(workspaceId, "/home")} title="Sources" actions={actions} />
      <div className="mt-4">
        <NavTabs label="Sources" tabs={[{ href: `${base}/sources`, label: "All sources" }, { href: `${base}/updates`, label: "Updates" }]} />
      </div>
    </>
  );
}
