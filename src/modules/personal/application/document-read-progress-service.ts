import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { SourceUnitOfWork } from "@/modules/sources/ports/unit-of-work";
import type { KnowledgeQueryService } from "@/modules/knowledge/application/knowledge-query-service";
import {
  readWorkspaceAccess,
  requireWorkspaceRead,
} from "@/modules/workspaces/application/workspace-authorization";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuidv7";
export class DocumentReadProgressService {
  constructor(
    private readonly uow: SourceUnitOfWork,
    private readonly queries: Pick<KnowledgeQueryService, "locateDocuments">,
  ) {}
  async markRead(
    caller: CallerContext,
    input: { workspaceId: string; documentId: string; revisionId: string },
  ): Promise<void> {
    if (
      !isUuid(input.workspaceId) ||
      !isUuid(input.documentId) ||
      !isUuid(input.revisionId)
    )
      throw new DomainError(
        "INVALID_REQUEST",
        "Provide a valid document and revision.",
      );
    const located = await this.queries.locateDocuments(
      caller,
      [input.documentId],
      { includeArchived: true },
    );
    await this.uow.run(async (r) => {
      const { workspace, capabilities } = await readWorkspaceAccess(
        r.workspaces,
        caller,
        { workspaceId: input.workspaceId },
      );
      if (workspace?.lifecycleState !== "ACTIVE")
        throw new DomainError(
          "WORKSPACE_NOT_FOUND",
          "Personal workspace unavailable.",
        );
      requireWorkspaceRead(capabilities);
      if (located.get(input.documentId)?.workspaceId !== input.workspaceId)
        throw new DomainError("DOCUMENT_NOT_FOUND", "Document unavailable.");
      const revisionNo = await r.revisions.findNumber(
        input.documentId,
        input.revisionId,
      );
      if (revisionNo === null)
        throw new DomainError("REVISION_NOT_FOUND", "Revision unavailable.");
      await r.documentReadProgress.advance({
        userId: caller.identity.id,
        ...input,
        revisionNo,
        readAt: new Date(),
      });
    });
  }
}
