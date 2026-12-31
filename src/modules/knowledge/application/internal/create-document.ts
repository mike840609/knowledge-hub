import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { markdownTooLarge } from "@/lib/markdown-limits";
import { ContentTooLargeError } from "@/shared/domain/errors";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { fingerprintRevisionContent, type RevisionContentInput } from "../../domain/content";
import { applyAgentDocumentsRules } from "../../domain/agent-document";
import { extractRevisionReferences } from "../../domain/document-links";
import { remapRecoveredImages } from "../../domain/recovered-images";
import { SourceArchivedError, SourceNotFoundError, SourceReadOnlyError } from "../../domain/errors";
import type { KnowledgeTreeNode } from "../../domain/tree-node";
import { normalizeTreePosition } from "../../domain/tree-rules";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";
import { assertActiveFolderAncestry } from "../tree-validation";
import { placeNodeAtIndex } from "./tree-transaction";

export type CreateHubDocumentInput = RevisionContentInput & {
  sourceId: string;
  parentId: string | null;
  position?: number;
  recoverImages?: true;
};

/**
 * Hub-managed document creation bound to an already-open canonical transaction.
 *
 * Path (§6): trusted CallerContext → resolve/lock Source on this connection →
 * Source ACTIVE + HUB_MANAGED → lock parent Workspace (shared) →
 * revalidate lifecycle + capability → parent validation → atomic Document +
 * R1 + TreeNode + pointer writes.
 * Never opens a nested unit of work; the owning service commits once.
 */
export async function createDocumentInTransaction(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  input: CreateHubDocumentInput,
): Promise<{ documentId: string; revisionId: string; treeNodeId: string }> {
  await syncCallerIdentity(repositories.users, caller);
  const source = await repositories.sourcePolicy.lockById(input.sourceId);
  if (!source) throw new SourceNotFoundError();
  if (source.status !== "ACTIVE") throw new SourceArchivedError();
  if (source.ownership !== "HUB_MANAGED") throw new SourceReadOnlyError();
  await lockWorkspaceForMutation(repositories, caller, source.workspaceId, "content-write");
  let position: number | undefined;
  if (input.position !== undefined) {
    position = normalizeTreePosition(input.position);
  }
  if (input.parentId !== null) await assertActiveFolderAncestry(repositories, source.id, input.parentId);
  const siblings = await repositories.tree.listChildren(source.id, input.parentId);
  const index = position === undefined ? siblings.length : Math.min(position, siblings.length);
  let candidate: RevisionContentInput = input;
  if (input.recoverImages) {
    const { imageIds } = extractRevisionReferences(input.markdown);
    const copies = await repositories.imageReferences.copyOwnedUploads(source.id, caller.identity.id, imageIds);
    const markdown = remapRecoveredImages(input.markdown, copies);
    if (markdownTooLarge(markdown)) throw new ContentTooLargeError("The recovered document is too large.");
    candidate = { ...input, markdown };
  }
  const { normalized: content, contentHash } = fingerprintRevisionContent(source.sourceRole === "AGENT_DOCUMENTS" ? applyAgentDocumentsRules(candidate) : candidate);
  const now = new Date();
  const documentId = uuidv7();
  const revisionId = uuidv7();
  const treeNodeId = uuidv7();
  await repositories.documents.insertDraft({
    id: documentId, sourceId: source.id, currentRevisionId: null, status: "ACTIVE",
    createdBy: caller.identity.id, updatedBy: caller.identity.id,
    archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
  });
  await repositories.revisions.insert({
    id: revisionId, documentId, revisionNo: 1, ...content,
    contentHash, createdBy: caller.identity.id, createdAt: now,
  });
  await repositories.documents.setCurrentRevision(documentId, revisionId, caller.identity.id);
  // Same transaction as the revision: an index row exists for every current
  // revision, which is what lets "no links" and "not indexed yet" differ.
  const { links, imageIds } = extractRevisionReferences(content.markdown);
  await repositories.links.replaceForDocument({ documentId, revisionId, links });
  if (imageIds.length) await repositories.imageReferences.attach(revisionId, source.id, caller.identity.id, imageIds);
  const node: KnowledgeTreeNode = {
    id: treeNodeId, sourceId: source.id, parentId: input.parentId, nodeType: "DOCUMENT",
    name: null, documentId, position: index, status: "ACTIVE",
    updatedBy: caller.identity.id, archivedBy: null, archivedAt: null,
  };
  await repositories.tree.insert(node);
  await placeNodeAtIndex(repositories, source.id, treeNodeId, input.parentId, index, caller.identity.id, [...siblings, node]);
  await repositories.documents.assertComplete(documentId);
  return { documentId, revisionId, treeNodeId };
}
