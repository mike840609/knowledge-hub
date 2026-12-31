import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { DomainError, DocumentNotFoundError, SourceNotFoundError } from "../../domain/errors";
import type { SourcePolicy } from "../../domain/source-policy";
import type { KnowledgeDocument } from "../../domain/document";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";

export async function requireSourcePolicy(repositories: KnowledgeRepositories, sourceId: string): Promise<SourcePolicy> {
  const policy = await repositories.sourcePolicy.findById(sourceId);
  if (!policy) throw new SourceNotFoundError();
  return policy;
}

/**
 * The document, and the source policy that governs it, for a caller who may
 * see it. Knowing a document id grants nothing: the caller must be a member of
 * the Workspace the document's Source belongs to, and unless archived content
 * was asked for, both the document and its Source must be ACTIVE. Anything
 * short of that is reported as "not found", never as "forbidden", so the
 * answer does not say whether the id exists.
 */
export async function requireVisibleDocument(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  documentId: string,
  includeArchived: boolean,
  expectedWorkspaceId?: string,
): Promise<{ document: KnowledgeDocument; policy: SourcePolicy }> {
  await syncCallerIdentity(repositories.users, caller);
  const document = await repositories.documents.findById(documentId);
  if (!document) throw new DocumentNotFoundError();
  const policy = await requireSourcePolicy(repositories, document.sourceId);
  if (expectedWorkspaceId !== undefined && policy.workspaceId !== expectedWorkspaceId) throw new DocumentNotFoundError();
  await repositories.workspaceAccess.requireMembership(caller, policy.workspaceId);
  if (!includeArchived && (document.status !== "ACTIVE" || policy.status !== "ACTIVE")) throw new DocumentNotFoundError();
  return { document, policy };
}

/**
 * Those of the documents the caller may see, each held to `requireVisibleDocument`'s rules and one it would refuse left
 * out, under the id it was asked for by. The documents and their Sources are read together, and the caller's access is
 * asked once for each Workspace they are in.
 */
export async function visibleDocuments(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  documentIds: readonly string[],
  includeArchived: boolean,
): Promise<Map<string, { document: KnowledgeDocument; policy: SourcePolicy }>> {
  await syncCallerIdentity(repositories.users, caller);
  const asked = [...new Set(documentIds)];
  const documents = new Map((await repositories.documents.findByIds(asked)).map((document) => [document.id, document]));
  const sourceIds = [...new Set([...documents.values()].map((document) => document.sourceId))];
  const policies = new Map((await repositories.sourcePolicy.findByIds(sourceIds)).map((policy) => [policy.id, policy]));
  const open = new Set<string>();
  for (const workspaceId of new Set([...policies.values()].map((policy) => policy.workspaceId))) {
    try {
      await repositories.workspaceAccess.requireMembership(caller, workspaceId);
      open.add(workspaceId);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
    }
  }
  return new Map(asked.flatMap((id) => {
    const document = documents.get(id.toLowerCase()), policy = document && policies.get(document.sourceId);
    if (!document || !policy || !open.has(policy.workspaceId)) return [];
    if (!includeArchived && (document.status !== "ACTIVE" || policy.status !== "ACTIVE")) return [];
    return [[id, { document, policy }] as const];
  }));
}
