import { parseTitleLinksInput, readStoredTitle, requireRouteId } from "@/server/authoring-input";
import { workspaceHttp } from "@/server/workspace-http";

type TitleLinksRouteContext = { params: Promise<{ documentId: string }> };

/**
 * The pages that link to this one by a title it had (`?from=`), and what keeps a page from being updated
 * (`2026-12-27-rename-updates-links-design.md`, part 3).
 */
export async function GET(request: Request, context: TitleLinksRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const documentId = requireRouteId((await context.params).documentId, "the document");
    const from = readStoredTitle({ from: new URL(request.url).searchParams.get("from") ?? "" }, "from");
    return services.titleLinks.look(caller, documentId, from);
  });
}

/** Writes the new title in them, a bounded number per request: `next` is the `after` of the request that goes on. */
export async function POST(request: Request, context: TitleLinksRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const documentId = requireRouteId((await context.params).documentId, "the document");
    return services.titleLinks.update(caller, documentId, parseTitleLinksInput(await request.json().catch(() => null)));
  });
}
