import { documentPath } from "@/lib/hub-paths";
// Request-bound private routes must bypass Next auto-mode Request proxies.
export const dynamic = "force-dynamic";
import { ensureAgentDocumentsSource, findAgentDocumentsSource } from "@/modules/sources/application/ensure-agent-documents-source";
import { agentDocumentHttp, agentDocumentMethodNotAllowed, agentDocumentScope } from "@/server/agent-read";
import { parseAgentDocumentCreate, parseAgentDocumentGet, parseAgentDocumentUpdate, readAgentDocumentBody } from "@/server/agent-document-input";

const url = (space: string, sourceId: string, documentId: string) => documentPath(space, sourceId, documentId);

/**
 * `/api/agent/agent-documents` (agent documents design §4): an export credential uploads
 * documents into its owner's My Space `Agent Documents` Source and reads the feedback
 * back. The Workspace comes from the credential's binding alone.
 */
export async function POST(request: Request): Promise<Response> {
  return agentDocumentHttp(request, 201, async (services, token) => {
    const { caller, space, bindingId } = await agentDocumentScope(services, token);
    const { agent, ...input } = parseAgentDocumentCreate(await readAgentDocumentBody(request));
    const sourceId = await ensureAgentDocumentsSource(services.sources, caller, space);
    const result = await services.agentDocuments.create(caller, sourceId, input, { bindingId, ...(agent ? { agent } : {}) });
    return { ...result, url: url(space, result.sourceId, result.documentId) };
  });
}

export async function PATCH(request: Request): Promise<Response> {
  return agentDocumentHttp(request, 200, async (services, token) => {
    const { caller, space, bindingId } = await agentDocumentScope(services, token);
    const { agent, ...input } = parseAgentDocumentUpdate(await readAgentDocumentBody(request));
    const result = await services.agentDocuments.update(caller, input, { bindingId, ...(agent ? { agent } : {}) });
    return { ...result, url: url(space, result.sourceId, result.documentId) };
  });
}

export async function GET(request: Request): Promise<Response> {
  return agentDocumentHttp(request, 200, async (services, token) => {
    const { searchParams } = new URL(request.url);
    const query = parseAgentDocumentGet(searchParams.get("id"), searchParams.get("list"), searchParams.get("file"));
    const { caller, space } = await agentDocumentScope(services, token);
    if (query.kind === "feedback") return services.reviews.queryForAgent(caller, query.documentId, { all: searchParams.get("all") === "1" });
    if (query.kind === "file") return services.reviews.fileForAgent(caller, query.documentId);
    const source = await findAgentDocumentsSource(services.sources, caller, space);
    return source ? services.agentDocuments.list(caller, source.id) : { documents: [], hasMore: false };
  });
}

export const HEAD = agentDocumentMethodNotAllowed;
export const OPTIONS = agentDocumentMethodNotAllowed;
export const PUT = agentDocumentMethodNotAllowed;
export const DELETE = agentDocumentMethodNotAllowed;
