"use client";

import { Fragment, useCallback, useRef } from "react";
import { bufferTyping, isNewNoteHref } from "@/components/knowledge/typing-ahead";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useToast } from "@/components/ui/toast";
import {
  ContextMenuContent,
  ContextMenuRoot,
  ContextMenuTrigger,
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { onceSaved } from "@/components/knowledge/document-flush";
import { requestFolderName } from "@/components/knowledge/folder-name-request";
import { requestMove } from "@/components/knowledge/move-request";
import { requestPeek, type PeekOpener } from "@/components/knowledge/peek-request";
import { togglePageLock } from "@/components/knowledge/page-lock-request";
import { requestNavToggle } from "@/components/shell/nav-toggle";
import { useTreeMutations } from "@/components/knowledge/use-tree-mutations";
import { shortcutLabel } from "@/lib/shortcut-keys";
import { startDownload } from "@/lib/start-download";
import { ActionIcon } from "./action-icon";
import { rowMenuSections, type Action } from "./action-registry";

export const SHARE_REQUEST_EVENT = "kh:request-share";

/**
 * What the share-link dialog can be opened for: a document, or a folder of My Space. A folder's `name`
 * only titles the dialog; the server decides what the link opens.
 */
export type ShareTarget = { documentId: string } | { folderNodeId: string; name?: string } | { sourceId: string; name?: string };

/**
 * Open the workspace's share-link dialog for a document, folder, or source.
 */
export function requestShare(target: ShareTarget): void {
  window.dispatchEvent(new CustomEvent(SHARE_REQUEST_EVENT, { detail: target }));
}

/**
 * Write an in-app href to the clipboard as an absolute URL. False when the
 * browser refuses — an insecure origin, a denied permission, a document
 * without focus — so each caller can say so in its own place.
 */
export async function writeLinkToClipboard(href: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(new URL(href, window.location.origin).toString());
    return true;
  } catch {
    return false;
  }
}

/**
 * Turning registry entries into rows, and running what a reader picks.
 *
 * Every surface renders the same component for the same action, so a menu
 * opened by right-click, a menu opened by the `⋯` button and the palette
 * cannot disagree about an action's label, its icon or what it does.
 */

export type ActionHandlers = {
  /** Client-local, so it is a callback rather than a request. */
  onToggleFavorite: (sourceId: string, documentId: string) => void;
  workspaceId?: string;
};

