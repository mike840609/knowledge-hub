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

export type AgentSpecAudit = { bindingId: string; agent?: string };
export type AgentSpecCreateInput = { title: string; markdown: string; metadata: KnowledgeMetadata; newDocument: boolean };

/** code DUPLICATE_TITLE; a plain DomainError, mapped to 409 by the route (spec §4). */
export class DuplicateSpecTitleError extends DomainError {
  constructor(readonly candidates: { documentId: string; title: string; revisionId: string }[]) {
    super("DUPLICATE_TITLE", "An Agent Specs document with this title already exists.");
    this.name = "DuplicateSpecTitleError";
  }
}

export type AgentSpecSummary = { documentId: string; title: string; revisionId: string; revisionNo: number; updatedAt: Date };
const LIST_CAP = 100;

export type AgentSpecCreateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: 1 };
export type AgentSpecUpdateInput = {
  documentId: string;
  expectedCurrentRevisionId: string;
  title?: string;
  frontmatterTitle?: string;
  markdown: string;
  metadata: KnowledgeMetadata;
};
export type AgentSpecUpdateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: number; changed: boolean };

/** Writes outside the caller's My Space `Agent Specs` Source answer as if the Source did not exist. */
function requireAgentSpecsSource(source: SourcePolicy | null, caller: CallerContext): SourcePolicy {
  if (
    !source || source.sourceRole !== "AGENT_SPECS" || source.sourceType !== "HUB" || source.ownership !== "HUB_MANAGED" ||
    source.workspaceId !== caller.personalWorkspaceOnly
  ) throw new SourceNotFoundError();
  if (source.status !== "ACTIVE") throw new SourceArchivedError();
  return source;
}

/** The ACTIVE documents of a Source, from its tree. */
async function activeSpecNodes(r: KnowledgeRepositories, sourceId: string) {
  return (await r.tree.listBySource(sourceId))
    .filter((n) => n.nodeType === "DOCUMENT" && n.status === "ACTIVE" && n.documentStatus === "ACTIVE" && n.documentId && n.currentRevisionId);
}

async function appendAudit(
  r: KnowledgeRepositories,
  caller: CallerContext,
  eventType: "AGENT_SPEC_CREATED" | "AGENT_SPEC_REVISED",
  source: SourcePolicy,
  documentId: string,
  revisionId: string,
  audit: AgentSpecAudit,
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
 * Agent writes into the `Agent Specs` Source (spec §3.2, §8): one unit of work holds the document/revision
 * write and its audit event, so a failed audit rolls the write back. The `AGENT_SPECS` content rules
 * (title in metadata, size cap) live in the shared internals, not here (spec §4.5).
 */
export class AgentSpecService {
  constructor(private readonly unitOfWork: KnowledgeUnitOfWork) {}

  create(caller: CallerContext, sourceId: string, input: AgentSpecCreateInput, audit: AgentSpecAudit): Promise<AgentSpecCreateResult> {
    return this.unitOfWork.run(async (r) => {
      await syncCallerIdentity(r.users, caller);
      // The row lock createDocumentInTransaction takes anyway; taken first, it serializes the duplicate check.
      const source = requireAgentSpecsSource(await r.sourcePolicy.lockById(sourceId), caller);
      await lockWorkspaceForMutation(r, caller, source.workspaceId, "content-write");
      if (!input.newDocument) {
        // ponytail: one tree query per create; add a title-indexed query if Agent Specs grows large.
        const matches = (await activeSpecNodes(r, sourceId))
          .filter((n) => n.title === input.title.trim())
          .map((n) => ({ documentId: n.documentId!, title: n.title!, revisionId: n.currentRevisionId! }));
        if (matches.length) throw new DuplicateSpecTitleError(matches);
      }
      const now = new Date();
      const { documentId, revisionId } = await createDocumentInTransaction(r, caller, {
        sourceId, parentId: null, title: input.title, markdown: input.markdown, metadata: input.metadata,
      });
      await appendAudit(r, caller, "AGENT_SPEC_CREATED", source, documentId, revisionId, audit, now);
      return { documentId, sourceId, revisionId, revisionNo: 1 as const };
    });
  }

  /** Newest-updated first, at most 100; read semantics, so an archived Source answers as not found. */
  list(caller: CallerContext, sourceId: string): Promise<{ documents: AgentSpecSummary[]; hasMore: boolean }> {
    return this.unitOfWork.read(async (r) => {
      const source = await r.sourcePolicy.findById(sourceId);
      if (source) await r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId);
      if (
        !source || source.sourceRole !== "AGENT_SPECS" || source.sourceType !== "HUB" || source.ownership !== "HUB_MANAGED" ||
        source.workspaceId !== caller.personalWorkspaceOnly || source.status !== "ACTIVE"
      ) throw new SourceNotFoundError();
      // ponytail: reads every revision, sorts in memory, keeps 100; push the sort and limit into SQL past ~1000 specs.
      const rows: AgentSpecSummary[] = [];
      for (const n of await activeSpecNodes(r, sourceId)) {
        const rev = await r.revisions.findCurrent(n.documentId!);
        if (rev) rows.push({ documentId: n.documentId!, title: rev.title, revisionId: rev.id, revisionNo: rev.revisionNo, updatedAt: rev.createdAt });
      }
      rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.documentId.localeCompare(b.documentId));
      return { documents: rows.slice(0, LIST_CAP), hasMore: rows.length > LIST_CAP };
    });
  }

  update(caller: CallerContext, input: AgentSpecUpdateInput, audit: AgentSpecAudit): Promise<AgentSpecUpdateResult> {
    return this.unitOfWork.run(async (r) => {
      await syncCallerIdentity(r.users, caller);
      const document = await r.documents.findById(input.documentId);
      if (!document) throw new DocumentNotFoundError();
      const source = await r.sourcePolicy.lockById(document.sourceId);
      // Another Source, or another workspace's, is a document that does not exist.
      if (!source || source.sourceRole !== "AGENT_SPECS" || source.workspaceId !== caller.personalWorkspaceOnly) throw new DocumentNotFoundError();
      requireAgentSpecsSource(source, caller);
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
      if (result.changed) await appendAudit(r, caller, "AGENT_SPEC_REVISED", source, input.documentId, result.revisionId, audit, now);
      return { documentId: input.documentId, sourceId: source.id, revisionId: result.revisionId, revisionNo: result.revisionNo, changed: result.changed };
    });
  }
}
