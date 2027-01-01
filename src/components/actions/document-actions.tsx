"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { toggleFavoriteDocument } from "@/lib/document-shortcuts";
import { documentShortcutKey, useDocumentShortcuts } from "@/components/knowledge/use-document-shortcuts";
import { DocumentRowLink } from "@/components/knowledge/document-row-link";
import { RowActionsTrigger, RowContextMenu, useActionRunner } from "./action-menu";
import { documentReadingActions, type ReadingTarget } from "./action-registry";

const ReadingActions = createContext<{
  favorites: ReadonlySet<string> | undefined;
  run: ReturnType<typeof useActionRunner>;
} | null>(null);

/** Subscribe once for the workspace, including when a list has hundreds of links.
 * Keep the subscription alive while a favorite write finishes after the menu closes. */
export function DocumentActionsProvider({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const { shortcuts, update, ready } = useDocumentShortcuts(workspaceId);
  const onToggleFavorite = useCallback((sourceId: string, documentId: string) => {
    update(state => toggleFavoriteDocument(state, documentShortcutKey(sourceId, documentId)));
  }, [update]);
  const run = useActionRunner({ workspaceId, onToggleFavorite });
  const value = useMemo(() => ({ run, favorites: ready ? new Set(shortcuts.favorites) : undefined }), [ready, run, shortcuts.favorites]);
  return <ReadingActions.Provider value={value}>{children}</ReadingActions.Provider>;
}

export function useReadingActionsEnabled() {
  return useContext(ReadingActions) !== null;
}

export function useReadingActions(target: ReadingTarget | null) {
  const context = useContext(ReadingActions);
  if (!target || !context) return null;
  const favorite = context.favorites?.has(documentShortcutKey(target.sourceId, target.documentId));
  return { actions: documentReadingActions(target, favorite), onRun: context.run };
}

type ReadingRowProps = ReadingTarget & { title: string; className: string; children: ReactNode };

export function DocumentActionRow({ title, children, className, ...target }: ReadingRowProps) {
  const menu = useReadingActions(target);
  if (!menu) return <li data-peek-row className={className}>{children}</li>;
  return (
    <RowContextMenu {...menu} data-peek-row="" className={className}>
      {children}
      <RowActionsTrigger {...menu} label={title} className="kh-row-action mr-1 shrink-0 group-has-[[data-search-result]]:mt-1.5" />
    </RowContextMenu>
  );
}

export function DocumentListLink({ className, children, ...target }: ReadingRowProps) {
  return (
    <DocumentActionRow {...target} className="kh-interactive-row group flex items-center">
      <DocumentRowLink href={target.href} className={`min-w-0 flex-1 ${className}`}>{children}</DocumentRowLink>
    </DocumentActionRow>
  );
}
