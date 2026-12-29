import { loadWorkspaceState } from "@/server/knowledge-read";
import { notFound } from "next/navigation";
import { applicationServices } from "@/server/composition";
import { firstSearchParam, type SearchParamValue } from "@/lib/search-params";
import { choiceCatalog } from "@/lib/context-choices";
import { AgentContextPicker } from "@/components/knowledge/agent-context-builder";
import { AgentsHeader } from "@/components/task-knowledge/agents-header";
import { parseNeighbourhoodDepth } from "@/modules/knowledge/domain/agent-context";
export const metadata = { title: "Copy for Agent" };

export default async function AgentContextPage({ params, searchParams }: { params: Promise<{ workspaceId: string }>; searchParams?: Promise<{ document?: SearchParamValue; around?: SearchParamValue; depth?: SearchParamValue }> }) {
  const { workspaceId } = await params;
  const s = applicationServices(); const { caller } = await s.establishTrustedCaller();
  const state = await loadWorkspaceState(caller, workspaceId);
  if (state.workspace.type !== "PERSONAL" || !state.actions.canSearch) notFound();
  const query = await searchParams;
  // `around` only picks what starts checked. The build re-verifies every id.
  const around = firstSearchParam(query?.around);
  const { choices, neighbourhood } = await s.agentContext.loadPicker(
    caller, workspaceId, around, parseNeighbourhoodDepth(firstSearchParam(query?.depth)),
  );
  const document = firstSearchParam(query?.document);
  const initialDocumentIds = around ? neighbourhood?.ids ?? [] : document ? [document] : [];
  // Preselected rows first, so they fall inside the list's first rows.
  const preselected = new Set(initialDocumentIds);
  const documents = preselected.size
    ? [...choices.filter(d => preselected.has(d.documentId)), ...choices.filter(d => !preselected.has(d.documentId))]
    : choices;
  const nearby = neighbourhood && neighbourhood.ids.length ? { selected: neighbourhood.ids.length, total: neighbourhood.total } : undefined;
  return <div className="kh-page kh-list-page pb-6"><AgentsHeader workspaceId={workspaceId} /><div className="mt-6"><AgentContextPicker workspaceId={workspaceId} initialDocumentIds={initialDocumentIds} nearby={nearby} catalog={choiceCatalog(documents)} /></div></div>;
}
