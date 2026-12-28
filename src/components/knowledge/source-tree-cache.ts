import type { KnowledgeTreeItem, SourceView } from '@/modules/knowledge/application/knowledge-query-service';
export type SourceCollection = { source: SourceView; tree: KnowledgeTreeItem[] };
export type TreeLoadState = { status: 'loading' | 'error' } | { status: 'loaded'; tree: KnowledgeTreeItem[]; stale?: true };

// A PATCH must publish the authoritative source, rather than waiting for an arbitrary
// array change from the router: loading another source also recreates the sidebar's arrays.
// Bridge a short-lived stale RSC seed after PATCH without masking later
// authoritative server updates indefinitely.
const COMMITTED_BRIDGE_MS = 60_000;
const committed = new Map<string, { tree: KnowledgeTreeItem[]; expiresAt: number }>();

function committedTree(key: string): KnowledgeTreeItem[] | undefined {
  const snapshot = committed.get(key);
  if (!snapshot) return undefined;
  if (Date.now() >= snapshot.expiresAt) { committed.delete(key); return undefined; }
  return snapshot.tree;
}
type CommitListener = (workspaceId: string, sourceId: string, tree: KnowledgeTreeItem[]) => void;
const listeners = new Set<CommitListener>();
const keyFor = (workspaceId: string, sourceId: string) => `${workspaceId}:${sourceId}`;

function equalTree(left: KnowledgeTreeItem[], right: KnowledgeTreeItem[]): boolean {
  if (left.length !== right.length) return false;
  const byId = new Map(right.map(node => [node.id, node]));
  return left.every(node => {
    const other = byId.get(node.id);
    return other?.parentId === node.parentId && other.position === node.position && other.status === node.status;
  });
}

/**
 * Confirm that the UI shows the committed source snapshot, not merely a newly
 * allocated array caused by a different source's lazy load. Normal explorer
 * mode hides archived nodes and their descendants.
 */
export function matchesCommittedTreeView(displayed: KnowledgeTreeItem[], authoritative: KnowledgeTreeItem[], includeArchived = false): boolean {
  if (includeArchived) return equalTree(displayed, authoritative);
  const byId = new Map(authoritative.map(node => [node.id, node]));
  const visible = authoritative.filter(node => {
    const visited = new Set<string>();
    for (let cursor: KnowledgeTreeItem | undefined = node; cursor; cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined) {
      if (cursor.status === 'ARCHIVED') return false;
      if (visited.has(cursor.id)) return false;
      visited.add(cursor.id);
    }
    return true;
  });
  return equalTree(displayed, visible);
}

export function commitSourceTree(workspaceId: string, sourceId: string, tree: KnowledgeTreeItem[]): void {
  committed.set(keyFor(workspaceId, sourceId), { tree, expiresAt: Date.now() + COMMITTED_BRIDGE_MS });
  for (const listener of listeners) listener(workspaceId, sourceId, tree);
}

type RenameListener = (documentId: string, title: string) => void;
const renameListeners = new Set<RenameListener>();

/** The same tree, not a copy, when it already has the title or does not hold the document. */
function withTitle(tree: KnowledgeTreeItem[], documentId: string, title: string): KnowledgeTreeItem[] {
  const old = (item: KnowledgeTreeItem) => item.type === 'document' && item.documentId === documentId && item.label !== title;
  return tree.some(old) ? tree.map(item => old(item) ? { ...item, label: title } : item) : tree;
}

/**
 * A title saved in this tab names the document in the sidebar at once, without a refetch. It is written into the trees
 * themselves, so every list drawn from them has it, also one that is drawn anew; the next server tree replaces it.
 */
export function renameInSourceTrees(documentId: string, title: string): void {
  for (const listener of renameListeners) listener(documentId, title);
}

