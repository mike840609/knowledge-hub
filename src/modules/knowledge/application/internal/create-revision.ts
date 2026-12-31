import { planRevisionHistory, type RevisionHistory, type RevisionSaveMode } from "../../domain/revision-history";
import { syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { parseMarkdown } from "@/shared/markdown/parse";
import { fingerprintRevisionContent, type RevisionContentInput } from "../../domain/content";
import { applyAgentDocumentsRules } from "../../domain/agent-document";
import { extractRevisionReferences } from "../../domain/document-links";
import { isRevisionContentUnchanged } from "../../domain/revision";
import { assertDocumentUnlocked } from "../../domain/document-lock";
import {
  DocumentArchivedError,
  DocumentNotFoundError,
  IntegrityViolationError,
  RevisionConflictError,
  SourceArchivedError,
  SourceNotFoundError,
  SourceReadOnlyError,
  ValidationError,
} from "../../domain/errors";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";

export type CreateRevisionInput = RevisionContentInput & {
  saveMode?: RevisionSaveMode;
  versionName?: string;
  documentId: string;
  expectedCurrentRevisionId: string;
  /** A writer that has already parsed the text gives its parse (`parseOnce`), so the links are read from the same tree. */
  parse?: typeof parseMarkdown;
};

export type CreateRevisionResult = { revisionId: string; revisionNo: number; changed: boolean; history?: RevisionHistory; preservedRevision?: { id: string; revisionNo: number; createdAt: Date; createdBy: string; history: RevisionHistory } };

/**
 * Hub-managed revision creation bound to an already-open canonical transaction.
 *
 * Path (spec §11, plan §6): trusted CallerContext → authoritative
 * Document→Source→Workspace resolution on this connection → lock Source →
 * Source HUB_MANAGED/ACTIVE validation → lock parent Workspace (shared) →
 * revalidate lifecycle + capability → lock Document → expected-revision
 * check → canonicalization → NOOP → N+1 insert + pointer update.
 * Never opens a nested unit of work; the owning service commits once.
 */
export async function createRevisionInTransaction(
  repositories: KnowledgeRepositories,
  caller: CallerContext,
  input: CreateRevisionInput,
  now: Date = new Date(),
): Promise<CreateRevisionResult> {
  await syncCallerIdentity(repositories.users, caller);
  const existing = await repositories.documents.findById(input.documentId);
  if (!existing) throw new DocumentNotFoundError();
  const source = await repositories.sourcePolicy.lockById(existing.sourceId);
  if (!source) throw new SourceNotFoundError();
  if (source.status !== "ACTIVE") throw new SourceArchivedError();
  if (source.ownership !== "HUB_MANAGED") throw new SourceReadOnlyError();
  await lockWorkspaceForMutation(repositories, caller, source.workspaceId, "content-write");
  // Agent Documents rules (spec §4.5): before the no-op comparison and the insert.
  if (source.sourceRole === "AGENT_DOCUMENTS") input = { ...input, ...applyAgentDocumentsRules(input) };
  const document = await repositories.documents.lockById(input.documentId);
  if (!document) throw new DocumentNotFoundError();
  if (document.status !== "ACTIVE") throw new DocumentArchivedError();
  // Every revision write — save, autosave, checkpoint, restore, an agent's update — is refused on a locked page.
  assertDocumentUnlocked(document);
  const current = await repositories.revisions.findCurrent(document.id);
  if (!current) throw new IntegrityViolationError("Document current revision is missing.");
  if (current.id !== input.expectedCurrentRevisionId) {
    // A plain save of exactly what is already current changes nothing, whatever base it named:
    // the page that sent it on leave and the reloaded page that resumes its draft both land here.
    if ((input.saveMode === undefined || input.saveMode === "AUTOSAVE") && input.versionName === undefined && isRevisionContentUnchanged(current, input)) {
      return { revisionId: current.id, revisionNo: current.revisionNo, changed: false, history: current.history };
    }
    throw new RevisionConflictError();
  }
  if (input.versionName !== undefined && (!input.versionName.trim() || input.versionName.trim().length > 120)) throw new ValidationError("Provide a version name of up to 120 characters.");
  if (isRevisionContentUnchanged(current, input) && input.saveMode !== "RESTORE") {
    if (input.saveMode === "CHECKPOINT") {
      await repositories.revisions.markCheckpoint(current.id, "NAMED", input.versionName?.trim());
      return { revisionId: current.id, revisionNo: current.revisionNo, changed: false, history: { state: "CHECKPOINT", activityId: current.history?.activityId ?? current.id, windowStartedAt: current.history?.windowStartedAt ?? current.createdAt, name: input.versionName?.trim() ?? null, reason: "NAMED" } };
    }
    return { revisionId: current.id, revisionNo: current.revisionNo, changed: false, history: current.history };
  }
  const { normalized: content, contentHash } = fingerprintRevisionContent(input);
  const revisionId = uuidv7();
  const policy = planRevisionHistory(current, caller.identity.id, now, revisionId, input.saveMode);
  let preservedRevision: CreateRevisionResult["preservedRevision"];
  if (policy.preserve) {
    await repositories.revisions.markCheckpoint(current.id, policy.preserveReason);
    preservedRevision = { id: current.id, revisionNo: current.revisionNo, createdAt: current.createdAt, createdBy: current.createdBy, history: { ...current.history!, state: "CHECKPOINT", reason: policy.preserveReason } };
  }
  const revisionNo = await repositories.revisions.nextRevisionNumber(document.id);
  await repositories.revisions.insert({
    id: revisionId, documentId: document.id, revisionNo, ...content,
    contentHash, createdBy: caller.identity.id, createdAt: now,
    ...(input.saveMode ? { history: policy.history } : {}),
  });
  await repositories.documents.setCurrentRevision(document.id, revisionId, caller.identity.id);
  const { links, imageIds } = extractRevisionReferences(content.markdown, input.parse);
  await repositories.links.replaceForDocument({ documentId: document.id, revisionId, links });
  if (imageIds.length) await repositories.imageReferences.attach(revisionId, source.id, caller.identity.id, imageIds);
  if (input.saveMode || current.history?.state === "WORKING") await repositories.revisions.pruneWorking(document.id);
  await repositories.documents.assertComplete(document.id);
  return { revisionId, revisionNo, changed: true, ...(input.saveMode ? { history: policy.history } : {}), ...(preservedRevision ? { preservedRevision } : {}) };
}
