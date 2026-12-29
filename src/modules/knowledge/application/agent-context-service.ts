import { readAsCaller, syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";
import { DocumentNotFoundError, IntegrityViolationError } from "../domain/errors";
import { DomainError } from "@/shared/domain/errors";
import { AgentContextFormatter, CONTEXT_MAX_BYTES, ContextTooLargeError, linkMapFor, neighbourhoodSelection, validateContextSelection, type AgentContextLink } from "../domain/agent-context";
import { buildDocumentGraph, buildWorkspaceGraph, resolveEdges } from "../domain/link-graph";
import { requireSourcePolicy } from "./internal/require-visible-document";
import { assertActiveFolderAncestry } from "./tree-validation";
import { byCreation, projectAgentDiscussion } from "../domain/agent-context-discussion";
import { createReviewAnchorRelocator } from "../domain/review-anchor";
import { isRetractedThread, type ReviewComment } from "../domain/document-review";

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
  for (const sourceId of sources) {
    const policy = await requireSourcePolicy(r, sourceId);
    if (policy.workspaceId !== workspaceId || policy.status !== "ACTIVE") throw new DocumentNotFoundError();
  }

  const chains = await r.tree.listDocumentChains(locations);
  for (const { documentId, sourceId } of locations) {
    const chain = chains.get(documentId);
    const leaf = chain?.[0];
    if (!leaf || leaf.sourceId !== sourceId || leaf.status !== "ACTIVE" || leaf.nodeType !== "DOCUMENT") throw new DocumentNotFoundError();
    if (leaf.parentId) await assertActiveFolderAncestry(r, sourceId, leaf.parentId, chain);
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
        const edges = resolveEdges(catalog, await repositories.links.loadValidEdges(workspaceId));
        const graph = buildDocumentGraph(catalog, edges, focus, depth);
        return { choices, neighbourhood: neighbourhoodSelection(graph.nodes, eligible) };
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
      // Avoid a thread lookup per quiet document, keeping discussion bodies
      // and anchors bounded to one document and one batch at a time.
      const discussionIds = !includeDiscussions ? new Set<string>()
        : ids.length === 1 ? new Set(ids) : await r.reviewThreads.visibleDocumentIds(ids);
      const assemble = async (map: readonly AgentContextLink[] | null) => {
        const formatter = new AgentContextFormatter(workspaceId, origin, includeDiscussions);
        if (map) formatter.addLinks(map); else formatter.addLinkMapOmitted();
        for (const doc of documents) {
          formatter.addDocument(doc);
          if (!discussionIds.has(doc.documentId)) continue;
          const threads = (await r.reviewThreads.listByDocument(doc.documentId)).filter(t => t.visibility !== "HIDDEN").sort(byCreation);
          const relocate = createReviewAnchorRelocator(doc.markdown);
          // Memory is bounded per batch: the formatter throws on overflow before the next batch loads.
          for (let i = 0; i < threads.length; i += COMMENT_BATCH_THREADS) {
            const batch = threads.slice(i, i + COMMENT_BATCH_THREADS), byThread = new Map<string, ReviewComment[]>();
            for (const comment of await r.reviewComments.listByThreads(batch.map(t => t.id))) {
              const list = byThread.get(comment.threadId);
              if (list) list.push(comment); else byThread.set(comment.threadId, [comment]);
            }
            const visible = batch.map(thread => ({ thread, comments: byThread.get(thread.id) ?? [] }))
              .filter(({ comments }) => !isRetractedThread(comments));
            const missing = new Set<string>();
            for (const { comments } of visible) {
              for (const { authorUserId } of comments) if (!authors.has(authorUserId)) missing.add(authorUserId);
            }
            if (missing.size) {
              for (const id of missing) authors.set(id, "Unknown author");
              for (const user of await r.users.findByIds([...missing])) authors.set(user.id, user.name);
            }
            for (const { thread, comments } of visible) {
              const discussion = projectAgentDiscussion(thread, comments, relocate(thread.anchor, thread.createdRevisionId === doc.revisionId), authors);
              if (discussion) formatter.addDiscussion(discussion);
            }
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
