// Request-bound private routes must bypass Next auto-mode Request proxies.
export const dynamic = "force-dynamic";
import { ensureAgentSpecsSource, findAgentSpecsSource } from "@/modules/sources/application/ensure-agent-specs-source";
import { agentSpecHttp, agentSpecMethodNotAllowed, agentSpecScope } from "@/server/agent-read";
import { parseAgentSpecCreate, parseAgentSpecGet, parseAgentSpecUpdate, readAgentSpecBody } from "@/server/agent-spec-input";

const url = (space: string, sourceId: string, documentId: string) => `/w/${space}/knowledge/${sourceId}/${documentId}`;

/**
 * `/api/agent/specs` (agent specs design §4): an export credential uploads
 * specs into its owner's My Space `Agent Specs` Source and reads the feedback
 * back. The Workspace comes from the credential's binding alone.
 */
export async function POST(request: Request): Promise<Response> {
  return agentSpecHttp(request, 201, async (services, token) => {
    const { caller, space, bindingId } = await agentSpecScope(services, token);
    const { agent, ...input } = parseAgentSpecCreate(await readAgentSpecBody(request));
    const sourceId = await ensureAgentSpecsSource(services.sources, caller, space);
    const result = await services.spec.create(caller, sourceId, input, { bindingId, ...(agent ? { agent } : {}) });
    return { ...result, url: url(space, result.sourceId, result.documentId) };
  });
}

export async function PATCH(request: Request): Promise<Response> {
  return agentSpecHttp(request, 200, async (services, token) => {
    const { caller, space, bindingId } = await agentSpecScope(services, token);
    const { agent, ...input } = parseAgentSpecUpdate(await readAgentSpecBody(request));
    const result = await services.spec.update(caller, input, { bindingId, ...(agent ? { agent } : {}) });
    return { ...result, url: url(space, result.sourceId, result.documentId) };
  });
}

export async function GET(request: Request): Promise<Response> {
  return agentSpecHttp(request, 200, async (services, token) => {
    const { searchParams } = new URL(request.url);
    const query = parseAgentSpecGet(searchParams.get("id"), searchParams.get("list"), searchParams.get("file"));
    const { caller, space } = await agentSpecScope(services, token);
    if (query.kind === "feedback") return services.reviews.queryForAgent(caller, query.documentId, { all: searchParams.get("all") === "1" });
    if (query.kind === "file") return services.reviews.fileForAgent(caller, query.documentId);
    const source = await findAgentSpecsSource(services.sources, caller, space);
    return source ? services.spec.list(caller, source.id) : { documents: [], hasMore: false };
  });
}

export const HEAD = agentSpecMethodNotAllowed;
export const OPTIONS = agentSpecMethodNotAllowed;
export const PUT = agentSpecMethodNotAllowed;
export const DELETE = agentSpecMethodNotAllowed;
