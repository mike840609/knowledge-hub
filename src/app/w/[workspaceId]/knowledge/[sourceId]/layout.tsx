import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { KnowledgeLayout } from "@/components/knowledge/knowledge-layout";
import { getKnowledgeExplorerModel } from "@/server/knowledge-read";

export default async function SourceExplorerLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string; sourceId: string }>;
  children: ReactNode;
}) {
  const { workspaceId, sourceId } = await params;
  // Validate the source's route scope. The document page reuses this request's
  // inclusive read for its breadcrumb and edit permissions.
  const model = await getKnowledgeExplorerModel(workspaceId, sourceId, { includeArchived: true });
  if (!model) notFound();
  return <KnowledgeLayout>{children}</KnowledgeLayout>;
}
