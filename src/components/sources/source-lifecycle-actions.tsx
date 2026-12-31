"use client";

import { useEffect, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Database, MoreHorizontal } from "lucide-react";
import { ContextMenuContent, ContextMenuRoot, ContextMenuTrigger, MenuRoot, MenuTrigger, MenuContent, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { copyLink } from "@/components/actions/action-menu";
import type { FolderImportClientLimits } from "@/components/imports/folder-import-form";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { workspacePath } from "@/lib/hub-paths";
import { RenameSourceDialog } from "./rename-source-dialog";
import { SourceShareAction } from "./source-share-action";
import { SourceSyncActions, type FolderCheck } from "./source-sync-actions";

type SourceProps = {
  workspaceId: string;
  sourceId: string;
  sourceName: string;
  status: "ACTIVE" | "ARCHIVED";
  label?: string;
};

type Row = { link: ReactElement<Record<string, unknown>>; href: string; syncable: boolean; remembered: FolderCheck | null };

function SourceLinkItems({ href }: { href: string }) {
  const toast = useToast();
  return <>
    <MenuItem onClick={() => window.open(href, "_blank", "noopener")}>Open in new tab</MenuItem>
    <MenuItem onClick={() => void copyLink(href, toast)}>Copy source link</MenuItem>
  </>;
}

export function SourceRowActions({ syncable, limits, href, children, ...props }: SourceProps & {
  syncable: boolean; limits?: FolderImportClientLimits; href: string; children: ReactElement<Record<string, unknown>>;
}) {
  const renderRow = (remembered: FolderCheck | null) => (
    <SourceLifecycleActions {...props} row={{ link: children, href, syncable, remembered }} />
  );
  if (syncable) return <SourceSyncActions compact {...props} limits={limits} renderRow={renderRow} />;
  return <>
    <span className="flex h-8 w-8 items-center justify-center">
      <Database size={16} aria-hidden="true" className="text-kh-text-muted" />
    </span>
    {renderRow(null)}
  </>;
}

export function SourceLifecycleActions({ workspaceId, sourceId, sourceName, status, label = "Source actions", row }: SourceProps & { row?: Row }) {
  const router = useRouter();
  const { access, confirmed } = useWorkspaceAuthorization();
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canManage = confirmed && access.workspace.id === workspaceId && access.actions.canImport;
  const archived = status === "ARCHIVED";
  const confirmingArchive = canManage && !archived && archiveId === sourceId;
  useEffect(() => {
    if (!confirmingArchive) setArchiveId(null);
    if (!canManage) setRenameOpen(false);
  }, [canManage, confirmingArchive]);
  if (!canManage && !row) return null;

  const changeStatus = async (operation: "archive" | "restore") => {
    if (!canManage || busy || (operation === "archive" ? !confirmingArchive : !archived)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/sources/${sourceId}/${operation}`, { method: "POST" });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.message ?? body.error?.message ?? "Could not change source status. Try again.");
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change source status.");
    } finally { setBusy(false); }
  };

  const items = <>
    {row && <>
      <SourceLinkItems href={row.href} />
      {canManage && <MenuSeparator />}
    </>}
    {canManage && <>
      {row?.syncable && !archived && (row.remembered
        ? <MenuItem disabled={busy || row.remembered.busy} onClick={() => void row.remembered?.check()}>Check for changes</MenuItem>
        : <MenuItem disabled={busy} onClick={() => router.push(workspacePath(workspaceId, `/sources/${sourceId}/update`))}>Update from folder</MenuItem>)}
      <MenuItem disabled={busy} onClick={() => setRenameOpen(true)}>Rename source</MenuItem>
      <MenuItem disabled={busy} onClick={() => archived ? void changeStatus("restore") : setArchiveId(sourceId)}>{archived ? "Restore source" : "Archive source"}</MenuItem>
    </>}
  </>;
  const trigger = <MenuRoot>
    <MenuTrigger disabled={busy} aria-label={label} className={buttonClasses({ variant: "ghost", icon: true, className: "min-h-10 min-w-10" })}><MoreHorizontal size={16} /></MenuTrigger>
    <MenuContent align="end">{items}</MenuContent>
  </MenuRoot>;

  return <>
    {row ? <ContextMenuRoot>
      <ContextMenuTrigger render={row.link} />
      <div className="col-start-3 row-start-1 ml-1 flex min-w-10 items-center justify-center">
        <SourceShareAction workspaceId={workspaceId} sourceId={sourceId} sourceName={sourceName} status={status} />
        <ContextMenuTrigger>{trigger}</ContextMenuTrigger>
      </div>
      <ContextMenuContent>{items}</ContextMenuContent>
    </ContextMenuRoot> : trigger}
    {canManage && <>
      {!archived && <ConfirmDialog open={confirmingArchive} onOpenChange={open => { if (!open) setArchiveId(null); }} title={`Archive ${sourceName}?`} description="This source and its documents will be hidden from normal browsing, search and Graph. Documents and import history are retained. You can restore it from Sources → Show archived." confirmLabel="Archive source" tone="primary" onConfirm={() => void changeStatus("archive")} />}
      <RenameSourceDialog open={renameOpen} onOpenChange={setRenameOpen} sourceId={sourceId} name={sourceName} />
    </>}
    {error ? <p role="alert" className="col-span-full max-w-[16rem] text-caption text-kh-danger">{error}</p> : null}
  </>;
}
