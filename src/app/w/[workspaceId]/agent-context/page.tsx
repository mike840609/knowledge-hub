import { loadWorkspaceSourceHeaders, loadWorkspaceState } from "@/server/knowledge-read";
import { notFound } from "next/navigation";
import { applicationServices } from "@/server/composition";
import { firstSearchParam, type SearchParamValue } from "@/lib/search-params";
import { AgentContextBuilder } from "@/components/knowledge/agent-context-builder";
import { AgentsHeader } from "@/components/task-knowledge/agents-header";
import { getLocalGraphModel } from "@/server/link-graph-read";
import { neighbourhoodSelection, parseNeighbourhoodDepth } from "@/modules/knowledge/domain/agent-context";
export const metadata = { title: "Copy for Agent" };

export default async function AgentContextPage({ params, searchParams }: { params: Promise<{ workspaceId: string }>; searchParams?: Promise<{ document?: SearchParamValue; around?: SearchParamValue; depth?: SearchParamValue }> }) {
  const { workspaceId } = await params;
  const s = applicationServices(); const { caller } = await s.establishTrustedCaller();
  const state = await loadWorkspaceState(caller, workspaceId);
  if (state.workspace.type !== "PERSONAL" || !state.actions.canSearch) notFound();
  const query = await searchParams;
  // `around` only picks what starts checked. The build re-verifies every id.
  const around = firstSearchParam(query?.around);
  const [summaries, sources, local] = await Promise.all([
    s.queries.listDocumentSummaries(caller, workspaceId),
    loadWorkspaceSourceHeaders(workspaceId, true),
    around ? getLocalGraphModel(workspaceId, around, parseNeighbourhoodDepth(firstSearchParam(query?.depth))) : null,
  ]);
  const active = summaries.filter(d => d.status === "ACTIVE" && d.sourceStatus === "ACTIVE");
  const entries = await s.unitOfWork.read(r => r.entries.findByDocumentIds(active.map(d => d.documentId)));
  const paths = new Map(entries.map(e => [e.documentId, e.sourcePath]));
  const names = new Map(sources.map(source => [source.id, source.name]));
  const choices = active.map(d => ({ documentId: d.documentId, sourceId: d.sourceId, title: d.title, sourceName: names.get(d.sourceId) ?? "Source", sourcePath: paths.get(d.documentId) ?? null }));
  const neighbourhood = local ? neighbourhoodSelection(local.nodes, new Set(choices.map(d => d.documentId))) : null;
  const document = firstSearchParam(query?.document);
  const initialDocumentIds = around ? neighbourhood?.ids ?? [] : document ? [document] : [];
  // Preselected rows first, so they fall inside the list's first rows.
  const preselected = new Set(initialDocumentIds);
  const documents = preselected.size
    ? [...choices.filter(d => preselected.has(d.documentId)), ...choices.filter(d => !preselected.has(d.documentId))]
    : choices;
  const nearby = neighbourhood && neighbourhood.ids.length ? { selected: neighbourhood.ids.length, total: neighbourhood.total } : undefined;
  return <div className="kh-page kh-list-page pb-6"><AgentsHeader workspaceId={workspaceId} /><div className="mt-6"><AgentContextBuilder workspaceId={workspaceId} initialDocumentIds={initialDocumentIds} nearby={nearby} documents={documents} /></div></div>;
}
