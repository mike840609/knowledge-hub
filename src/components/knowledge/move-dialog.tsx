"use client";

import { usePersistedJson, isStringArray } from "../shell/use-persisted-state";
import type { TreeLoadState } from "./source-tree-cache";
import { useEffect, useId, useMemo, useState } from "react";
import { Dialog } from "@base-ui-components/react/dialog";
import { Folder } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moveDestinations } from "@/lib/knowledge-navigation";
import type { KnowledgeTreeItem, SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import { organizeFailure } from "./organize-messages";
import { MOVE_REQUEST_EVENT, requestRevealFolder, type MoveRequest } from "./move-request";
import { useTreeMutations } from "./use-tree-mutations";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";

type Collections = { source: SourceView; tree: KnowledgeTreeItem[] }[];

/** The top level has no ID; a radio needs a value. Never a real ID: those are UUIDs. */
const TOP = "top";

/**
 * Mounted once in the workspace, beside the share and folder-name dialogs, and asked for the
 * same way (`requestMove`). It has the sidebar's own trees, so the folders it lists are the ones the
 * reader can see — and what it offers is only that: the server decides what happens, and refuses a
 * destination archived or gone since this list was made, in words beside the list.
 */
export function MoveDialogHost({ userId, workspaceId, collections, ensureTree, retryTree, treeStates }: { userId?: string; workspaceId: string; collections: Collections; ensureTree?: (id: string) => Promise<void>; retryTree?: (id: string) => Promise<void>; treeStates?: Record<string, TreeLoadState> }) {
  const [request, setRequest] = useState<MoveRequest | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<MoveRequest | undefined>).detail;
      if (detail && typeof detail.sourceId === "string" && detail.node) setRequest(detail);
    };
    window.addEventListener(MOVE_REQUEST_EVENT, open);
    return () => window.removeEventListener(MOVE_REQUEST_EVENT, open);
  }, []);
  useEffect(() => { if (request) void ensureTree?.(request.sourceId); }, [request, ensureTree]);
  const state = request ? treeStates?.[request.sourceId] : undefined;
  return <MoveDialog userId={userId} workspaceId={workspaceId} request={request} collections={collections} loading={!!ensureTree && !!request && (!state || state.status === "loading")} failed={state?.status === "error"} onRetry={() => { if (request) void retryTree?.(request.sourceId); }} onClose={() => setRequest(null)} />;
}

