import { documentPath, workspacePath } from "@/lib/hub-paths";
import { KnowledgeEmptyState } from "@/components/knowledge/knowledge-empty-state";
import { KnowledgeLayout } from "@/components/knowledge/knowledge-layout";
import { redirect, notFound } from "next/navigation";
import { getDefaultKnowledgeTarget, getKnowledgeExplorerModel } from "@/server/knowledge-read";
import { applicationServices } from "@/server/composition";

export const metadata = { title: "Knowledge" };

export default async function WorkspaceKnowledgePage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  const workspaces = await services.workspaces.listWorkspaces(caller);
  if (!workspaces.some((workspace) => workspace.id === workspaceId)) notFound();
  const sources = await services.queries.listSources(caller, workspaceId);
  if (sources.length === 0) return <KnowledgeLayout><KnowledgeEmptyState /></KnowledgeLayout>;
  const target = await getDefaultKnowledgeTarget(workspaceId);
  if (target) redirect(documentPath(workspaceId, target.sourceId, target.documentId));
  const firstByName = [...sources].sort((left, right) =>
    left.name !== right.name
      ? left.name < right.name
        ? -1
        : 1
      : left.id < right.id
        ? -1
        : left.id > right.id
          ? 1
          : 0,
  )[0];
  if (firstByName) {
    const model = await getKnowledgeExplorerModel(workspaceId, firstByName.id);
    if (model) redirect(workspacePath(workspaceId, `/knowledge/${firstByName.id}`));
  }
  return <KnowledgeEmptyState />;
}
