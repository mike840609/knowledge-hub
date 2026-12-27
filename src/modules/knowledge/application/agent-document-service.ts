import { oneLineTitle } from "@/lib/one-line-title";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { DomainError } from "@/shared/domain/errors";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { KnowledgeMetadata } from "../domain/content";
import {
  DocumentArchivedError,
  DocumentNotFoundError,
  IntegrityViolationError,
  SourceArchivedError,
  SourceNotFoundError,
} from "../domain/errors";
import type { SourcePolicy } from "../domain/source-policy";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";
import { createDocumentInTransaction } from "./internal/create-document";
import { createRevisionInTransaction } from "./internal/create-revision";

export type AgentDocumentAudit = { bindingId: string; agent?: string };
export type AgentDocumentCreateInput = { title: string; markdown: string; metadata: KnowledgeMetadata; newDocument: boolean };

/** code DUPLICATE_TITLE; a plain DomainError, mapped to 409 by the route (spec §4). */
export class DuplicateDocumentTitleError extends DomainError {
  constructor(readonly candidates: { documentId: string; title: string; revisionId: string }[]) {
    super("DUPLICATE_TITLE", "An Agent Documents document with this title already exists.");
    this.name = "DuplicateDocumentTitleError";
  }
}

export type AgentDocumentSummary = { documentId: string; title: string; revisionId: string; revisionNo: number; updatedAt: Date };
const LIST_CAP = 100;

export type AgentDocumentCreateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: 1 };
export type AgentDocumentUpdateInput = {
  documentId: string;
  expectedCurrentRevisionId: string;
  title?: string;
  frontmatterTitle?: string;
  markdown: string;
  metadata: KnowledgeMetadata;
};
export type AgentDocumentUpdateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: number; changed: boolean };

/** Writes outside the caller's My Space `Agent Documents` Source answer as if the Source did not exist. */
function requireAgentDocumentsSource(source: SourcePolicy | null, caller: CallerContext): SourcePolicy {
  if (
    !source || source.sourceRole !== "AGENT_DOCUMENTS" || source.sourceType !== "HUB" || source.ownership !== "HUB_MANAGED" ||
    source.workspaceId !== caller.personalWorkspaceOnly
  ) throw new SourceNotFoundError();
  if (source.status !== "ACTIVE") throw new SourceArchivedError();
  return source;
}

/** The ACTIVE documents of a Source, from its tree. */
async function activeDocumentNodes(r: KnowledgeRepositories, sourceId: string) {
  return (await r.tree.listBySource(sourceId))
    .filter((n) => n.nodeType === "DOCUMENT" && n.status === "ACTIVE" && n.documentStatus === "ACTIVE" && n.documentId && n.currentRevisionId);
}

async function appendAudit(
  r: KnowledgeRepositories,
  caller: CallerContext,
  eventType: "AGENT_DOCUMENT_CREATED" | "AGENT_DOCUMENT_REVISED",
  source: SourcePolicy,
  documentId: string,
  revisionId: string,
  audit: AgentDocumentAudit,
  now: Date,
) {
  await r.auditEvents.append({
    id: uuidv7(), workspaceId: source.workspaceId, actorUserId: caller.identity.id, actorKind: "USER",
    eventType, targetType: "KNOWLEDGE_DOCUMENT", targetId: documentId,
    payload: { bindingId: audit.bindingId, ...(audit.agent ? { agent: audit.agent } : {}), revisionId, sourceId: source.id },
    correlationId: null, createdAt: now,
  });
}

/**
 * Agent writes into the `Agent Documents` Source (spec §3.2, §8): one unit of work holds the document/revision
 * write and its audit event, so a failed audit rolls the write back. The `AGENT_DOCUMENTS` content rules
 * (title in metadata, size cap) live in the shared internals, not here (spec §4.5).
 */
export class AgentDocumentService {
  constructor(private readonly unitOfWork: KnowledgeUnitOfWork) {}

