import { readAsCaller, syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { ContextThreadRef } from "../ports/document-review-thread-repository";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";
import { DocumentNotFoundError, IntegrityViolationError } from "../domain/errors";
import { DomainError } from "@/shared/domain/errors";
import { AgentContextFormatter, CONTEXT_MAX_BYTES, ContextTooLargeError, linkMapFor, neighbourhoodSelection, validateContextSelection, type AgentContextLink } from "../domain/agent-context";
import { buildWorkspaceGraph, resolveEdges, selectNeighbourhood } from "../domain/link-graph";
import { assertActiveFolderAncestry } from "./tree-validation";
import { byCreation, projectAgentDiscussion } from "../domain/agent-context-discussion";
import { createReviewAnchorRelocator } from "../domain/review-anchor";
import { isRetractedThread, type ReviewComment, type ReviewThread } from "../domain/document-review";

const COMMENT_BATCH_THREADS = 100;

/** The personal workspace read gate already requires membership. Check
 * every document and its source against that same workspace, then all
 * placements, before loading any bodies, links or discussions. */
async function contextDocuments(r: KnowledgeRepositories, workspaceId: string, ids: readonly string[]) {
  const documents = new Map((await r.documents.findByIds(ids)).map(doc => [doc.id, doc]));
  const sources = new Set<string>();
  const locations = ids.map(documentId => {
    const doc = documents.get(documentId);
    if (doc?.status !== "ACTIVE") throw new DocumentNotFoundError();
    sources.add(doc.sourceId);
    return { documentId, sourceId: doc.sourceId };
  });
  const policies = await r.sourcePolicy.listByWorkspaceId(workspaceId, { sourceIds: [...sources] });
  const active = new Set(policies.filter(p => p.workspaceId === workspaceId && p.status === "ACTIVE").map(p => p.id));
  for (const sourceId of sources) if (!active.has(sourceId)) throw new DocumentNotFoundError();

  const chains = await r.tree.listDocumentChains(locations);
  for (const { documentId, sourceId } of locations) {
    const chain = chains.get(documentId) ?? [];
    const leaf = chain[0];
    if (!leaf || leaf.sourceId !== sourceId || leaf.status !== "ACTIVE" || leaf.nodeType !== "DOCUMENT") throw new DocumentNotFoundError();
    if (leaf.parentId) await assertActiveFolderAncestry(r, sourceId, leaf.parentId, new Map(chain.map(node => [node.id, node])));
  }

  const saved = await r.revisions.loadContextDocuments(workspaceId, ids, CONTEXT_MAX_BYTES);
  if (!saved) throw new ContextTooLargeError();
  const byId = new Map(saved.map(doc => [doc.documentId, doc]));
  return locations.map(({ documentId, sourceId }) => {
    const doc = byId.get(documentId);
    if (!doc || doc.sourceId !== sourceId) throw new IntegrityViolationError("Saved revision unavailable.");
    return doc;
  });
}

async function contextLinks(r: KnowledgeRepositories, workspaceId: string, ids: readonly string[]) {
  const indexed = await r.links.loadValidEdges(workspaceId, ids);
  if (!indexed.length) return [];
  // Resolve against the complete catalog first. A real unselected target
  // must be omitted from the bundle, never described as missing.
  const catalog = await r.links.loadCatalog(workspaceId);
  const edges = resolveEdges(catalog, indexed);
  const selected = new Set(ids);
  const graph = buildWorkspaceGraph(catalog.filter(doc => selected.has(doc.documentId)), edges, {
    includeUnresolved: true, limit: Number.MAX_SAFE_INTEGER,
  });
  return linkMapFor(graph, ids, edges);
}

type ContextThread = { thread: ReviewThread; comments: ReviewComment[] };

/** Threads in the same batch can belong to different documents. A thread
 * hidden since enumeration must never trigger a read of its comments. */
async function loadDiscussions(r: KnowledgeRepositories, refs: readonly ContextThreadRef[], authors: Map<string, string>) {
  const byId = new Map((await r.reviewThreads.findByIds(refs.map(ref => ref.id))).map(thread => [thread.id, thread]));
  const visible = new Map<string, ContextThread>();
  for (const ref of refs) {
    const thread = byId.get(ref.id);
    if (thread?.visibility === "VISIBLE" && thread.documentId === ref.documentId) {
      visible.set(ref.id, { thread, comments: [] });
    }
  }
  if (!visible.size) return visible;
  for (const comment of await r.reviewComments.listByThreads([...visible.keys()])) {
    visible.get(comment.threadId)?.comments.push(comment);
  }
  const missing = new Set<string>();
  for (const [id, { comments }] of visible) {
    if (isRetractedThread(comments)) {
      visible.delete(id);
      continue;
    }
    for (const { authorUserId } of comments) if (!authors.has(authorUserId)) missing.add(authorUserId);
  }
  if (missing.size) {
    for (const id of missing) authors.set(id, "Unknown author");
    for (const user of await r.users.findByIds([...missing])) authors.set(user.id, user.name);
  }
  return visible;
}

export class AgentContextService {
  constructor(private readonly uow: KnowledgeUnitOfWork) {}

  async loadPicker(caller: CallerContext, workspaceId: string, around?: string, depth: 1 | 2 = 1) {
    return readAsCaller(this.uow, caller, async repositories => {
      await syncCallerIdentity(repositories.users, caller);
      await repositories.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      const { choices, catalog } = await repositories.tree.loadContextInventory(workspaceId, !!around);
      const plain = { choices, neighbourhood: null };
      if (!around || !catalog) return plain;
      const focus = around.toLowerCase();
      const eligible = new Set(choices.map(choice => choice.documentId));
      if (!eligible.has(focus)) return plain;
      // Neighbours can link in either direction. Reuse the active inventory
      // for resolution, including its creation-time tie break. Index health
      // and a second catalog are unnecessary for this optional selection.
      try {
        const indexed = await repositories.links.loadValidEdges(workspaceId);
        const nodes = selectNeighbourhood(catalog, indexed, focus, depth);
        return { choices, neighbourhood: neighbourhoodSelection(nodes, eligible) };
      } catch {
        // As with the local graph view, a failed suggestion leaves the picker usable.
        return plain;
      }
    });
  }

  async build(caller: CallerContext, workspaceId: string, rawIds: unknown, origin = "", options: { includeDiscussions?: boolean } = {}) {
    const includeDiscussions = options.includeDiscussions ?? true;
    const ids = validateContextSelection(rawIds);
    return readAsCaller(this.uow, caller, async r => {
      await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      const workspace = await r.workspaces.findById(workspaceId);
      if (!workspace || workspace.workspaceType !== "PERSONAL" || workspace.personalOwnerUserId !== caller.identity.id || workspace.lifecycleState !== "ACTIVE") throw new DomainError("WORKSPACE_NOT_FOUND", "Workspace unavailable.");
      await syncCallerIdentity(r.users, caller);
      const documents = await contextDocuments(r, workspaceId, ids);
      const links = await contextLinks(r, workspaceId, ids);
      const authors = new Map<string, string>();
      const refs = includeDiscussions ? await r.reviewThreads.listVisibleReferences(ids) : [];
      const order = new Map(ids.map((id, index) => [id, index]));
      refs.sort((a, b) => order.get(a.documentId)! - order.get(b.documentId)! || byCreation(a, b));
      const assemble = async (map: readonly AgentContextLink[] | null) => {
        const formatter = new AgentContextFormatter(workspaceId, origin, includeDiscussions);
        if (map) formatter.addLinks(map); else formatter.addLinkMapOmitted();
        let cursor = 0;
        let batch = new Map<string, ContextThread>();
        for (const doc of documents) {
          formatter.addDocument(doc);
          if (refs[cursor]?.documentId !== doc.documentId) continue;
          const relocate = createReviewAnchorRelocator(doc.markdown);
          while (refs[cursor]?.documentId === doc.documentId) {
            // A byte overflow stops assembly before the next batch loads.
            if (cursor % COMMENT_BATCH_THREADS === 0) {
              batch = await loadDiscussions(r, refs.slice(cursor, cursor + COMMENT_BATCH_THREADS), authors);
            }
            const item = batch.get(refs[cursor++].id);
            if (!item) continue;
            const { thread, comments } = item;
            const current = relocate(thread.anchor, thread.createdRevisionId === doc.revisionId);
            const discussion = projectAgentDiscussion(thread, comments, current, authors);
            if (discussion) formatter.addDiscussion(discussion);
          }
        }
        return formatter.finish();
      };
      // A selection that fits without its map is still copied: the map never makes copyable content uncopyable.
      try { return await assemble(links); } catch (error) {
        if (!(error instanceof ContextTooLargeError) || !links.length) throw error;
        return assemble(null);
      }
    });
  }
}