function MoveDialog({ userId, workspaceId, request, collections, onClose, loading, failed, onRetry }: { userId?: string; workspaceId: string; request: MoveRequest | null; collections: Collections; onClose: () => void; loading?: boolean; failed?: boolean; onRetry?: () => void }) {
  const mutations = useTreeMutations(workspaceId);
  const errorId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [recent, remember, restored] = usePersistedJson<string[]>(
    "kh:move:" + userId + ":" + workspaceId + ":" + request?.sourceId, [], isStringArray,
  );
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    setQuery("");
    setNewFolder(null);
    setProblem(null);
    setBusy(false);
  }, [request]);

  // Where the node is in the tree now, from the tree the reader is looking at.
  const found = useMemo(() => {
    if (!request) return null;
    const tree = collections.find((collection) => collection.source.id === request.sourceId)?.tree;
    const item = tree?.find((candidate) =>
      request.node.type === "document"
        ? candidate.type === "document" && candidate.documentId === request.node.documentId
        : candidate.id === request.node.nodeId,
    );
    if (!tree || !item) return null;
    const byId = new Map(tree.map(node => [node.id, node]));
    const allowed = new Set(moveDestinations(tree, item.id).map(destination => destination.id));
    const paths = moveDestinations(tree, "").map(destination => {
      const path = [destination.label];
      let parent = byId.get(destination.id)?.parentId;
      while (parent) {
        const node = byId.get(parent);
        if (!node) break;
        path.unshift(node.label);
        parent = node.parentId;
      }
      return { ...destination, path: path.join(" / ") };
    });
    const counts = new Map<string, number>();
    for (const destination of paths) counts.set(destination.path, (counts.get(destination.path) ?? 0) + 1);
    const seen = new Map<string, number>();
    const numbered = paths.map(destination => {
      const count = counts.get(destination.path)!;
      const index = (seen.get(destination.path) ?? 0) + 1;
      seen.set(destination.path, index);
      return { ...destination, displayPath: count > 1 ? `${destination.path} (${index} of ${count})` : destination.path === "Top level" ? "Folder: Top level" : destination.path };
    });
    const displayCounts = new Map<string, number>();
    for (const destination of numbered) displayCounts.set(destination.displayPath, (displayCounts.get(destination.displayPath) ?? 0) + 1);
    const destinations = numbered.filter(destination => allowed.has(destination.id)).map(destination => ({
      ...destination,
      displayPath: displayCounts.get(destination.displayPath)! > 1 ? `${destination.displayPath} · ${destination.id}` : destination.displayPath,
    }));
    return { item, destinations };
  }, [request, collections]);

  const kind = request?.node.type === "folder" ? "folder" : "document";
  const label = request?.label ?? "";
  const needle = query.trim().toLocaleLowerCase();
  const showTop = "top level".includes(needle);
  const visibleDestinations = found?.destinations.filter(destination => destination.path.toLocaleLowerCase().includes(needle)) ?? [];

  const recentIds = restored && !needle ? recent : [];
  const ranked = [...visibleDestinations].sort((a, b) =>
    (recentIds.includes(a.id) ? recentIds.indexOf(a.id) : Infinity) -
    (recentIds.includes(b.id) ? recentIds.indexOf(b.id) : Infinity));
  const chosen = found?.destinations.find(folder => folder.id === selected);
  const creating = newFolder !== null;

  async function submit() {
    if (!request || !found || busy || (selected && selected !== TOP && !chosen)) return;
    let toParentId = chosen?.id ?? null;
    let destination = chosen?.label ?? null;
    if (creating ? !newFolder.trim() : !selected || toParentId === found.item.parentId) return;
    setBusy(true);
    setProblem(null);
    if (creating) {
      const name = newFolder.trim();
      const created = await mutations.createFolder({ name, parentId: toParentId, sourceId: request.sourceId });
      if (!created.ok || !created.treeNodeId) {
        setBusy(false);
        setProblem(created.ok ? "Refresh to see the new folder." : created.message);
        return;
      }
      toParentId = created.treeNodeId;
      destination = name;
      // A retry after a refused move must never create the folder twice.
      setNewFolder(null);
      setSelected(toParentId);
      setQuery("");
    }
    const result = await mutations.moveNode({
      sourceId: request.sourceId,
      nodeId: found.item.id,
      label,
      from: { parentId: found.item.parentId, position: found.item.position },
      to: { parentId: toParentId, label: destination },
    });
    setBusy(false);
    if (result.ok) {
      // Where it went is shown open, not behind a folder that was collapsed.
      if (toParentId !== null) {
        const id = toParentId;
        remember(list => [id, ...list.filter(item => item !== id)].slice(0, 4));
        requestRevealFolder(id);
      }
      onClose();
    } else setProblem(creating ? "Folder created. " + result.message : result.message);
  }

  const option = (id: string, name: string, depth: number, disabled: boolean, path = name) => (
    <label
      key={id}
      className="relative flex min-h-8 cursor-pointer items-center gap-2 rounded-md pr-2 text-body hover:bg-kh-bg-hover has-[:checked]:bg-kh-bg-selected has-[:checked]:font-medium has-[:checked]:text-kh-selected-text has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus has-[:disabled]:cursor-default has-[:disabled]:text-kh-text-muted has-[:disabled]:hover:bg-transparent"
      style={{ paddingLeft: `${0.5 + Math.min(depth, 3)}rem` }}
    >
      <input
        type="radio"
        name="destination"
        aria-label={path}
        value={id}
        className="sr-only"
        disabled={disabled || busy}
        checked={selected === id}
        onChange={() => {
          setSelected(id);
          setProblem(null);
        }}
      />
      <Folder size={14} className="shrink-0 text-kh-text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="block break-words">{name}</span>{path !== name ? <span aria-hidden="true" className="block break-words text-caption font-normal text-kh-text-muted">{path}</span> : null}</span>
      {disabled ? <span className="shrink-0 text-caption font-normal text-kh-text-muted">Current</span> : null}
    </label>
  );

  return (
    <Dialog.Root open={request !== null} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup className={dialogPopupClasses("w-[min(26rem,92vw)]")}>
          <Dialog.Title className="text-title font-semibold">{kind === "folder" ? "Move folder" : "Move document"}</Dialog.Title>
          {loading || failed ? <>
            <Dialog.Description role="status" className="mt-2 text-body text-kh-text-muted">{failed ? "Documents could not be loaded." : "Loading documents…"}</Dialog.Description>
            {failed ? <Button onClick={onRetry}>Retry</Button> : null}
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
          </> : found ? (
            <>
              <Dialog.Description className="mt-1 text-body text-kh-text-muted">
                {`Choose where “${label}” goes. It will be placed last.`}
              </Dialog.Description>
              <form
                className="mt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                {creating ? <div className="mb-3 space-y-2">
                  <label className="block text-body-sm">New folder in {chosen?.displayPath ?? "Top level"}
                    <Input autoFocus maxLength={255} value={newFolder} disabled={busy} onChange={event => setNewFolder(event.target.value)} />
                  </label>
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => setNewFolder(null)}>Choose another destination</Button>
                </div> : <>
                  <Input type="search" aria-label="Find a folder" placeholder="Find a folder" value={query} disabled={busy} onChange={event => {
                    setQuery(event.target.value);
                    setSelected(null);
                    setProblem(null);
                  }} className="mb-3" />
                  <fieldset
                    className="max-h-72 min-w-0 space-y-0.5 overflow-y-auto rounded-md border border-kh-border p-1"
                    // A radio does not submit the form on Enter in every browser; a reader who has arrowed to
                    // a folder expects Enter to move there, so it is said here rather than left to the browser.
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      void submit();
                    }}
                  >
                    <legend className="sr-only">Destination</legend>
                    {showTop ? option(TOP, "Top level", 0, found.item.parentId === null) : null}
                    {ranked.map(destination => {
                      const recent = recentIds.includes(destination.id);
                      return option(destination.id, destination.label, recent ? 0 : destination.depth + 1,
                        destination.id === found.item.parentId, destination.displayPath + (recent ? " · Recent" : ""));
                    })}
                    {needle && !showTop && visibleDestinations.length === 0 ? <p role="status" className="px-2 py-2 text-body-sm text-kh-text-muted">No folders match.</p> : null}
                  </fieldset>
                  {visibleDestinations.some(destination => destination.displayPath !== destination.path && destination.displayPath !== "Folder: Top level") ? <p className="mt-2 text-caption text-kh-text-muted">Matching paths are numbered in tree order.</p> : null}
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => {
                    setProblem(null);
                    setNewFolder(query.trim());
                  }}>New folder…</Button>
                </>}
                {problem ? (
                  <p id={errorId} role="alert" className="mt-2 text-body text-kh-danger">
                    {problem}
                  </p>
                ) : null}
                <div className="mt-5 flex justify-end gap-2">
                  <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy || (creating ? !newFolder.trim() : selected === null)}>
                    {busy ? "Moving…" : creating ? "Create and move" : "Move"}
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <>
              <Dialog.Description role="alert" className="mt-1 text-body text-kh-danger">
                {organizeFailure({ code: "NOT_FOUND", message: "" })}
              </Dialog.Description>
              <div className="mt-5 flex justify-end">
                <Button type="button" variant="ghost" onClick={onClose}>
                  Close
                </Button>
              </div>
            </>
          )}
          <DialogCloseButton disabled={busy} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
