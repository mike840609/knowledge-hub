import { reviewWritesEnabled } from "@/server/config";
import { DomainError } from "@/shared/domain/errors";
import { workspaceHttp } from "@/server/workspace-http";

type ShareLinksRouteContext = { params: Promise<{ documentId: string }> };

/** Share-link spec §9.4: returns a path, never an absolute URL built from a spoofable Host. */
export async function POST(request: Request, context: ShareLinksRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { documentId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new DomainError("INVALID_REQUEST", "Provide a JSON object.");
    const { label, expiresInDays, recipients } = body as Record<string, unknown>;
    return { link: await services.shares.create(caller, { documentId, label, expiresInDays, recipients }) };
  }, 201);
}

export async function GET(_request: Request, context: ShareLinksRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { documentId } = await context.params;
    // Listed first: it refuses anyone but the owner, so `viaFolders` is never computed for a stranger.
    const links = await services.shares.list(caller, documentId);
    const { folders: viaFolders, sources: viaSources } = await services.shares.containersSharingDocument(caller, documentId);
    return { links, viaFolders, viaSources, reviewReadAvailable: services.reviewReadAvailable, reviewWritesEnabled: reviewWritesEnabled() };
  });
}

export async function PATCH(request: Request, context: ShareLinksRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { documentId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || !("generalAccess" in body) || body.generalAccess !== "RESTRICTED") {
      throw new DomainError("INVALID_REQUEST", "Choose Restricted to revoke general access.");
    }
    await services.shares.restrictDocument(caller, documentId);
  }, 204);
}
