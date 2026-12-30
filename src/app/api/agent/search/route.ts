// Request-bound private routes must bypass Next auto-mode Request proxies.
export const dynamic = "force-dynamic";
import { ValidationError } from "@/modules/knowledge/domain/errors";
import { agentReadHttp, agentScope, methodNotAllowed, spaceScope } from "@/server/agent-read";

/** At most 20 hits either kind (design §4). */
const HITS = 20;
const QUERY_MAX = 200;

/**
 * `GET /api/agent/search?q=&kind=documents|tasks` — keyword discovery inside
 * the binding's My Space only (design §4). Task search runs only behind its
 * own read flag: with the flag off an agent is never handed unfiltered rows as
 * search results.
 */
export async function GET(request: Request): Promise<Response> {
  return agentReadHttp(request, async (services, token) => {
    const params = new URL(request.url).searchParams;
    const q = params.get("q") ?? "";
    if (q.trim() === "" || q.length > QUERY_MAX) throw new ValidationError(`Provide q as 1–${QUERY_MAX} characters.`);
    const kind = params.get("kind") ?? "documents";
    if (kind !== "documents" && kind !== "tasks") throw new ValidationError('kind must be "documents" or "tasks".');
    const { caller, space } = await agentScope(services, token);

    if (kind === "documents") {
      const result = await services.search.search(caller, { q, scope: spaceScope(space), includeArchived: false, page: 1, locations: "source" });
      return {
        kind,
        hits: result.hits.slice(0, HITS).map((hit) => ({ id: hit.documentId, title: hit.title, path: hit.sourcePath ?? null, snippet: hit.snippet })),
        hasMore: result.hasNext || result.hits.length > HITS,
      };
    }

    const items = await services.tasks.searchForAgent(caller, space, q, HITS + 1);
    return {
      kind,
      hits: items.slice(0, HITS).map((item) => ({ id: item.taskResultId, title: item.title, path: null, snippet: item.summary })),
      hasMore: items.length > HITS,
    };
  });
}

export const POST = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
