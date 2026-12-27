"use client";
import type { UntitledDocument } from '@/lib/untitled-hint';
import { startTransition, useEffect, useRef, useState } from 'react';
export type SidebarShortcut = { documentId: string; sourceId: string; label: string; untitled?: UntitledDocument; sourceName: string; ownership: 'SOURCE_MANAGED' | 'HUB_MANAGED'; pageIcon: string | null };
export function useSidebarShortcuts(workspaceId: string, idsKey: string, includeArchived: boolean, snapshot: unknown) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; documents: SidebarShortcut[]; error: boolean } | null>(null);
  const previous = useRef<{
    workspaceId: string; includeArchived: boolean; snapshot: unknown; attempt: number;
    until: number; documents: Map<string, SidebarShortcut>;
  } | null>(null);
  const key = `${workspaceId}:${includeArchived}:${idsKey}:${attempt}`;
  useEffect(() => {
    let live = true; const controller = new AbortController();
    const ids = idsKey ? idsKey.split(',') : [];
    // Sidebar metadata is advisory. An urgent update can interrupt a pending App Router
    // navigation (the same race guarded by useDocumentShortcuts and workspace authorization).
    if (!ids.length) { previous.current = null; startTransition(() => setResult({ key, documents: [], error: false })); return; }
    void (async () => {
      // Reuse only the last successful set under this source snapshot. Reordering
      // or adding recent notes must not extend the lifetime of an older label.
      const last = previous.current;
      const cached = last && last.workspaceId === workspaceId && last.includeArchived === includeArchived &&
        last.snapshot === snapshot && last.attempt === attempt && last.until > Date.now() ? last : null;
      const missing = ids.filter(id => !cached?.documents.has(id));
      const byId = new Map(cached?.documents);
      // Bounded requests let the Favorites menu list more than 100 documents.
      for (let i = 0; i < missing.length; i += 100) {
        const response = await fetch(`/api/workspaces/${workspaceId}/sidebar-shortcuts?ids=${missing.slice(i, i + 100).join(',')}&includeArchived=${includeArchived}`, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error();
        for (const doc of (await response.json()).documents as SidebarShortcut[]) byId.set(doc.documentId, doc);
      }
      if (!live) return;
      const documents = ids.flatMap(id => byId.get(id) ?? []);
      previous.current = {
        workspaceId, includeArchived, snapshot, attempt, until: cached?.until ?? Date.now() + 10_000,
        documents: new Map(documents.map(doc => [doc.documentId, doc])),
      };
      startTransition(() => setResult({ key, documents, error: false }));
    })().catch(() => { if (live) startTransition(() => setResult({ key, documents: [], error: true })); });
    return () => { live = false; controller.abort(); };
  }, [workspaceId, idsKey, includeArchived, key, snapshot, attempt]);
  return { loading: Boolean(idsKey) && result?.key !== key, documents: result?.key === key ? result.documents : [], error: result?.key === key && result.error, retry: () => setAttempt(a => a + 1) };
}
