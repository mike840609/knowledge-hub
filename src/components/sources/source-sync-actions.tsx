"use client";

import { workspacePath } from "@/lib/hub-paths";
import type { ReactNode } from "react";
import { FolderUp } from "lucide-react";
import { WorkspaceImportLink } from "@/components/shell/workspace-import-link";
import { useSyncNowButton } from "@/components/sources/sync-now-button";
import { Tooltip } from "@/components/ui/tooltip";
import { buttonClasses } from "@/components/ui/button";

import type { FolderImportClientLimits } from "@/components/imports/folder-import-form";

export type FolderCheck = { check: () => Promise<void>; busy: boolean };

/**
 * Pairs the "Update from folder" link with the one-click Sync now button.
 * The link keeps its own WorkspaceImportLink permission gate; this wrapper
 * only demotes it (from a named primary button to a ghost icon) once a
 * remembered folder makes Sync now available, which then carries the words. Memory is read after mount so the server and
 * client first render stay identical. The "Last folder" caption lives in
 * the Overview section (RememberedFolderRow), not in this header row.
 */
export function SourceSyncActions({
  workspaceId,
  sourceId,
  limits,
  sourceName,
  compact = false,
  renderRow,
}: {
  workspaceId: string;
  sourceId: string;
  limits?: FolderImportClientLimits;
  sourceName?: string;
  /** List rows offer one action: sync the remembered folder, or pick one. */
  compact?: boolean;
  renderRow?: (remembered: FolderCheck | null) => ReactNode;
}): React.JSX.Element {
  const sync = useSyncNowButton({ workspaceId, sourceId, sourceName, limits, compact });
  const updateHref = workspacePath(workspaceId, `/sources/${sourceId}/update`);
  if (!compact && !sync) return (
    <WorkspaceImportLink href={updateHref} className={buttonClasses({ variant: "primary" })}>
      <FolderUp size={15} aria-hidden="true" />
      Update from folder
    </WorkspaceImportLink>
  );
  return (
    <>
      {sync?.button}
      {!compact || !sync ? (
        <Tooltip label={compact ? "Choose a folder to sync — preview changes before Apply" : "Update from folder - pick a different folder"}>
          <WorkspaceImportLink
            href={updateHref}
            aria-label={sourceName ? `Update from folder: ${sourceName}` : "Update from folder"}
            className={buttonClasses({ variant: "ghost", icon: true, className: compact ? "group hover:!bg-kh-bg-selected hover:!text-kh-selected-text focus-visible:!bg-kh-bg-selected focus-visible:!text-kh-selected-text" : undefined })}
          >
            <FolderUp size={15} aria-hidden="true" className={compact ? "transition-transform duration-160 ease-out group-hover:-translate-y-1 group-hover:scale-125 group-focus-visible:-translate-y-1 group-focus-visible:scale-125 motion-reduce:transform-none motion-reduce:transition-none" : undefined} />
          </WorkspaceImportLink>
        </Tooltip>
      ) : null}
      {renderRow?.(sync)}
    </>
  );
}