export function useActionRunner({ onToggleFavorite, workspaceId }: ActionHandlers) {
  const router = useRouter();
  const toast = useToast();
  const mutations = useTreeMutations(workspaceId);
  return useCallback(
    (action: Action, opener?: PeekOpener) => {
      const { effect } = action;
      switch (effect.kind) {
        case "toggle-nav":
          requestNavToggle();
          return;
        case "download":
          void onceSaved("downloaded", effect.documentId, toast, () => startDownload(effect.href));
          return;
        case "navigate":
          // The global import action must open the full page even from a Sources
          // descendant, where a client navigation would intercept it as a modal.
          if (action.id === "create.import") window.location.assign(effect.href);
          else if (effect.reads) {
            const from = window.location.pathname;
            // A slow save must not pull back a reader who has gone on to another page.
            void onceSaved("copied for an agent", effect.reads, toast, () => { if (window.location.pathname === from) router.push(effect.href); });
          }
          else {
            if (isNewNoteHref(effect.href)) bufferTyping();
            router.push(effect.href);
          }
          return;
        case "open-new-tab":
          // `noopener` so the new tab cannot reach back into this one.
          window.open(effect.href, "_blank", "noopener");
          return;
        case "side-peek":
          requestPeek({ documentId: effect.documentId, sourceId: effect.sourceId, opener });
          return;
        case "copy-link":
          void copyLink(effect.href, toast);
          return;
        case "command":
          switch (effect.command) {
            case "document.toggle-favorite":
              onToggleFavorite(effect.sourceId, effect.documentId);
              return;
            case "document.toggle-focus-mode":
              window.dispatchEvent(new Event("kh:toggle-focus-mode"));
              return;
            case "document.open-details":
              // The inspector belongs to the document pane, which owns whether
              // it is open; asking is the only thing a detached surface can do.
              window.dispatchEvent(new CustomEvent("kh:request-details"));
              return;
            case "document.open-links":
              // Same request, asking for the Links tab.
              window.dispatchEvent(new CustomEvent("kh:request-details", { detail: { tab: "links" } }));
              return;
            case "document.open-share":
              // The dialog lives with the workspace; any surface asks
              // for it the same way it asks for details.
              requestShare({ documentId: effect.documentId });
              return;
            case "document.archive":
              void mutations.archiveDocument({ documentId: effect.documentId, sourceId: effect.sourceId, title: effect.label ?? "Untitled document" });
              return;
            case "document.duplicate":
              void mutations.duplicateDocument({ documentId: effect.documentId, sourceId: effect.sourceId, title: effect.label ?? "Untitled document" });
              return;
            case "document.restore":
              void mutations.restoreDocument({ documentId: effect.documentId, sourceId: effect.sourceId, title: effect.label ?? "Untitled document" });
              return;
            case "document.lock":
            case "document.unlock":
              void togglePageLock({ documentId: effect.documentId, title: effect.label ?? "Untitled document", locked: effect.command === "document.lock" }, toast, () => router.refresh());
              return;
          }
          return;
        case "create-folder":
          requestFolderName({ mode: "create", sourceId: effect.sourceId, parentId: effect.parentId, parentLabel: effect.parentLabel });
          return;
        case "move":
          requestMove({ sourceId: effect.sourceId, label: effect.label, node: effect.node });
          return;
        case "share-source":
          requestShare({ sourceId: effect.sourceId, name: effect.label });
          return;
        case "folder-command":
          switch (effect.command) {
            case "folder.rename":
              requestFolderName({ mode: "rename", nodeId: effect.nodeId, name: effect.label });
              return;
            case "folder.share":
              requestShare({ folderNodeId: effect.nodeId, name: effect.label });
              return;
            case "folder.archive":
              void mutations.archiveFolder({ nodeId: effect.nodeId, name: effect.label });
              return;
            case "folder.restore":
              void mutations.restoreFolder({ nodeId: effect.nodeId, name: effect.label });
              return;
          }
      }
    },
    [router, toast, mutations, onToggleFavorite],
  );
}

/**
 * The browser's own "Copy link address" gave no feedback because the menu it
 * lived in was the feedback. This one closes before the copy lands, so it has
 * to say whether it worked — and the clipboard can refuse: an insecure origin,
 * a denied permission, a document without focus.
 */
export async function copyLink(href: string, toast: ReturnType<typeof useToast>) {
  if (await writeLinkToClipboard(href)) toast({ message: "Link copied." });
  else toast({ message: "Could not copy the link. Your browser blocked the clipboard.", tone: "danger" });
}

export function ActionMenuItems({
  actions,
  onRun,
}: {
  actions: readonly Action[];
  onRun: (action: Action) => void;
}) {
  return (
    <>
      {rowMenuSections(actions).map((section, index) => (
        <Fragment key={index}>
          {index > 0 ? <MenuSeparator /> : null}
          {section.map((action) => (
            <MenuItem key={action.id} aria-keyshortcuts={action.shortcut} onClick={() => onRun(action)}>
              <ActionIcon name={action.icon} />
              <span className="min-w-0 flex-1 truncate">{action.label}</span>
              {action.shortcut ? (
                // aria-keyshortcuts announces the key; the visible hint stays out of the item's name.
                <span aria-hidden="true" className="shrink-0">
                  <Kbd>{shortcutLabel(action.shortcut)}</Kbd>
                </span>
              ) : null}
            </MenuItem>
          ))}
        </Fragment>
      ))}
    </>
  );
}