/** One cache per server snapshot. Pending responses never cross snapshot/workspace boundaries. */
export class SourceTreeCache {
  private states: Record<string, TreeLoadState>;
  private listeners = new Set<() => void>();
  private pending = new Map<string, Promise<void>>();
  private controllers = new Set<AbortController>();
  private unsubscribeCommit: (() => void) | null = null;
  /** Sources whose tree was committed while a GET for it was under way: that answer is older. */
  private superseded = new Set<string>();
  /** Titles saved while a GET was under way: its answer may have been read before them. */
  private renames: { documentId: string; title: string }[] = [];
  private disposed = false;
  constructor(
    private workspaceId: string,
    seed: SourceCollection[],
    private fetcher: typeof fetch = (...args) => fetch(...args),
    retained: SourceCollection[] = [],
  ) {
    // Keep visible rows during a header-only refresh. Each tree is read again
    // when requested, without turning collapsed sources into prefetches.
    this.states = Object.fromEntries(retained.map(c => [c.source.id, { status: 'loaded', tree: c.tree, stale: true }]));
    for (const c of seed) {
      const key = keyFor(workspaceId, c.source.id);
      const latest = committedTree(key);
      if (latest && equalTree(latest, c.tree)) {
        // This fresh RSC seed acknowledges the committed placement; use its
        // current labels/revisions/metadata, not the old committed copy.
        committed.delete(key);
        this.states[c.source.id] = { status: 'loaded', tree: c.tree };
      } else {
        this.states[c.source.id] = { status: 'loaded', tree: latest ?? c.tree };
      }
    }
  }
  snapshot = () => this.states;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (!this.unsubscribeCommit) {
      const receive: CommitListener = (workspaceId, sourceId, tree) => {
        if (workspaceId !== this.workspaceId) return;
        this.superseded.add(sourceId);
        this.put(sourceId, { status: 'loaded', tree });
      };
      listeners.add(receive);
      renameListeners.add(this.rename);
      this.unsubscribeCommit = () => { listeners.delete(receive); renameListeners.delete(this.rename); };
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) { this.unsubscribeCommit?.(); this.unsubscribeCommit = null; }
    };
  };
  private put(id: string, state: TreeLoadState) {
    if (this.disposed) return;
    this.states = { ...this.states, [id]: state }; this.listeners.forEach(listener => listener());
  }
  private rename: RenameListener = (documentId, title) => {
    if (this.disposed) return;
    if (this.pending.size > 0) this.renames.push({ documentId, title });
    const renamed = Object.entries(this.states).flatMap(([id, state]) => {
      const tree = state.status === 'loaded' ? withTitle(state.tree, documentId, title) : null;
      return state.status === 'loaded' && tree && tree !== state.tree ? [[id, { ...state, tree }] as const] : [];
    });
    if (renamed.length === 0) return;
    this.states = { ...this.states, ...Object.fromEntries(renamed) }; this.listeners.forEach(listener => listener());
  };
  ensure = (id: string): Promise<void> => {
    if (this.disposed) return Promise.resolve();
    const pending = this.pending.get(id); if (pending) return pending;
    const existing = this.states[id];
    if (existing && !(existing.status === 'loaded' && existing.stale)) return Promise.resolve();
    const key = keyFor(this.workspaceId, id);
    const committedAtStart = committedTree(key);
    const controller = new AbortController(); this.controllers.add(controller);
    if (!existing) this.put(id, committedAtStart ? { status: 'loaded', tree: committedAtStart, stale: true } : { status: 'loading' });
    this.superseded.delete(id);
    const renamesAtStart = this.renames.length;
    const work = (async () => {
      try {
        const response = await this.fetcher(`/api/workspaces/${this.workspaceId}/sources/${id}/tree`, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Tree unavailable');
        const body = await response.json();
        if (!Array.isArray(body.tree)) throw new Error('Invalid tree response');
        if (this.superseded.has(id)) return;
        // A GET started after a commit is fresh. A commit during the GET wins
        // over its older response, including while this cache has no listeners.
        const latest = committedTree(key);
        const read: KnowledgeTreeItem[] = latest && latest !== committedAtStart ? latest : body.tree;
        this.put(id, { status: 'loaded', tree: this.renames.slice(renamesAtStart).reduce((tree, { documentId, title }) => withTitle(tree, documentId, title), read) });
      } catch {
        if (!controller.signal.aborted && !this.superseded.has(id)) this.put(id, { status: 'error' });
      }
      finally { this.pending.delete(id); this.controllers.delete(controller); }
    })();
    this.pending.set(id, work); return work;
  };
  retry = (id: string) => {
    if (this.states[id]?.status === 'error') {
      const next = { ...this.states }; delete next[id]; this.states = next;
    }
    return this.ensure(id);
  };
  dispose() { this.disposed = true; this.unsubscribeCommit?.(); this.unsubscribeCommit = null; this.controllers.forEach(c => c.abort()); }
}
