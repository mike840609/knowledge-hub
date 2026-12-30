// Request-bound private routes must bypass Next auto-mode Request proxies.
export const dynamic = "force-dynamic";
import { CONTEXT_MAX_DOCUMENTS } from "@/modules/knowledge/domain/agent-context";
import { ValidationError } from "@/modules/knowledge/domain/errors";
import { agentReadHttp, agentScope, methodNotAllowed } from "@/server/agent-read";

const REF_MAX = 1024;

/**
 * Repeat `ref` for an ordered Copy for Agent bundle without discussions.
 * A single ref retains the original response shape. Resolve synced paths
 * exactly as task export does. The context service checks the full selection.
 */
export async function GET(request: Request): Promise<Response> {
  return agentReadHttp(request, async (services, token) => {
    const url = new URL(request.url);
    const refs = url.searchParams.getAll("ref");
    if (refs.length < 1 || refs.length > CONTEXT_MAX_DOCUMENTS || refs.some(ref => !ref || ref.length > REF_MAX)) {
      throw new ValidationError(`Provide 1–${CONTEXT_MAX_DOCUMENTS} references of 1–${REF_MAX} characters each.`);
    }
    const { caller, space, documentIds } = await agentScope(services, token, refs);
    const { markdown } = await services.context.build(caller, space, documentIds, url.origin, { includeDiscussions: false });
    return refs.length === 1 ? { documentId: documentIds[0], markdown } : { documentIds, markdown };
  });
}

export const POST = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