/**
 * The `⋯` trigger. It exists so that the row's actions have a visible,
 * keyboard-reachable opening; right-click is the shortcut, not the only door.
 *
 * It does not place itself. A row that reserved a second control slot would
 * re-truncate every label in the tree to buy a button that is invisible most
 * of the time, so the caller floats it over the row's own background instead.
 */
export function RowActionsTrigger({
  actions,
  onRun,
  label,
  className = "",
  tabIndex,
  onActiveChange,
}: {
  actions: readonly Action[];
  onRun: (action: Action, opener?: PeekOpener) => void;
  label: string;
  className?: string;
  /** For a list whose rows share one Tab stop. */
  tabIndex?: number;
  /** Keep a temporary trigger mounted until the menu finishes giving focus back. */
  onActiveChange?: (active: boolean) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  if (actions.length === 0) return null;
  return (
    <MenuRoot
      onOpenChange={open => { if (open) onActiveChange?.(true); }}
      onOpenChangeComplete={open => { if (!open) onActiveChange?.(false); }}
    >
      <MenuTrigger
        ref={button}
        tabIndex={tabIndex}
        aria-label={`Actions for ${label}`}
        className={buttonClasses({ variant: "ghost", icon: true, size: "sm", className })}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" className="w-56">
        <ActionMenuItems actions={actions} onRun={action => onRun(action, button.current ?? undefined)} />
      </MenuContent>
    </MenuRoot>
  );
}

/**
 * Wraps a row so right-click and long-press open the same list. `render` hands
 * Base UI the element the row already is — a `<li role="treeitem">` here —
 * rather than nesting a div inside it and breaking the tree's own structure.
 */
/**
 * Spelled out rather than taken from `ComponentPropsWithoutRef<"li">`: Base UI
 * types its trigger against a `<div>`, and the two element types disagree
 * about every event handler. These are the attributes a tree row actually
 * sets, and naming them keeps both branches below type-checked.
 */
type RowProps = {
  role?: string;
  tabIndex?: number;
  className?: string;
  onFocus?: () => void;
  "aria-label"?: string;
  "aria-level"?: number;
  "aria-posinset"?: number;
  "aria-setsize"?: number;
  "aria-expanded"?: boolean;
  "aria-current"?: "page";
  "aria-selected"?: boolean;
  "data-node-id"?: string;
  "data-peek-row"?: string;
  /** The row header a drag starts from, and the id hit-testing finds it by (tree drag spec). */
  draggable?: boolean;
  /** The row's own node id for drag hit-testing, distinct from `data-node-id`, which focus restore uses. */
  "data-row-node-id"?: string;
  onDragStart?: React.DragEventHandler;
  onDragOver?: React.DragEventHandler;
  onDragLeave?: React.DragEventHandler;
  onDrop?: React.DragEventHandler;
  onDragEnd?: React.DragEventHandler;
};

export function RowContextMenu({
  actions,
  onRun,
  children,
  as = "li",
  ...rowProps
}: {
  actions: readonly Action[];
  onRun: (action: Action, opener?: PeekOpener) => void;
  children: React.ReactNode;
  /**
   * A folder's own row is the treeitem and holds its children, so the menu goes on its header
   * only — a right-click on a child must open the child's menu, not the folder's.
   */
  as?: "li" | "div";
} & RowProps) {
  const opener = useRef<HTMLElement | undefined>(undefined);
  const Row = as;
  if (actions.length === 0) return <Row {...rowProps}>{children}</Row>;
  return (
    <ContextMenuRoot onOpenChange={(open, details) => {
      if (open) opener.current = readingRowOpener(details.event.target);
    }}>
      <ContextMenuTrigger render={<Row />} {...rowProps}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ActionMenuItems actions={actions} onRun={action => onRun(action, opener.current)} />
      </ContextMenuContent>
    </ContextMenuRoot>
  );
}

/** A context click on metadata or padding still belongs to the row’s primary link. */
export function readingRowOpener(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const row = target.closest("[data-peek-row]");
  if (!row) return;
  return target.closest<HTMLElement>("a[href], button") ?? row.querySelector<HTMLElement>("a[href]") ?? undefined;
}
