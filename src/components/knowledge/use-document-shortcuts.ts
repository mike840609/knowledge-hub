"use client";

import { useCallback, useEffect, useRef, useState, startTransition } from "react";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { migrateLocalFavorites, enqueueFavoriteWrite, pendingFavoriteWrites } from "@/lib/favorite-sync";
import { useToast } from "@/components/ui/toast";
import {
  emptyDocumentShortcuts,
  parseDocumentShortcuts,
  type DocumentShortcuts,
} from "@/lib/document-shortcuts";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";

/**
 * Favourites and recents, shared by everything that can change them.
 *
 * They used to be read, written and parsed inside the sidebar, which was fine
 * while the sidebar was the only thing that could star a document. The palette
 * and the row menu can now too, and three copies of the same `localStorage`
 * key would have meant a star that only appears after a reload.
 *
 * The broadcast carries the new value rather than a "something changed" ping,
 * so a browser that refuses storage still keeps every mounted view in step for
 * the session — it just does not remember it afterwards. Re-reading storage on
 * the ping would have silently reverted the toggle in exactly that case.
 */
const CHANGED = "kh:document-shortcuts";

type Broadcast = { key: string; value: DocumentShortcuts };

export function documentShortcutKey(sourceId: string, documentId: string): string {
  return `${sourceId}:${documentId}`;
}

type FavoriteItem = { key: string; sourceId: string };
// A personal workspace belongs to one reader. Keep a successful list only
// while that workspace still has a mounted subscriber.
const recentFavorites = new Map<string, { items: FavoriteItem[]; until: number }>();
const favoritesInFlight = new Map<string, Promise<FavoriteItem[]>>();
const focusListeners = new Map<string, Set<() => void>>();
const focusHandlers = new Map<string, () => void>();
const lastFailureAt = new Map<string, number>();

