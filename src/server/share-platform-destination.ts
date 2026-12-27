import { documentPath } from "@/lib/hub-paths";
import { sharedSignInTarget } from "@/lib/share-paths";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { KnowledgeQueryService } from "@/modules/knowledge/application/knowledge-query-service";
import { DomainError } from "@/shared/domain/errors";

/**
 * A share grants reading one document; opening that document in the app still requires ordinary access to it.
 * Whoever has none goes to `reader`, the Hub's own reader of the same link, and keeps what they were reading.
 */
export async function sharePlatformDestination(
  caller: CallerContext,
  documentId: string,
  reader: string,
  queries: Pick<KnowledgeQueryService, "getDocument">,
  thread?: string,
): Promise<string> {
  try {
    const document = await queries.getDocument(caller, documentId);
    const path = documentPath(document.workspaceId, document.sourceId, document.documentId);
    return sharedSignInTarget(path, undefined, thread);
  } catch (error) {
    if (!(error instanceof DomainError) || !["DOCUMENT_NOT_FOUND", "SOURCE_NOT_FOUND", "WORKSPACE_NOT_FOUND", "WORKSPACE_ACCESS_DENIED", "INSUFFICIENT_WORKSPACE_CAPABILITY"].includes(error.code)) throw error;
    return reader;
  }
}
