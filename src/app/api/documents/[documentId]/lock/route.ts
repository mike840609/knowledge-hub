import { parseLockInput, requireRouteId } from "@/server/authoring-input";
import { workspaceHttp } from "@/server/workspace-http";

type DocumentRouteContext = { params: Promise<{ documentId: string }> };

/**
 * Locks or unlocks a page (page lock design). A lock is not content: no revision is written. The ID in this path
 * grants nothing; the service re-checks the caller, the Source's ownership and state, the Workspace capability and
 * the page's lifecycle.
 */
export async function PUT(request: Request, context: DocumentRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const documentId = requireRouteId((await context.params).documentId, "the document");
    const locked = parseLockInput(await request.json().catch(() => null));
    return services.hub.setDocumentLock(caller, documentId, locked);
  });
}