async function loadFavoriteItems(workspaceId: string): Promise<FavoriteItem[]> {
  const recent = recentFavorites.get(workspaceId);
  if (recent && recent.until > Date.now()) return recent.items;
  const existing = favoritesInFlight.get(workspaceId);
  if (existing) return existing;
  const promise: Promise<FavoriteItem[]> = (async () => {
    await migrateLocalFavorites(workspaceId);
    await pendingFavoriteWrites(workspaceId).catch(() => {});
    const response = await fetch(`/api/workspaces/${workspaceId}/personal?view=favorites`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    return await response.json() as FavoriteItem[];
  })().then(items => {
    if (favoritesInFlight.get(workspaceId) === promise && focusListeners.has(workspaceId)) {
      recentFavorites.set(workspaceId, { items, until: Date.now() + 10_000 });
    }
    return items;
  }).finally(() => {
    // A favorite change may have replaced this request; only remove our own entry.
    if (favoritesInFlight.get(workspaceId) === promise) favoritesInFlight.delete(workspaceId);
  });
  favoritesInFlight.set(workspaceId, promise);
  return promise;
}

function subscribeFavoritesFocus(workspaceId: string, listener: () => void): () => void {
  let listeners = focusListeners.get(workspaceId);
  if (!listeners) {
    listeners = new Set();
    focusListeners.set(workspaceId, listeners);
    const handler = () => {
      recentFavorites.delete(workspaceId);
      for (const notify of listeners!) notify();
    };
    focusHandlers.set(workspaceId, handler);
    window.addEventListener("focus", handler);
  }
  listeners.add(listener);
  return () => {
    listeners!.delete(listener);
    if (listeners!.size === 0) {
      window.removeEventListener("focus", focusHandlers.get(workspaceId)!);
      focusHandlers.delete(workspaceId);
      focusListeners.delete(workspaceId);
      recentFavorites.delete(workspaceId);
      favoritesInFlight.delete(workspaceId);
    }
  };
}

function notifyFavoritesFailure(workspaceId: string, toast: ReturnType<typeof useToast>): void {
  const now = Date.now();
  if (now - (lastFailureAt.get(workspaceId) ?? 0) < 5_000) return;
  lastFailureAt.set(workspaceId, now);
  toast({ message: "Favorites could not sync. Showing this device’s saved list.", tone: "danger" });
}

export function useDocumentShortcuts(workspaceId: string): {
  shortcuts: DocumentShortcuts;
  update: (change: (previous: DocumentShortcuts) => DocumentShortcuts) => void;
  ready: boolean;
} {
  const { access } = useWorkspaceAuthorization();
  const personal = access.workspace.type === "PERSONAL";
  const toast = useToast();
  const generation = useRef(0);
  const storageKey = `kh:document-shortcuts:${workspaceId}`;
  const [shortcuts, setShortcuts] = useState<DocumentShortcuts>(emptyDocumentShortcuts);
  const [settledFor, setSettledFor] = useState<string | null>(null);
  // `update` must not depend on the current value, or every caller would have
  // to re-create its effects whenever a star moved.
  //
  // The newest value, which state is not until its transition lands: everything that sets state
  // sets this first. It is never set from state — a render that came before the transition would
  // put the older value back, and the favourites request, coming home then, would write that over
  // what was stored: the document just opened, gone from the recents on the next page.
  const current = useRef(shortcuts);

  useEffect(() => {
    // Read in an effect, not in the initializer: the server renders this too,
    // and `window.localStorage` throws outright where a browser blocks it.
    // The destination sidebar mounts beside save's arrival refresh, so an
    // identical value never reaches state and a real one arrives as a
    // transition, never discarding the navigation (#63) or refresh (#64).
    const next = parseDocumentShortcuts(readStored("local", storageKey));
    if (JSON.stringify(current.current) !== JSON.stringify(next)) {
      current.current = next;
      startTransition(() => setShortcuts(next));
    }
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<Broadcast>).detail;
      if (detail?.key !== storageKey) return;
      const value = detail.value;
      if (JSON.stringify(value.favorites) !== JSON.stringify(current.current.favorites)) generation.current++;
      if (JSON.stringify(current.current) !== JSON.stringify(value)) {
        current.current = value;
        startTransition(() => setShortcuts(value));
      }
    };
    window.addEventListener(CHANGED, onChange);
    let live = true;
    let pending = 0;
    const refresh = async () => {
      pending++;
      startTransition(() => setSettledFor(null));
      const requestGeneration = generation.current;
      try {
        if (!personal) return;
        const items = await loadFavoriteItems(workspaceId);
        if (!live || requestGeneration !== generation.current) return;
        const next = { ...current.current, favorites: items.filter(i => i.key.startsWith("favorite:") && i.sourceId).map(i => `${i.sourceId}:${i.key.split(":")[1]}`) };
        if (JSON.stringify(current.current) !== JSON.stringify(next)) {
          current.current = next;
          startTransition(() => setShortcuts(next));
        }
        writeStored("local", storageKey, JSON.stringify(next));
      } catch { if (live) notifyFavoritesFailure(workspaceId, toast); }
      finally {
        pending--;
        // Failure still leaves a usable local list; late requests from old workspaces do not mark it ready.
        if (live && pending === 0) startTransition(() => setSettledFor(storageKey));
      }
    };
    void refresh();
    const unsubscribe = subscribeFavoritesFocus(workspaceId, refresh);
    return () => { live = false; unsubscribe(); window.removeEventListener(CHANGED, onChange); };
  }, [storageKey, workspaceId, personal, toast]);

  const update = useCallback(
    (change: (previous: DocumentShortcuts) => DocumentShortcuts) => {
      const before = current.current;
      const next = change(before);
      // A no-op read must not interrupt navigation or a refresh.
      if (JSON.stringify(before) === JSON.stringify(next)) return;
      if (JSON.stringify(next.favorites) !== JSON.stringify(before.favorites)) generation.current++;
      current.current = next;
      writeStored("local", storageKey, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent<Broadcast>(CHANGED, { detail: { key: storageKey, value: next } }));
      startTransition(() => setShortcuts(next));
      if (personal) {
        const changed = [...new Set([...before.favorites, ...next.favorites])].filter(key => before.favorites.includes(key) !== next.favorites.includes(key));
        // A newly mounted hook must not reuse a list requested before this change;
        // the queued write below makes the next request read the new state.
        if (changed.length) {
          recentFavorites.delete(workspaceId);
          favoritesInFlight.delete(workspaceId);
        }
        for (const key of changed) {
          const selected = next.favorites.includes(key);
          void enqueueFavoriteWrite(workspaceId, async () => {
            const itemKey = `favorite:${key.split(":")[1]}`;
            const endpoint = `/api/workspaces/${workspaceId}/personal`;
            const response = await fetch(`${endpoint}?key=${encodeURIComponent(itemKey)}`, { cache: "no-store" });
            if (!response.ok) throw new Error();
            const item = await response.json() as { version: number };
            const saved = await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: itemKey, value: selected ? { favorite: true } : null, version: item.version }) });
            if (!saved.ok) throw new Error();
          }).catch(() => {
            const favorites = current.current.favorites.filter(k => k !== key);
            if (!selected) favorites.push(key);
            const reverted = { ...current.current, favorites };
            generation.current++;
            current.current = reverted; startTransition(() => setShortcuts(reverted));
            writeStored("local", storageKey, JSON.stringify(reverted));
            window.dispatchEvent(new CustomEvent<Broadcast>(CHANGED, { detail: { key: storageKey, value: reverted } }));
            toast({ message: "Favorite was not saved. Please try again.", tone: "danger" });
          });
        }
      }
    },
    [storageKey, workspaceId, personal, toast],
  );

  return { shortcuts, update, ready: settledFor === storageKey };
}