  create(caller: CallerContext, sourceId: string, input: AgentDocumentCreateInput, audit: AgentDocumentAudit): Promise<AgentDocumentCreateResult> {
    return this.unitOfWork.run(async (r) => {
      await syncCallerIdentity(r.users, caller);
      // The row lock createDocumentInTransaction takes anyway; taken first, it serializes the duplicate check.
      const source = requireAgentDocumentsSource(await r.sourcePolicy.lockById(sourceId), caller);
      await lockWorkspaceForMutation(r, caller, source.workspaceId, "content-write");
      if (!input.newDocument) {
        // ponytail: one tree query per create; add a title-indexed query if Agent Documents grows large.
        const matches = (await activeDocumentNodes(r, sourceId))
          // A title saved before titles were one line is still the same title.
          .filter((n) => n.title !== null && oneLineTitle(n.title).trim() === input.title.trim())
          .map((n) => ({ documentId: n.documentId!, title: n.title!, revisionId: n.currentRevisionId! }));
        if (matches.length) throw new DuplicateDocumentTitleError(matches);
      }
      const now = new Date();
      const { documentId, revisionId } = await createDocumentInTransaction(r, caller, {
        sourceId, parentId: null, title: input.title, markdown: input.markdown, metadata: input.metadata,
      });
      await appendAudit(r, caller, "AGENT_DOCUMENT_CREATED", source, documentId, revisionId, audit, now);
      return { documentId, sourceId, revisionId, revisionNo: 1 as const };
    });
  }

  /** Newest-updated first, at most 100; read semantics, so an archived Source answers as not found. */
  list(caller: CallerContext, sourceId: string): Promise<{ documents: AgentDocumentSummary[]; hasMore: boolean }> {
    return this.unitOfWork.read(async (r) => {
      const source = await r.sourcePolicy.findById(sourceId);
      if (source) await r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId);
      if (
        !source || source.sourceRole !== "AGENT_DOCUMENTS" || source.sourceType !== "HUB" || source.ownership !== "HUB_MANAGED" ||
        source.workspaceId !== caller.personalWorkspaceOnly || source.status !== "ACTIVE"
      ) throw new SourceNotFoundError();
      // One summary query; the extra row only answers hasMore.
      const rows = await r.tree.listCurrentRevisionSummaries(sourceId, LIST_CAP + 1);
      return { documents: rows.slice(0, LIST_CAP), hasMore: rows.length > LIST_CAP };
    });
  }

  /**
   * The web Agents page's view of a Workspace's `Agent Documents`: its Source id and the newest-updated few, or null
   * while it has none (or only an archived one). A browser caller has no `personalWorkspaceOnly`, so `list` is not it.
   */
  listRecent(caller: CallerContext, workspaceId: string, limit: number): Promise<{ sourceId: string; documents: AgentDocumentSummary[] } | null> {
    return this.unitOfWork.read(async (r) => {
      await r.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      const source = (await r.sourcePolicy.listByWorkspaceId(workspaceId)).find((candidate) =>
        candidate.sourceRole === "AGENT_DOCUMENTS" && candidate.sourceType === "HUB" && candidate.ownership === "HUB_MANAGED" && candidate.status === "ACTIVE");
      if (!source) return null;
      return { sourceId: source.id, documents: await r.tree.listCurrentRevisionSummaries(source.id, limit) };
    });
  }

  update(caller: CallerContext, input: AgentDocumentUpdateInput, audit: AgentDocumentAudit): Promise<AgentDocumentUpdateResult> {
    return this.unitOfWork.run(async (r) => {
      await syncCallerIdentity(r.users, caller);
      const document = await r.documents.findById(input.documentId);
      if (!document) throw new DocumentNotFoundError();
      const source = await r.sourcePolicy.lockById(document.sourceId);
      // Another Source, or another workspace's, is a document that does not exist.
      if (!source || source.sourceRole !== "AGENT_DOCUMENTS" || source.workspaceId !== caller.personalWorkspaceOnly) throw new DocumentNotFoundError();
      requireAgentDocumentsSource(source, caller);
      if (document.status !== "ACTIVE") throw new DocumentArchivedError();
      const current = await r.revisions.findCurrent(input.documentId);
      if (!current) throw new IntegrityViolationError("Document current revision is missing.");
      const now = new Date();
      const result = await createRevisionInTransaction(r, caller, {
        documentId: input.documentId,
        expectedCurrentRevisionId: input.expectedCurrentRevisionId,
        title: input.title ?? input.frontmatterTitle ?? current.title,
        markdown: input.markdown,
        metadata: input.metadata,
      }, now);
      if (result.changed) await appendAudit(r, caller, "AGENT_DOCUMENT_REVISED", source, input.documentId, result.revisionId, audit, now);
      return { documentId: input.documentId, sourceId: source.id, revisionId: result.revisionId, revisionNo: result.revisionNo, changed: result.changed };
    });
  }
}
